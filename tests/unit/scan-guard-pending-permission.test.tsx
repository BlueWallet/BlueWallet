import React from 'react';
import { act, render } from '@testing-library/react-native';
import { CommonActions, NavigationAction } from '@react-navigation/native';
import { Navigation } from '../../App';
import * as navigationGuard from '../../navigation/navigationGuard';

const mockDispatch = jest.fn();
const mockGetCurrentRoute = jest.fn();
const mockRequestCamera = jest.fn();
const mockIsScanActive = jest.fn();
const mockScanNavigationFailed = jest.fn();
let mockUnhandledAction: (action: NavigationAction) => void;

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  NavigationContainer: ({
    children,
    onUnhandledAction,
  }: {
    children: React.ReactNode;
    onUnhandledAction: (action: NavigationAction) => void;
  }) => {
    mockUnhandledAction = onUnhandledAction;
    return children;
  },
}));
jest.mock('../../NavigationService', () => ({
  navigationRef: {
    getRootState: () => ({ key: 'root', index: 0, routeNames: ['DrawerRoot', 'ScanQRCode'], routes: [{ name: 'DrawerRoot' }] }),
    getCurrentRoute: () => mockGetCurrentRoute(),
    dispatch: (...args: unknown[]) => mockDispatch(...args),
  },
}));
jest.mock('../../hooks/useScanQRCode', () => ({
  isScanRequestActive: (...args: unknown[]) => mockIsScanActive(...args),
  scanNavigationFailed: (...args: unknown[]) => mockScanNavigationFailed(...args),
}));
jest.mock('../../helpers/scan-qr', () => ({ requestCameraAuthorization: () => mockRequestCamera() }));
jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({ wallets: [], walletsInitialized: true, saveToDisk: jest.fn() }),
}));
jest.mock('../../hooks/useBiometrics', () => ({
  useBiometrics: () => ({ isBiometricUseEnabled: jest.fn() }),
  unlockWithBiometrics: jest.fn(),
}));
jest.mock('../../navigation/MasterView', () => () => null);
jest.mock('@react-navigation/devtools', () => ({ useLogger: jest.fn() }));
jest.mock('../../navigation/linking', () => ({ linking: {} }));
jest.mock('../../components/Context/StorageProvider', () => ({ StorageProvider: 'StorageProvider' }));
jest.mock('../../components/Context/SettingsProvider', () => ({ SettingsProvider: 'SettingsProvider' }));
jest.mock('../../components/themes', () => ({ BlueDarkTheme: {}, BlueDefaultTheme: {} }));

beforeEach(() => {
  jest.clearAllMocks();
  mockIsScanActive.mockReturnValue(true);
});

const startRequest = () => mockUnhandledAction(CommonActions.navigate('ScanQRCode', { requestId: 'scan-1' }));

test('does not replay scanner navigation if the request is cancelled during camera authorization', async () => {
  let resolvePermission!: () => void;
  mockRequestCamera.mockImplementation(
    () =>
      new Promise<void>(resolve => {
        resolvePermission = resolve;
      }),
  );
  render(<Navigation colorScheme="light" />);
  act(startRequest);
  expect(mockRequestCamera).toHaveBeenCalledTimes(1);
  expect(mockDispatch).not.toHaveBeenCalled();
  mockIsScanActive.mockReturnValue(false);
  await act(async () => {
    resolvePermission();
    await Promise.resolve();
  });
  expect(mockDispatch).not.toHaveBeenCalled();
});

test('replays scanner navigation when the request remains active', async () => {
  mockRequestCamera.mockResolvedValue(undefined);
  render(<Navigation colorScheme="light" />);
  await act(async () => {
    startRequest();
    await Promise.resolve();
  });
  expect(mockDispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'NAVIGATE',
      target: 'root',
      navigationGuardValidated: true,
      payload: expect.objectContaining({ name: 'ScanQRCode', params: { requestId: 'scan-1' } }),
    }),
  );
});

test('settles the request if camera authorization fails', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  mockRequestCamera.mockRejectedValue(new Error('permission failed'));
  render(<Navigation colorScheme="light" />);
  await act(async () => {
    startRequest();
    await Promise.resolve();
  });
  expect(mockDispatch).not.toHaveBeenCalled();
  expect(mockScanNavigationFailed).toHaveBeenCalledWith('scan-1');
  log.mockRestore();
});

test('returns a denied shortcut to the wallet list', async () => {
  mockGetCurrentRoute.mockReturnValue({ name: 'AppShortcut' });
  const validation = jest.spyOn(navigationGuard, 'validateGuardedRoute').mockResolvedValueOnce({ allowed: false });
  render(<Navigation colorScheme="light" />);
  await act(async () => {
    mockUnhandledAction(CommonActions.navigate('WalletExport', { walletID: 'wallet-1' }));
    await Promise.resolve();
  });
  expect(mockDispatch).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'POP_TO', payload: expect.objectContaining({ name: 'DrawerRoot' }) }),
  );
  validation.mockRestore();
});
