import { activeWalletID } from '../../navigation/activeWallet';

it('inherits the receive wallet through a child sheet without selecting it on unrelated screens', () => {
  const receive = { name: 'ReceiveDetails', params: { walletID: 'a' } };
  expect(activeWalletID({ routes: [receive, { name: 'ReceiveCustomAmount' }], index: 1 } as any)).toBe('a');
  expect(activeWalletID({ routes: [receive, { name: 'Settings' }], index: 1 } as any)).toBeUndefined();
});

it('follows the active root modal and falls back to the covered wallet when needed', () => {
  const drawer = { name: 'DrawerRoot', state: { routes: [{ name: 'WalletTransactions', params: { walletID: 'a' } }], index: 0 } };
  const modal = { name: 'ScanLNDInvoiceRoot', state: { routes: [{ name: 'LnurlPaySuccess', params: { fromWalletID: 'b' } }], index: 0 } };
  expect(activeWalletID({ routes: [drawer, modal], index: 1 } as any)).toBe('b');
  expect(activeWalletID({ routes: [drawer, { name: 'SendDetailsRoot' }], index: 1 } as any)).toBe('a');
  expect(activeWalletID({ routes: [drawer, { name: 'Settings' }], index: 1 } as any)).toBeUndefined();
});

it('keeps the covered wallet selected while choosing a wallet for Azteco redemption', () => {
  const drawer = { name: 'DrawerRoot', state: { routes: [{ name: 'WalletTransactions', params: { walletID: 'a' } }], index: 0 } };
  const modal = { name: 'AztecoRedeemRoot', state: { routes: [{ name: 'AztecoRedeem' }, { name: 'SelectWallet' }], index: 1 } };
  expect(activeWalletID({ routes: [drawer, modal], index: 1 } as any)).toBe('a');
  modal.state.routes[1] = { name: 'SelectWallet', params: { walletID: 'b' } } as any;
  expect(activeWalletID({ routes: [drawer, modal], index: 1 } as any)).toBe('b');
});
