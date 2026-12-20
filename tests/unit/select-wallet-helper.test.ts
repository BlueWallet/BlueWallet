import selectWallet from '../../helpers/select-wallet';
import type { TWallet } from '../../class/wallets/types';

it('returns the selected wallet when the calling screen regains focus', async () => {
  let onFocus: (() => void) | undefined;
  const unsubscribe = jest.fn();
  const navigation = {
    navigate: jest.fn(),
    goBack: jest.fn(),
    addListener: jest.fn((_event, callback) => {
      onFocus = callback;
      return unsubscribe;
    }),
  };
  const wallet = {} as TWallet;
  const selected = selectWallet(navigation as unknown as Parameters<typeof selectWallet>[0], 'WalletTransactions', null);
  const params = navigation.navigate.mock.calls[0][1];
  params.onWalletSelect(wallet);

  expect(navigation.goBack).toHaveBeenCalledTimes(1);
  expect(unsubscribe).not.toHaveBeenCalled();
  onFocus?.();
  await expect(selected).resolves.toBe(wallet);
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});
