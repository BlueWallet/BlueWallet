import AsyncStorage from '@react-native-async-storage/async-storage';

import { startAndDecrypt } from '../../blue_modules/start-and-decrypt';
import { BlueApp } from '../../class/blue-app';
import { SegwitP2SHWallet } from '../../class/wallets/segwit-p2sh-wallet';

const singleton = BlueApp.getInstance();

async function resetSingleton() {
  singleton.wallets = [];
  singleton.tx_metadata = {};
  singleton.counterparty_metadata = {};
  singleton.address_metadata = {};
  singleton.cachedPassword = false;
  await AsyncStorage.clear();
}

async function seedEncryptedWallet(password: string) {
  const storage = new BlueApp();
  const wallet = new SegwitP2SHWallet();
  wallet.setLabel('real');
  await wallet.generate();
  storage.wallets.push(wallet);
  await storage.saveToDisk();
  await storage.encryptStorage(password);
  return storage.getItem('data');
}

async function resetSingletonKeepData() {
  singleton.wallets = [];
  singleton.tx_metadata = {};
  singleton.counterparty_metadata = {};
  singleton.address_metadata = {};
  singleton.cachedPassword = false;
}

describe('startAndDecrypt', () => {
  beforeEach(async () => {
    await resetSingleton();
  });

  it('returns false when encrypted storage is given an empty password', async () => {
    const before = await seedEncryptedWallet('password');
    await resetSingletonKeepData();

    const result = await startAndDecrypt(true, async () => '');

    expect(result).toBe(false);
    expect(singleton.getWallets()).toHaveLength(0);
    expect(await singleton.storageIsEncrypted()).toBe(true);
    expect(await singleton.getItem('data')).toBe(before);
  });

  it('returns false when encrypted storage prompt resolves undefined', async () => {
    const before = await seedEncryptedWallet('password');
    await resetSingletonKeepData();

    const result = await startAndDecrypt(true, async () => undefined);

    expect(result).toBe(false);
    expect(singleton.getWallets()).toHaveLength(0);
    expect(await singleton.getItem('data')).toBe(before);
  });

  it('returns false for a wrong password on encrypted storage', async () => {
    await seedEncryptedWallet('password');
    await resetSingletonKeepData();

    const result = await startAndDecrypt(true, async () => 'wrong');

    expect(result).toBe(false);
    expect(singleton.getWallets()).toHaveLength(0);
  });

  it('returns true and loads wallets for the correct password', async () => {
    await seedEncryptedWallet('password');
    await resetSingletonKeepData();

    const result = await startAndDecrypt(false, async () => 'password');

    expect(result).toBe(true);
    expect(singleton.getWallets()).toHaveLength(1);
    expect(singleton.getWallets()[0].getLabel()).toBe('real');
  });

  it('returns true when storage is not encrypted and there is no wallet data', async () => {
    const result = await startAndDecrypt(false, async () => '');

    expect(result).toBe(true);
    expect(singleton.getWallets()).toHaveLength(0);
  });
});
