import { act, renderHook } from '@testing-library/react-native';
import { AppState, AppStateStatus, Linking } from 'react-native';
import RNFS from 'react-native-fs';
import { readQRCodeFromImageFile } from '../../blue_modules/fs';
import DeeplinkSchemaMatch from '../../class/deeplink-schema-match';
import presentAlert from '../../components/Alert';
import { getStoredNotifications, removeAllDeliveredNotifications } from '../../blue_modules/notifications';
import useCompanionListeners from '../../hooks/useCompanionListeners';
import type { OpenURLEvent } from '../../helpers/sharedImage';

let mockSharedImageHandler: (event: OpenURLEvent) => Promise<void>;
const mockStorage = {
  wallets: [] as { getID: () => string }[],
  walletsInitialized: true,
  isStorageEncrypted: async () => false,
};
const mockClipboardAppState = jest.fn();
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
  navigationRef: { navigate: jest.fn() },
  getCurrentWalletID: jest.fn(() => 'current-wallet'),
}));
jest.mock('../../blue_modules/arkade-background', () => ({ reconcileArkBackgroundTaskResults: jest.fn() }));
jest.mock('../../blue_modules/currency', () => ({ updateExchangeRate: jest.fn() }));
jest.mock('../../blue_modules/fs', () => ({
  readQRCodeFromImageFile: jest.fn(),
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
  getStoredNotifications: jest.fn(),
  clearStoredNotifications: jest.fn(),
  getDeliveredNotifications: jest.fn(async () => []),
  removeAllDeliveredNotifications: jest.fn(),
  setApplicationIconBadgeNumber: jest.fn(),
}));
jest.mock('../../class/wallets/lightning-ark-wallet', () => ({ LightningArkWallet: class {} }));
jest.mock('../../class/deeplink-schema-match', () => ({
  __esModule: true,
  default: { hasSchema: jest.fn(() => false), navigationRouteFor: jest.fn() },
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
  default: () => mockClipboardAppState,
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
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
  jest.mocked(RNFS.unlink).mockResolvedValue(undefined);
  jest.mocked(readQRCodeFromImageFile).mockResolvedValue('bitcoin:address');
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

it.each([true, false])('waits for notification handling before resuming clipboard detection (tapped: %s)', async tapped => {
  mockStorage.wallets = [{ getID: () => 'wallet' }];
  jest
    .mocked(getStoredNotifications)
    .mockResolvedValue(
      tapped ? [{ type: 100, walletID: 'wallet', foreground: false, userInteraction: true, address: '', txid: '', hash: '' }] : [],
    );
  let change!: (state: AppStateStatus) => void;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    change = listener as typeof change;
    return { remove: jest.fn() };
  });
  renderHook(useCompanionListeners);
  act(() => {
    change('background');
    change('active');
  });
  expect(mockClipboardAppState.mock.calls).toEqual([['background']]);
  expect(removeAllDeliveredNotifications).not.toHaveBeenCalled();
  await act(async () => {});
  expect(mockClipboardAppState).toHaveBeenLastCalledWith('active', tapped);
  expect(removeAllDeliveredNotifications).toHaveBeenCalledTimes(1);
  if (tapped) expect(mockNavigate).toHaveBeenCalledWith('WalletTransactions', { walletID: 'wallet' });
  else expect(mockNavigate).not.toHaveBeenCalled();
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
