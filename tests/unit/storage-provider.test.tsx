import { useContext } from 'react';
import { act, renderHook } from '@testing-library/react-native';

import { BlueApp } from '../../class/blue-app';
import { SegwitBech32Wallet } from '../../class/wallets/segwit-bech32-wallet';
import { StorageContext, StorageProvider } from '../../components/Context/StorageProvider';

it('does not save metadata of the real storage into a newly created fake storage', async () => {
  const { result } = renderHook(() => useContext(StorageContext)!, { wrapper: StorageProvider });

  const addWallet = async () => {
    const wallet = new SegwitBech32Wallet();
    await wallet.generate();
    await act(async () => {
      result.current.addWallet(wallet);
      await result.current.saveToDisk();
    });
  };

  result.current.txMetadata.txid = { memo: 'real memo' };
  result.current.counterpartyMetadata.paymentCode = { label: 'real counterparty' };
  result.current.addressMetadata.address = { label: 'real address' };
  await addWallet();
  await result.current.encryptStorage('password');

  await result.current.createFakeStorage('fakePassword');
  act(() => result.current.resetWallets());
  await addWallet();

  const fake = new BlueApp();
  expect(await fake.loadFromDisk('fakePassword')).toBe(true);
  expect(fake.wallets).toHaveLength(1);
  expect(fake.tx_metadata).toEqual({});
  expect(fake.counterparty_metadata).toEqual({});
  expect(fake.address_metadata).toEqual({});

  const real = new BlueApp();
  expect(await real.loadFromDisk('password')).toBe(true);
  expect(real.tx_metadata).toEqual({ txid: { memo: 'real memo' } });
});
