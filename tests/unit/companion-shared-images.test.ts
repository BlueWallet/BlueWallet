import { act, renderHook } from '@testing-library/react-native';
import { Linking } from 'react-native';
import RNFS from 'react-native-fs';
import { readQRCodeFromImageFile, showFilePickerAndReadFile } from '../../blue_modules/fs';
import DeeplinkSchemaMatch from '../../class/deeplink-schema-match';
import presentAlert from '../../components/Alert';
import useCompanionListeners from '../../hooks/useCompanionListeners';
import { setNativeOpenFileHandler } from '../../hooks/useMenuActions';
import { navigationRef } from '../../NavigationService';
import type { OpenURLEvent } from '../../helpers/sharedImage';

let mockSharedImageHandler: (event: OpenURLEvent) => Promise<void>;
const mockStorage = {
  wallets: [],
  walletsInitialized: true,
  setSharedCosigner: jest.fn(),
  isStorageEncrypted: async () => false,
};

jest.mock('../../navigation/handoffLinking', () => ({ getInitialHandoffURL: jest.fn(), subscribeToHandoff: () => () => {} }));
jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => mockStorage,
}));
jest.mock('../../hooks/context/useSettings', () => ({
  useSettings: () => ({ isClipboardGetContentEnabled: false }),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn() }),
}));
jest.mock('../../NavigationService', () => ({
  navigationRef: { navigate: jest.fn() },
  getCurrentWalletID: jest.fn(() => 'current-wallet'),
}));
jest.mock('../../blue_modules/arkade-background', () => ({}));
jest.mock('../../blue_modules/currency', () => ({}));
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
}));
jest.mock('../../class/wallets/lightning-ark-wallet', () => ({}));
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
  default: () => ({}),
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
