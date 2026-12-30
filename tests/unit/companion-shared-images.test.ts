import { act, renderHook } from '@testing-library/react-native';
import { AppState, AppStateStatus, Linking } from 'react-native';
import RNFS from 'react-native-fs';
import { readQRCodeFromImageFile, showFilePickerAndReadFile } from '../../blue_modules/fs';
import DeeplinkSchemaMatch from '../../class/deeplink-schema-match';
import { getDeliveredNotifications, getStoredNotifications, initializeNotifications } from '../../blue_modules/notifications';
import presentAlert from '../../components/Alert';
import useCompanionListeners from '../../hooks/useCompanionListeners';
import { setNativeOpenFileHandler } from '../../hooks/useMenuActions';
import { navigationRef } from '../../NavigationService';
import type { OpenURLEvent } from '../../helpers/sharedImage';

let mockSharedImageHandler: (event: OpenURLEvent) => Promise<void>;
const mockStorage = {
  wallets: [] as { getID: () => string }[],
  walletsInitialized: true,
  setSharedCosigner: jest.fn(),
  isStorageEncrypted: async () => false,
};

const mockUpdateClipboard = { onLeaveForeground: jest.fn(), onEnterForeground: jest.fn(), onNotificationOpened: jest.fn() };
const mockNavigate = jest.fn();

jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => mockStorage,
}));
jest.mock('../../hooks/context/useSettings', () => ({
  useSettings: () => ({ isClipboardGetContentEnabled: false }),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));
jest.mock('../../NavigationService', () => ({
  navigationRef: { navigate: jest.fn(), getRootState: () => ({ index: 0, routes: [{ name: 'DrawerRoot' }] }) },
  getCurrentWalletID: jest.fn(() => 'current-wallet'),
}));
jest.mock('../../blue_modules/arkade-background', () => ({ reconcileArkBackgroundTaskResults: jest.fn() }));
jest.mock('../../blue_modules/currency', () => ({ updateExchangeRate: jest.fn() }));
jest.mock('../../blue_modules/fs', () => ({
  readQRCodeFromImageFile: jest.fn(),
  showFilePickerAndReadFile: jest.fn(),
}));
jest.mock('../../blue_modules/hapticFeedback', () => ({
  __esModule: true,
  default: jest.fn(),
  HapticFeedbackTypes: {
    NotificationSuccess: 'success',
    NotificationError: 'error',
  },
}));
jest.mock('../../blue_modules/notifications', () => ({
  initializeNotifications: jest.fn(),
  getStoredNotifications: jest.fn(async () => []),
  clearStoredNotifications: jest.fn(),
  getDeliveredNotifications: jest.fn(async () => []),
  removeAllDeliveredNotifications: jest.fn(),
  setApplicationIconBadgeNumber: jest.fn(),
}));
jest.mock('../../class/wallets/lightning-ark-wallet', () => ({ LightningArkWallet: class {} }));
jest.mock('../../class/deeplink-schema-match', () => ({
  __esModule: true,
  default: {
    hasSchema: jest.fn(() => false),
    navigationRouteFor: jest.fn(),
    hasNeededJsonKeysForMultiSigSharing: (str: string) =>
      jest.requireActual('../../class/deeplink-schema-match').default.hasNeededJsonKeysForMultiSigSharing(str),
  },
}));
jest.mock('../../components/Alert', () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('../../components/Context/recentMenuItems', () => ({
  setAvailableRecentWalletIDs: jest.fn(),
  setHiddenRecentWalletIDs: jest.fn(),
  setRecentMenuItemsEnabled: jest.fn(async () => {}),
}));
jest.mock('../../hooks/useWidgetCommunication', () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('../../hooks/useHandoffListener', () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('../../hooks/useClipboardDetection', () => ({
  __esModule: true,
  default: () => mockUpdateClipboard,
}));
jest.mock('../../hooks/useMenuActions', () => ({
  __esModule: true,
  default: jest.fn(),
  setNativeMenuWalletsInitialized: jest.fn(),
  setNativeOpenFileHandler: jest.fn(),
}));
jest.mock('../../hooks/usePendingSharedImage', () => ({
  __esModule: true,
  default: (_enabled: boolean, handler: typeof mockSharedImageHandler) => {
    mockSharedImageHandler = handler;
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockStorage.wallets = [];
  jest.mocked(getStoredNotifications).mockResolvedValue([]);
  jest.mocked(getDeliveredNotifications).mockResolvedValue([]);
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
  jest.mocked(RNFS.unlink).mockResolvedValue(undefined);
  jest.mocked(readQRCodeFromImageFile).mockResolvedValue('bitcoin:address');
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

it('decodes and routes shared images, then deletes the App Group copy', async () => {
  renderHook(() => useCompanionListeners());
  await act(async () => {
    await mockSharedImageHandler({
      url: 'file:///AppGroup/shared-images/qr%20code.png',
      sharedImage: true,
    });
  });

  expect(readQRCodeFromImageFile).toHaveBeenCalledWith('file:///AppGroup/shared-images/qr code.png');
  expect(DeeplinkSchemaMatch.navigationRouteFor).toHaveBeenCalledWith(
    { url: 'bitcoin:address' },
    expect.any(Function),
    expect.objectContaining({ preferredWalletID: 'current-wallet' }),
  );
  expect(RNFS.unlink).toHaveBeenCalledWith('/AppGroup/shared-images/qr code.png');
});

it.each(['decode', 'route'])('deletes a shared copy when %s fails', async stage => {
  const failure = new Error('Image processing failed');
  if (stage === 'decode') jest.mocked(readQRCodeFromImageFile).mockRejectedValueOnce(failure);
  else {
    jest.mocked(DeeplinkSchemaMatch.navigationRouteFor).mockImplementationOnce(() => {
      throw failure;
    });
  }
  renderHook(() => useCompanionListeners());

  await act(async () => {
    await mockSharedImageHandler({
      url: 'file:///AppGroup/shared-images/failure.png',
      sharedImage: true,
    });
  });

  expect(RNFS.unlink).toHaveBeenCalledWith('/AppGroup/shared-images/failure.png');
  expect(presentAlert).toHaveBeenCalled();
});

it.each([false, true])('preserves ordinary Open With images when decode failure is %s', async fails => {
  const url = 'file:///Users/alice/shared-images/original.png';
  if (fails) jest.mocked(readQRCodeFromImageFile).mockRejectedValueOnce(new Error('No QR code'));
  jest.mocked(Linking.getInitialURL).mockResolvedValue(url);

  renderHook(() => useCompanionListeners());
  await act(async () => {});

  expect(readQRCodeFromImageFile).toHaveBeenCalledWith(url);
  expect(RNFS.unlink).not.toHaveBeenCalled();
});

it('opens a PSBT picked from the menu by its contents, as the copy of the file is gone by then', async () => {
  jest
    .mocked(showFilePickerAndReadFile)
    .mockResolvedValue({ data: 'cHNidP8BAA==', uri: '/Caches/uuid/signed.PSBT', fileName: 'signed.PSBT' });
  renderHook(() => useCompanionListeners());

  await act(async () => {
    await jest.mocked(setNativeOpenFileHandler).mock.calls[0][0]!();
  });

  expect(navigationRef.navigate).toHaveBeenCalledWith('SendDetailsRoot', {
    screen: 'PsbtWithHardwareWallet',
    params: { deepLinkPSBT: 'cHNidP8BAA==' },
  });
  expect(DeeplinkSchemaMatch.navigationRouteFor).not.toHaveBeenCalled();
});

it.each([
  ['{"xfp":"168DD603","xpub":"Zpub74a","path":"m/48\'/0\'/0\'/2\'"}', true],
  ['{"xfp":"168DD603"}', false],
  ['not json', false],
])('takes a cosigner picked from the menu by its contents, if it is one: %s', async (data, isCosigner) => {
  jest.mocked(showFilePickerAndReadFile).mockResolvedValue({ data, uri: '/Caches/uuid/my.bwcosigner', fileName: 'my.bwcosigner' });
  renderHook(() => useCompanionListeners());

  await act(async () => {
    await jest.mocked(setNativeOpenFileHandler).mock.calls[0][0]!();
  });

  expect(mockStorage.setSharedCosigner.mock.calls).toEqual(isCosigner ? [[data]] : []);
  expect(navigationRef.navigate).not.toHaveBeenCalled();
  expect(DeeplinkSchemaMatch.navigationRouteFor).not.toHaveBeenCalled();
});

it('skips the clipboard on resume when the native tap already consumed the notification', async () => {
  mockStorage.wallets = [{ getID: () => 'wallet' }];
  const appState = AppState as { currentState: AppStateStatus };
  const originalState = appState.currentState;
  appState.currentState = 'active';
  let onAppStateChange!: (state: AppStateStatus) => Promise<void>;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    onAppStateChange = listener as typeof onAppStateChange;
    return { remove: jest.fn() };
  });
  jest
    .mocked(getStoredNotifications)
    .mockResolvedValueOnce([{ type: 100, walletID: 'wallet', foreground: false, userInteraction: true, address: '', txid: '', hash: '' }]);
  renderHook(useCompanionListeners);
  try {
    await act(async () => {
      appState.currentState = 'background';
      await onAppStateChange('background');
      await jest.mocked(initializeNotifications).mock.calls[0][0]?.(true);
      appState.currentState = 'active';
      await onAppStateChange('active');
    });
  } finally {
    appState.currentState = originalState;
  }

  expect(mockUpdateClipboard.onNotificationOpened).toHaveBeenCalledTimes(1);
  expect(navigationRef.navigate).toHaveBeenCalledWith('WalletTransactions', { walletID: 'wallet' });
  expect(mockUpdateClipboard.onEnterForeground).toHaveBeenCalledWith('background', { skipRead: true });
});
