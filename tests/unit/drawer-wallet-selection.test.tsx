import React from 'react';
import { render } from '@testing-library/react-native';
import type { DrawerContentComponentProps } from '@react-navigation/drawer';
import DrawerList from '../../screen/wallets/DrawerList';

const mockWallets = [{ getID: () => 'wallet-a' }, { getID: () => 'wallet-b' }];
let mockDrawerStatus: 'open' | 'closed' = 'open';
const mockCarousel = jest.fn((_props: { selectedWallet?: string; testID?: string }) => null);

jest.mock('@react-navigation/drawer', () => ({
  DrawerContentScrollView: ({ children }: { children: React.ReactNode }) => children,
  useDrawerStatus: () => mockDrawerStatus,
}));
jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({ wallets: mockWallets, selectedWalletID: () => 'stale-wallet' }),
}));
jest.mock('../../hooks/context/useSettings', () => ({ useSettings: () => ({ isTotalBalanceEnabled: false }) }));
jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: { elevated: '#fff' } }) }));
jest.mock('../../components/WalletsCarousel', () => ({
  __esModule: true,
  default: (props: { selectedWallet?: string; testID?: string }) => mockCarousel(props),
}));
jest.mock('../../components/Header', () => ({ Header: () => null }));
jest.mock('../../components/TotalWalletsBalance', () => () => null);
jest.mock('../../screen/settings/Settings', () => ({ SettingsContent: () => null }));

const drawerProps = (routes: object[], index: number) =>
  ({
    navigation: { navigate: jest.fn() },
    state: { routes: [{ name: 'DetailViewStackScreensStack', state: { routes, index } }] },
  }) as unknown as DrawerContentComponentProps;

const selectedWallet = () => mockCarousel.mock.calls[mockCarousel.mock.calls.length - 1][0];

beforeEach(() => {
  mockCarousel.mockClear();
  mockDrawerStatus = 'open';
});

it('only exposes the wallet list identifier while the drawer is open', () => {
  const screen = render(<DrawerList {...drawerProps([{ name: 'WalletsList' }], 0)} />);
  expect(selectedWallet().testID).toBe('WalletsList');

  mockDrawerStatus = 'closed';
  screen.rerender(<DrawerList {...drawerProps([{ name: 'WalletsList' }], 0)} />);
  expect(selectedWallet().testID).toBeUndefined();

  mockDrawerStatus = 'open';
  screen.rerender(<DrawerList {...drawerProps([{ name: 'WalletsList' }], 0)} />);
  expect(selectedWallet().testID).toBe('WalletsList');
});

it('restores the current wallet selection when the drawer is reopened', () => {
  const props = drawerProps([{ name: 'WalletsList' }, { name: 'WalletTransactions', params: { walletID: 'wallet-b' } }], 1);
  const screen = render(<DrawerList {...props} />);
  expect(selectedWallet().selectedWallet).toBe('wallet-b');

  screen.unmount();
  render(<DrawerList {...props} />);
  expect(selectedWallet().selectedWallet).toBe('wallet-b');
});

it('does not dim every card when the current wallet is absent or the wallet list is active', () => {
  const screen = render(<DrawerList {...drawerProps([{ name: 'WalletTransactions', params: { walletID: 'missing' } }], 0)} />);
  expect(selectedWallet().selectedWallet).toBeUndefined();

  screen.rerender(
    <DrawerList {...drawerProps([{ name: 'WalletsList' }, { name: 'WalletTransactions', params: { walletID: 'wallet-b' } }], 0)} />,
  );
  expect(selectedWallet().selectedWallet).toBeUndefined();
});

it.each(['Settings', 'ManageWallets', 'ReceiveDetails', 'LnurlAuth'])('does not dim wallets on %s without a wallet ID', name => {
  const screen = render(<DrawerList {...drawerProps([{ name: 'WalletTransactions', params: { walletID: 'wallet-b' } }, { name }], 1)} />);
  expect(selectedWallet().selectedWallet).toBeUndefined();

  screen.rerender(<DrawerList {...drawerProps([{ name: 'WalletDetails', params: { walletID: 'wallet-a' } }], 0)} />);
  expect(selectedWallet().selectedWallet).toBe('wallet-a');
});

it.each(['ReceiveDetails', 'LnurlAuth'])('selects the wallet when %s receives a valid optional wallet ID', name => {
  render(<DrawerList {...drawerProps([{ name, params: { walletID: 'wallet-a' } }], 0)} />);
  expect(selectedWallet().selectedWallet).toBe('wallet-a');
});

it.each([
  ['LnurlPaySuccess', 'fromWalletID'],
  ['SelectWallet', 'selectedWalletID'],
])('selects a valid wallet passed to %s through %s', (name, key) => {
  render(<DrawerList {...drawerProps([{ name, params: { [key]: 'wallet-b' } }], 0)} />);
  expect(selectedWallet().selectedWallet).toBe('wallet-b');
});
