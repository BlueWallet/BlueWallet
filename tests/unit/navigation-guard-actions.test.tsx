import React from 'react';
import { act, render } from '@testing-library/react-native';
import { CommonActions, NavigationAction } from '@react-navigation/native';
import { Navigation } from '../../App';
import * as navigationGuard from '../../navigation/navigationGuard';

const mockDispatch = jest.fn();
const mockGetCurrentRoute = jest.fn();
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
  scanNavigationFailed: (...args: unknown[]) => mockScanNavigationFailed(...args),
}));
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

beforeEach(() => jest.clearAllMocks());

test('reports an authorized scanner action that could not be handled without replaying it', () => {
  render(<Navigation colorScheme="light" />);
  act(() =>
    mockUnhandledAction({
      ...CommonActions.navigate('ScanQRCode', { requestId: 'scan-1' }),
      navigationGuardValidated: true,
    } as navigationGuard.GuardedNavigationAction),
  );
  expect(mockScanNavigationFailed).toHaveBeenCalledWith('scan-1');
  expect(mockDispatch).not.toHaveBeenCalled();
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
