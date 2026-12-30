import { renderHook } from '@testing-library/react-native';
import useWalletSubscribe from '../../hooks/useWalletSubscribe';

let mockWallets: any[] = [];
jest.mock('../../hooks/context/useStorage', () => ({ useStorage: () => ({ wallets: mockWallets }) }));

it('allows a missing wallet when requested and subscribes if it becomes available', () => {
  mockWallets = [];
  const { result, rerender, unmount } = renderHook(() => useWalletSubscribe('wallet', { allowMissing: true }));
  expect(result.current).toBeUndefined();
  const wallet = { getID: () => 'wallet', getLastTxFetch: () => 1 };
  mockWallets = [wallet];
  rerender({});
  expect(result.current?.getID()).toBe('wallet');
  unmount();
});

it('keeps the strict missing-wallet behavior for existing callers', () => {
  mockWallets = [];
  expect(() => renderHook(() => useWalletSubscribe('missing'))).toThrow('Wallet with ID missing not found');
});

it('does not reuse a cached wallet for a different wallet ID', () => {
  mockWallets = [{ getID: () => 'first', getLastTxFetch: () => 1 }];
  const { result, rerender, unmount } = renderHook(({ walletID }) => useWalletSubscribe(walletID, { allowMissing: true }), {
    initialProps: { walletID: 'first' },
  });
  expect(result.current?.getID()).toBe('first');
  mockWallets = [];
  rerender({ walletID: 'second' });
  expect(result.current).toBeUndefined();
  unmount();
});
