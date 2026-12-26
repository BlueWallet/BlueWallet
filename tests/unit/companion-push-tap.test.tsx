import 'react-native-gesture-handler/jestSetup';
import React from 'react';
import { act, render } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { clearStoredNotifications, getStoredNotifications, initializeNotifications } from '../../blue_modules/notifications';
import DrawerRoot from '../../navigation/DrawerRoot';
import { appStarts, navigationRef } from '../../NavigationService';

const ADDRESS = 'bc1qh6tf004ty7z7un2v5ntu4mkf630545gvhs45u7';
const mockWallet = {
  getID: () => 'wallet-id',
  type: 'HDsegwitBech32',
  chain: 'ONCHAIN',
  weOwnAddress: (address: string) => address === ADDRESS,
  weOwnTransaction: () => false,
  getHideTransactionsInWalletsList: () => false,
};
let mockSetWallets: (wallets: (typeof mockWallet)[]) => void;
const mockStorage = {
  walletsInitialized: true,
  fetchAndSaveWalletTransactions: jest.fn(),
  refreshAllWalletTransactions: jest.fn(),
  saveToDisk: jest.fn(),
  setSharedCosigner: jest.fn(),
  isStorageEncrypted: async () => false,
};

jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => {
    const [wallets, setWallets] = require('react').useState([]);
    mockSetWallets = setWallets;
    return { ...mockStorage, wallets };
  },
}));
jest.mock('../../hooks/context/useSettings', () => ({ useSettings: () => ({ isClipboardGetContentEnabled: false }) }));
// only the routes a push leads to
jest.mock('../../navigation/DetailViewScreensStack', () => {
  const { createNativeStackNavigator: create } = require('@react-navigation/native-stack');
  const Stack = create();
  const Screen = () => null;
  const DetailViewStackScreensStack = () => (
    <Stack.Navigator>
      <Stack.Screen name="WalletsList" component={Screen} />
      <Stack.Screen name="WalletTransactions" component={Screen} />
      <Stack.Screen name="ReceiveDetails" component={Screen} />
    </Stack.Navigator>
  );
  return { __esModule: true, default: DetailViewStackScreensStack };
});
jest.mock('../../screen/wallets/DrawerList', () => ({ __esModule: true, default: () => null }));
jest.mock('../../blue_modules/notifications', () => ({
  initializeNotifications: jest.fn(),
  getStoredNotifications: jest.fn(),
  clearStoredNotifications: jest.fn(),
  getDeliveredNotifications: jest.fn(async () => []),
  removeAllDeliveredNotifications: jest.fn(),
  setApplicationIconBadgeNumber: jest.fn(),
}));
jest.mock('../../blue_modules/arkade-background', () => ({}));
jest.mock('../../blue_modules/currency', () => ({}));
jest.mock('../../blue_modules/fs', () => ({}));
jest.mock('../../class/wallets/lightning-ark-wallet', () => ({ LightningArkWallet: class {} }));
jest.mock('../../class/deeplink-schema-match', () => ({ __esModule: true, default: {} }));
jest.mock('../../components/Alert', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../components/Context/recentMenuItems', () => ({
  setAvailableRecentWalletIDs: jest.fn(),
  setHiddenRecentWalletIDs: jest.fn(),
  setRecentMenuItemsEnabled: jest.fn(async () => {}),
}));
jest.mock('../../hooks/useWidgetCommunication', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../hooks/useHandoffListener', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../hooks/useClipboardDetection', () => ({ __esModule: true, default: () => ({}) }));
jest.mock('../../hooks/useMenuActions', () => ({
  __esModule: true,
  default: jest.fn(),
  setNativeMenuWalletsInitialized: jest.fn(),
  setNativeOpenFileHandler: jest.fn(),
}));
jest.mock('../../hooks/usePendingSharedImage', () => ({ __esModule: true, default: jest.fn() }));

const Root = createNativeStackNavigator();
const Send = createNativeStackNavigator();
const Screen = () => null;
const SendDetailsRoot = () => (
  <Send.Navigator>
    <Send.Screen name="SendDetails" component={Screen} />
  </Send.Navigator>
);

/** DrawerRoot as it sits in the app */
const App = () => (
  <NavigationContainer ref={navigationRef}>
    <Root.Navigator>
      <Root.Screen name="DrawerRoot" component={DrawerRoot} />
      <Root.Screen name="SendDetailsRoot" component={SendDetailsRoot} />
    </Root.Navigator>
  </NavigationContainer>
);

/** The wallet is added after the handler got registered */
const renderApp = () => {
  render(<App />);
  act(() => mockSetWallets([mockWallet]));
};

const processPush = async (payload: object) => {
  jest.mocked(getStoredNotifications).mockResolvedValue([payload as never]);
  const processPushNotifications = jest.mocked(initializeNotifications).mock.calls[0][0]!;
  let handled;
  await act(async () => {
    const processing = processPushNotifications();
    await jest.advanceTimersByTimeAsync(200); // delay before processing
    handled = await processing;
  });
  return handled;
};

const tapped = { foreground: false, userInteraction: true };

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('opens the wallet a tapped push is about', async () => {
  renderApp();

  expect(await processPush({ ...tapped, type: 2, address: ADDRESS })).toBe(true);

  expect(navigationRef.getCurrentRoute()).toMatchObject({ name: 'WalletTransactions', params: { walletID: 'wallet-id' } });
  expect(mockStorage.fetchAndSaveWalletTransactions).toHaveBeenCalledWith('wallet-id');
});

it('opens the address of a tapped push about an unconfirmed transaction, type coming as a string', async () => {
  renderApp();

  await processPush({ ...tapped, type: '3', address: ADDRESS });

  expect(navigationRef.getCurrentRoute()).toMatchObject({ name: 'ReceiveDetails', params: { walletID: 'wallet-id', address: ADDRESS } });
});

it.each([true, false])('only refreshes the wallet when the push was not tapped, foreground: %s', async foreground => {
  renderApp();

  expect(await processPush({ foreground, userInteraction: false, type: 2, address: ADDRESS })).toBe(false);

  expect(navigationRef.getCurrentRoute()?.name).toBe('WalletsList');
  expect(mockStorage.fetchAndSaveWalletTransactions).toHaveBeenCalledWith('wallet-id');
});

it('does not open a wallet that is gone', async () => {
  renderApp();

  expect(await processPush({ ...tapped, type: 100, walletID: 'gone' })).toBe(false);

  expect(navigationRef.getCurrentRoute()?.name).toBe('WalletsList');
});

it('does not take the user out of a modal flow', async () => {
  renderApp();
  act(() => navigationRef.navigate('SendDetailsRoot', { screen: 'SendDetails', params: { walletID: 'wallet-id' } }));

  expect(await processPush({ ...tapped, type: 2, address: ADDRESS })).toBe(false);

  expect(navigationRef.getCurrentRoute()?.name).toBe('SendDetails');
  expect(mockStorage.fetchAndSaveWalletTransactions).toHaveBeenCalledWith('wallet-id');
});

it('leaves a push stored when Android has started the app again and this tree, still on screen, is the old one', async () => {
  renderApp();
  appStarts.count++;

  expect(await processPush({ ...tapped, type: 2, address: ADDRESS })).toBe(false);

  expect(clearStoredNotifications).not.toHaveBeenCalled();
  expect(navigationRef.getCurrentRoute()?.name).toBe('WalletsList');
});
