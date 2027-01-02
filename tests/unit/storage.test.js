import AsyncStorage from '@react-native-async-storage/async-storage';
import assert from 'assert';

import { BlueApp } from '../../class/blue-app';
import { HDSegwitBech32Wallet } from '../../class/wallets/hd-segwit-bech32-wallet';
import { SegwitP2SHWallet } from '../../class/wallets/segwit-p2sh-wallet';
import { WatchOnlyWallet } from '../../class/wallets/watch-only-wallet';

jest.mock('../../blue_modules/BlueElectrum', () => {
  return {
    ensureConnected: jest.fn().mockResolvedValue(true),
  };
});

beforeEach(async () => {
  await AsyncStorage.clear();
});

it('Appstorage - loadFromDisk works', async () => {
  /** @type {BlueApp} */
  const Storage = new BlueApp();
  const w = new SegwitP2SHWallet();
  w.setLabel('testlabel');
  await w.generate();
  Storage.wallets.push(w);
  Storage.tx_metadata = {
    txid: {
      memo: 'tx label',
    },
  };
  Storage.counterparty_metadata = {
    'payment code': {
      label: 'yegor letov',
    },
  };
  await Storage.saveToDisk();

  // saved, now trying to load

  const Storage2 = new BlueApp();
  await Storage2.loadFromDisk();
  assert.strictEqual(Storage2.wallets.length, 1);
  assert.strictEqual(Storage2.wallets[0].getLabel(), 'testlabel');
  assert.strictEqual(Storage2.tx_metadata.txid.memo, 'tx label');
  assert.strictEqual(Storage2.counterparty_metadata['payment code'].label, 'yegor letov');
  let isEncrypted = await Storage2.storageIsEncrypted();
  assert.ok(!isEncrypted);

  // emulating encrypted storage (and testing flag)

  await AsyncStorage.setItem('data', false);
  await AsyncStorage.setItem(BlueApp.FLAG_ENCRYPTED, '1');
  const Storage3 = new BlueApp();
  isEncrypted = await Storage3.storageIsEncrypted();
  assert.ok(isEncrypted);
});

it('Appstorage - loadFromDisk works with ambiguous descriptor in watch-only wallet', async () => {
  let Storage = new BlueApp();
  // Test that wpkh() descriptors are identified by script type, not path
  const w = new WatchOnlyWallet();
  w.setSecret(
    'wpkh([97311f91/0/0]xpub6C85eQDGy5NKEqCPnrnf4QcvxQCzRiTZFTa6YfuDU1hSQGWQHf6QBHogKXaS8hUhtvk6ND4btTdiWic26UKrk1pWrU4CQGrQoGxd6DP33Sw)',
  );
  w.init();
  const addressSegwit = w._getExternalAddressByIndex(0);
  assert.ok(addressSegwit.startsWith('bc1q'), 'not segwit address, got: ' + addressSegwit);

  Storage.wallets.push(w);
  await Storage.saveToDisk();
  Storage = undefined;

  // saved, now trying to load

  const Storage2 = new BlueApp();
  await Storage2.loadFromDisk();
  assert.strictEqual(Storage2.wallets.length, 1);
  const w2 = Storage2.wallets[0];

  assert.strictEqual(w2._getExternalAddressByIndex(0), addressSegwit);
  assert.strictEqual(w2.segwitType, 'p2wpkh');
});

it('Appstorage - loadFromDisk works with ambiguous descriptor in watch-only wallet 2', async () => {
  let Storage = new BlueApp();
  // Test that p2tr() descriptors are identified by script type, not path
  const w = new WatchOnlyWallet();
  w.setSecret(
    "tr([97311f91/44'/0'/0']xpub6C85eQDGy5NKEqCPnrnf4QcvxQCzRiTZFTa6YfuDU1hSQGWQHf6QBHogKXaS8hUhtvk6ND4btTdiWic26UKrk1pWrU4CQGrQoGxd6DP33Sw",
  );
  w.init();
  const addressSegwit = w._getExternalAddressByIndex(0);
  assert.ok(addressSegwit.startsWith('bc1p'), 'not taproot address, got: ' + addressSegwit);

  Storage.wallets.push(w);
  await Storage.saveToDisk();
  Storage = undefined;

  // saved, now trying to load

  const Storage2 = new BlueApp();
  await Storage2.loadFromDisk();
  assert.strictEqual(Storage2.wallets.length, 1);
  const w2 = Storage2.wallets[0];

  assert.strictEqual(w2._getExternalAddressByIndex(0), addressSegwit);
  assert.strictEqual(w2.segwitType, 'p2tr');
});

it('AppStorage - getTransactions() work', async () => {
  const Storage = new BlueApp();
  const w = new HDSegwitBech32Wallet();
  w.setLabel('testlabel');
  await w.generate();
  w._txs_by_internal_index = {
    0: [
      {
        blockhash: '000000000000000000054fae1935a8e5c3ac29ce04a45cca25d7329af5e5db2e',
        blocktime: 1678137003,
        confirmations: 61788,
        hash: '73a2ac70858c5b306b101a861d582f40c456a692096a4e4805aa739258c4400d',
        locktime: 0,
        size: 192,
        time: 1678137003,
        txid: '73a2ac70858c5b306b101a861d582f40c456a692096a4e4805aa739258c4400d',
        version: 1,
        vsize: 110,
        weight: 438,
        inputs: [
          {
            scriptSig: {
              asm: '',
              hex: '',
            },
            sequence: 4294967295,
            txid: '06b4c14587182fd0474f265a77b156519b4778769a99c21623863a8194d0fa4f',
            txinwitness: [
              '3045022100f2dfd9679719a5b10695c5142cb2998c0dde9d84fb3a0f6e2f82c972846da2b10220059c34862231eda0b8b4059859ae55e2fca5739c664f3ff45be71fbcf438a68d01',
              '034f150e09d0489a047b1299131180ce174769b28c03ca6a96054555211fdd7fd6',
            ],
            vout: 3,
            addresses: ['bc1qtnsyvl8zkteg7ap57j6w8hc7gk5nxk8vj5vrmz'],
            value: 0.00077308,
          },
        ],
        outputs: [
          {
            n: 0,
            scriptPubKey: {
              address: 'bc1qaxxc4gwx6rd6rymq08qwpxhesd4jqu93lvjsyt',
              asm: '0 e98d8aa1c6d0dba1936079c0e09af9836b2070b1',
              desc: 'addr(bc1qaxxc4gwx6rd6rymq08qwpxhesd4jqu93lvjsyt)#pl83f4nc',
              hex: '0014e98d8aa1c6d0dba1936079c0e09af9836b2070b1',
              type: 'witness_v0_keyhash',
              addresses: ['bc1qaxxc4gwx6rd6rymq08qwpxhesd4jqu93lvjsyt'],
            },
            value: 0.00074822,
          },
        ],
        received: 1678137003000,
        value: -77308,
        sort_ts: 1678137003000,
      },
    ],
  };

  const w2 = new HDSegwitBech32Wallet();
  w2.setLabel('testlabel');
  await w2.generate();
  w2._txs_by_internal_index = {
    0: [
      {
        blockhash: '000000000000000000054fae1935a8e5c3ac29ce04a45cca25d7329af5e5db2e',
        blocktime: 1678137003,
        confirmations: 61788,
        hash: 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
        locktime: 0,
        size: 192,
        time: 1678137003,
        txid: 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
        version: 1,
        vsize: 110,
        weight: 438,
        inputs: [
          {
            scriptSig: {
              asm: '',
              hex: '',
            },
            sequence: 4294967295,
            txid: '06b4c14587182fd0474f265a77b156519b4778769a99c21623863a8194d0fa4f',
            txinwitness: [
              '3045022100f2dfd9679719a5b10695c5142cb2998c0dde9d84fb3a0f6e2f82c972846da2b10220059c34862231eda0b8b4059859ae55e2fca5739c664f3ff45be71fbcf438a68d01',
              '034f150e09d0489a047b1299131180ce174769b28c03ca6a96054555211fdd7fd6',
            ],
            vout: 3,
            addresses: ['bc1qtnsyvl8zkteg7ap57j6w8hc7gk5nxk8vj5vrmz'],
            value: 0.00077308,
          },
        ],
        outputs: [
          {
            n: 0,
            scriptPubKey: {
              address: 'bc1qaxxc4gwx6rd6rymq08qwpxhesd4jqu93lvjsyt',
              asm: '0 e98d8aa1c6d0dba1936079c0e09af9836b2070b1',
              desc: 'addr(bc1qaxxc4gwx6rd6rymq08qwpxhesd4jqu93lvjsyt)#pl83f4nc',
              hex: '0014e98d8aa1c6d0dba1936079c0e09af9836b2070b1',
              type: 'witness_v0_keyhash',
              addresses: ['bc1qaxxc4gwx6rd6rymq08qwpxhesd4jqu93lvjsyt'],
            },
            value: 0.00074822,
          },
        ],
        received: 1678137003000,
        value: -77308,
        sort_ts: 1678137003000,
      },
    ],
  };

  Storage.wallets.push(w);
  Storage.wallets.push(w2);

  // setup complete. now we have a storage with 2 wallets, each wallet has
  // exactly one transaction

  let txs = Storage.getTransactions();
  assert.strictEqual(txs.length, 2); // getter for _all_ txs works

  for (const tx of txs) {
    assert.ok([w.getID(), w2.getID()].includes(tx.walletID));
    assert.strictEqual(tx.walletPreferredBalanceUnit, w.getPreferredBalanceUnit());
    assert.strictEqual(tx.walletPreferredBalanceUnit, 'BTC');
  }

  //

  txs = Storage.getTransactions(0, 666, true);
  assert.strictEqual(txs.length, 1); // getter for a specific wallet works

  for (const tx of txs) {
    assert.ok([w.getID()].includes(tx.walletID));
    assert.strictEqual(tx.walletPreferredBalanceUnit, w.getPreferredBalanceUnit());
    assert.strictEqual(tx.walletPreferredBalanceUnit, 'BTC');
  }

  //

  txs = Storage.getTransactions(1, 666, true);
  assert.strictEqual(txs.length, 1); // getter for a specific wallet works

  for (const tx of txs) {
    assert.ok([w2.getID()].includes(tx.walletID));
    assert.strictEqual(tx.walletPreferredBalanceUnit, w.getPreferredBalanceUnit());
    assert.strictEqual(tx.walletPreferredBalanceUnit, 'BTC');
  }
});

it('Appstorage - encryptStorage & load encrypted storage works', async () => {
  /** @type {BlueApp} */
  const Storage = new BlueApp();
  let w = new SegwitP2SHWallet();
  w.setLabel('testlabel');
  await w.generate();
  Storage.wallets.push(w);
  await Storage.saveToDisk();
  let isEncrypted = await Storage.storageIsEncrypted();
  assert.ok(!isEncrypted);
  await Storage.encryptStorage('password');
  isEncrypted = await Storage.storageIsEncrypted();
  assert.strictEqual(Storage.cachedPassword, 'password');
  assert.ok(isEncrypted);

  // saved, now trying to load, using good password

  let Storage2 = new BlueApp();
  isEncrypted = await Storage2.storageIsEncrypted();
  assert.ok(isEncrypted);
  let loadResult = await Storage2.loadFromDisk('password');
  assert.ok(loadResult);
  assert.strictEqual(Storage2.wallets.length, 1);
  assert.strictEqual(Storage2.wallets[0].getLabel(), 'testlabel');

  // now trying to load, using bad password

  Storage2 = new BlueApp();
  isEncrypted = await Storage2.storageIsEncrypted();
  assert.ok(isEncrypted);
  loadResult = await Storage2.loadFromDisk('passwordBAD');
  assert.ok(!loadResult);
  assert.strictEqual(Storage2.wallets.length, 0);

  // now, trying case with adding data after decrypt.
  // saveToDisk should be handled correctly

  Storage2 = new BlueApp();
  isEncrypted = await Storage2.storageIsEncrypted();
  assert.ok(isEncrypted);
  loadResult = await Storage2.loadFromDisk('password');
  assert.ok(loadResult);
  assert.strictEqual(Storage2.wallets.length, 1);
  assert.strictEqual(Storage2.wallets[0].getLabel(), 'testlabel');
  w = new SegwitP2SHWallet();
  w.setLabel('testlabel2');
  await w.generate();
  Storage2.wallets.push(w);
  assert.strictEqual(Storage2.wallets.length, 2);
  assert.strictEqual(Storage2.wallets[1].getLabel(), 'testlabel2');
  await Storage2.saveToDisk();
  // saved to encrypted storage after load. next load should be successfull
  Storage2 = new BlueApp();
  isEncrypted = await Storage2.storageIsEncrypted();
  assert.ok(isEncrypted);
  loadResult = await Storage2.loadFromDisk('password');
  assert.ok(loadResult);
  assert.strictEqual(Storage2.wallets.length, 2);
  assert.strictEqual(Storage2.wallets[0].getLabel(), 'testlabel');
  assert.strictEqual(Storage2.wallets[1].getLabel(), 'testlabel2');

  // next, adding new `fake` storage which should be unlocked with `fake` password
  const createFakeStorageResult = await Storage2.createFakeStorage('fakePassword');
  assert.ok(createFakeStorageResult);
  assert.strictEqual(Storage2.wallets.length, 0);
  assert.strictEqual(Storage2.cachedPassword, 'fakePassword');
  w = new SegwitP2SHWallet();
  w.setLabel('fakewallet');
  await w.generate();
  Storage2.wallets.push(w);
  await Storage2.saveToDisk();
  // now, will try to load & decrypt with real password and with fake password
  // real:
  let Storage3 = new BlueApp();
  loadResult = await Storage3.loadFromDisk('password');
  assert.ok(loadResult);
  assert.strictEqual(Storage3.wallets.length, 2);
  assert.strictEqual(Storage3.wallets[0].getLabel(), 'testlabel');
  // fake:
  Storage3 = new BlueApp();
  loadResult = await Storage3.loadFromDisk('fakePassword');
  assert.ok(loadResult);
  assert.strictEqual(Storage3.wallets.length, 1);
  assert.strictEqual(Storage3.wallets[0].getLabel(), 'fakewallet');
});

it('Appstorage - encryptStorage & load encrypted, then decryptStorage and load storage works', async () => {
  /** @type {BlueApp} */
  const Storage = new BlueApp();
  let w = new SegwitP2SHWallet();
  w.setLabel('testlabel');
  await w.generate();
  Storage.wallets.push(w);
  await Storage.saveToDisk();
  let isEncrypted = await Storage.storageIsEncrypted();
  assert.ok(!isEncrypted);
  await Storage.encryptStorage('password');
  isEncrypted = await Storage.storageIsEncrypted();
  assert.strictEqual(Storage.cachedPassword, 'password');
  assert.ok(isEncrypted);

  // saved, now trying to load, using good password

  let Storage2 = new BlueApp();
  isEncrypted = await Storage2.storageIsEncrypted();
  assert.ok(isEncrypted);
  let loadResult = await Storage2.loadFromDisk('password');
  assert.ok(loadResult);
  assert.strictEqual(Storage2.wallets.length, 1);
  assert.strictEqual(Storage2.wallets[0].getLabel(), 'testlabel');

  // now trying to load, using bad password

  Storage2 = new BlueApp();
  isEncrypted = await Storage2.storageIsEncrypted();
  assert.ok(isEncrypted);
  loadResult = await Storage2.loadFromDisk('passwordBAD');
  assert.ok(!loadResult);
  assert.strictEqual(Storage2.wallets.length, 0);

  // now, trying case with adding data after decrypt.
  // saveToDisk should be handled correctly

  Storage2 = new BlueApp();
  isEncrypted = await Storage2.storageIsEncrypted();
  assert.ok(isEncrypted);
  loadResult = await Storage2.loadFromDisk('password');
  assert.ok(loadResult);
  assert.strictEqual(Storage2.wallets.length, 1);
  assert.strictEqual(Storage2.wallets[0].getLabel(), 'testlabel');
  w = new SegwitP2SHWallet();
  w.setLabel('testlabel2');
  await w.generate();
  Storage2.wallets.push(w);
  assert.strictEqual(Storage2.wallets.length, 2);
  assert.strictEqual(Storage2.wallets[1].getLabel(), 'testlabel2');
  await Storage2.saveToDisk();
  // saved to encrypted storage after load. next load should be successfull
  Storage2 = new BlueApp();
  isEncrypted = await Storage2.storageIsEncrypted();
  assert.ok(isEncrypted);
  loadResult = await Storage2.loadFromDisk('password');
  assert.ok(loadResult);
  assert.strictEqual(Storage2.wallets.length, 2);
  assert.strictEqual(Storage2.wallets[0].getLabel(), 'testlabel');
  assert.strictEqual(Storage2.wallets[1].getLabel(), 'testlabel2');

  // next, adding new `fake` storage which should be unlocked with `fake` password
  const createFakeStorageResult = await Storage2.createFakeStorage('fakePassword');
  assert.ok(createFakeStorageResult);
  assert.strictEqual(Storage2.wallets.length, 0);
  assert.strictEqual(Storage2.cachedPassword, 'fakePassword');
  w = new SegwitP2SHWallet();
  w.setLabel('fakewallet');
  await w.generate();
  Storage2.wallets.push(w);
  await Storage2.saveToDisk();
  // now, will try to load & decrypt with real password and with fake password
  // real:
  let Storage3 = new BlueApp();
  loadResult = await Storage3.loadFromDisk('password');
  assert.ok(loadResult);
  assert.strictEqual(Storage3.wallets.length, 2);
  assert.strictEqual(Storage3.wallets[0].getLabel(), 'testlabel');
  // fake:
  Storage3 = new BlueApp();
  loadResult = await Storage3.loadFromDisk('fakePassword');
  assert.ok(loadResult);
  assert.strictEqual(Storage3.wallets.length, 1);
  assert.strictEqual(Storage3.wallets[0].getLabel(), 'fakewallet');

  // now will decrypt storage. label of wallet should be testlabel

  const Storage4 = new BlueApp();
  isEncrypted = await Storage4.storageIsEncrypted();
  assert.ok(isEncrypted);
  loadResult = await Storage4.loadFromDisk('password');
  assert.ok(loadResult);
  const decryptStorageResult = await Storage4.decryptStorage('password');
  assert.ok(decryptStorageResult);

  const Storage5 = new BlueApp();
  isEncrypted = await Storage5.storageIsEncrypted();
  assert.strictEqual(isEncrypted, false);
  const storage5loadResult = await Storage5.loadFromDisk();
  assert.ok(storage5loadResult);
  assert.strictEqual(Storage5.wallets.length, 2);
  assert.strictEqual(Storage5.wallets[0].getLabel(), 'testlabel');
  assert.strictEqual(Storage5.wallets[1].getLabel(), 'testlabel2');
});

const transactionsInRealm = async (/** @type {BlueApp} */ Storage, password) => {
  const Realm = require('realm');
  const { path } = Storage.realmForTransactionsPathAndKey(password);
  if (!Realm.exists({ path })) return false;
  const realm = await Realm.open({ path });
  const walletIds = [...realm.objects('WalletTransactions')].map(row => row.walletid);
  realm.close();
  return walletIds;
};

it('Appstorage - transactions of a deleted wallet are removed from Realm', async () => {
  require('realm').__mockRealmHelpers.reset();
  const Storage = new BlueApp();
  const [kept, deleted] = [new HDSegwitBech32Wallet(), new HDSegwitBech32Wallet()];
  for (const w of [kept, deleted]) {
    await w.generate();
    w._txs_by_external_index = { 0: [{ txid: 'aa' }], 1: [{ txid: 'bb' }] };
    Storage.wallets.push(w);
  }
  await Storage.saveToDisk();
  assert.deepStrictEqual(await transactionsInRealm(Storage), [kept.getID(), kept.getID(), deleted.getID(), deleted.getID()]);

  Storage.deleteWallet(deleted);
  jest.spyOn(Storage, 'setItem').mockRejectedValueOnce(new Error('keystore is locked'));
  await assert.rejects(Storage.saveToDisk());
  // the wallet list was not saved, so the wallet is back on the next launch: its transactions must be there too
  assert.strictEqual((await transactionsInRealm(Storage)).length, 4);

  // the list is saved and the next keystore write fails: the save fails, the transactions go away all the same
  jest.spyOn(Storage, 'setItem').mockResolvedValueOnce().mockRejectedValueOnce(new Error('keystore is locked'));
  await assert.rejects(Storage.saveToDisk());
  assert.deepStrictEqual(await transactionsInRealm(Storage), [kept.getID(), kept.getID()]);
  await Storage.saveToDisk();

  // the list changing while the save waits for the keystore changes nothing: what was saved keeps its transactions
  jest.spyOn(Storage, 'setItem').mockImplementationOnce(async () => {
    Storage.wallets = [];
  });
  await Storage.saveToDisk();
  assert.deepStrictEqual(await transactionsInRealm(Storage), [kept.getID(), kept.getID()]);

  // what an earlier version left behind goes away on load
  const realm = await Storage.getRealmForTransactions();
  Storage.offloadWalletToRealm(realm, deleted);
  realm.close();
  assert.strictEqual((await transactionsInRealm(Storage)).length, 4);
  const Locked = new BlueApp(); // gets the list from the backup, which may be an older one: nothing is removed by it
  jest.spyOn(Locked, 'getItem').mockRejectedValue(new Error('keystore is locked'));
  assert.ok(await Locked.loadFromDisk());
  assert.deepStrictEqual(
    Locked.wallets.map(w => w.getID()),
    [kept.getID()],
  );
  assert.strictEqual((await transactionsInRealm(Storage)).length, 4);
  await new BlueApp().loadFromDisk();
  assert.deepStrictEqual(await transactionsInRealm(Storage), [kept.getID(), kept.getID()]);
});

it('Appstorage - a wallet that is still in storage keeps its transactions when a save did not take', async () => {
  require('realm').__mockRealmHelpers.reset();
  await AsyncStorage.clear();
  const Storage = new BlueApp();
  await Storage.saveToDisk();
  await Storage.encryptStorage('main');
  await Storage.createFakeStorage('fake');
  assert.ok(await Storage.loadFromDisk('fake')); // the second bucket: saves go to it by its number from now on
  const [kept, deleted] = [new HDSegwitBech32Wallet(), new HDSegwitBech32Wallet()];
  for (const w of [kept, deleted]) {
    await w.generate();
    w._txs_by_external_index = { 0: [{ txid: 'aa' }] };
    Storage.wallets.push(w);
  }
  await Storage.saveToDisk();
  await Storage.decryptStorage('fake');
  await Storage.encryptStorage('again'); // one bucket now, saves may still go by the old number and change nothing
  await Storage.saveToDisk();

  Storage.deleteWallet(Storage.wallets[1]);
  await Storage.saveToDisk();

  const NextLaunch = new BlueApp();
  assert.ok(await NextLaunch.loadFromDisk('again'));
  const withTransactions = new Set(await transactionsInRealm(NextLaunch, 'again'));
  assert.deepStrictEqual([...withTransactions].sort(), NextLaunch.wallets.map(w => w.getID()).sort());
});

it('Appstorage - Realm with transactions does not outlive its password', async () => {
  require('realm').__mockRealmHelpers.reset();
  const Storage = new BlueApp();
  const w = new HDSegwitBech32Wallet();
  await w.generate();
  w._txs_by_external_index = { 0: [{ txid: 'aa' }] };
  Storage.wallets.push(w);
  await Storage.saveToDisk();
  Storage.deleteRealmForTransactions(); // the one in use stays
  assert.deepStrictEqual(await transactionsInRealm(Storage), [w.getID()]);

  // the one of the default password, which anyone can open, goes away once there is a password
  await Storage.encryptStorage('password');
  jest.spyOn(Storage, 'setItem').mockRejectedValueOnce(new Error('keystore is locked'));
  await assert.rejects(Storage.saveToDisk());
  assert.deepStrictEqual(await transactionsInRealm(Storage), [w.getID()]); // nothing is saved with the password yet

  // saved with the password: whatever fails after that, the file is gone
  jest.spyOn(Storage, 'setItem').mockResolvedValueOnce().mockRejectedValueOnce(new Error('keystore is locked'));
  await assert.rejects(Storage.saveToDisk());
  assert.strictEqual(await transactionsInRealm(Storage), false);
  assert.deepStrictEqual(await transactionsInRealm(Storage, 'password'), [w.getID()]);

  await Storage.decryptStorage('password');
  assert.strictEqual(await transactionsInRealm(Storage, 'password'), false);
  assert.deepStrictEqual(await transactionsInRealm(Storage), [w.getID()]);
});

it('can decrypt storage that is second in a list of buckets; and isPasswordInUse() works', async () => {
  /** @type {BlueApp} */
  const Storage = new BlueApp();
  let w = new SegwitP2SHWallet();
  w.setLabel('testlabel');
  await w.generate();
  Storage.wallets.push(w);
  await Storage.saveToDisk();
  let isEncrypted = await Storage.storageIsEncrypted();
  assert.ok(!isEncrypted);
  await Storage.encryptStorage('password');
  isEncrypted = await Storage.storageIsEncrypted();
  assert.strictEqual(Storage.cachedPassword, 'password');
  assert.ok(isEncrypted);

  // next, adding new `fake` storage which should be unlocked with `fake` password
  const createFakeStorageResult = await Storage.createFakeStorage('fakePassword');
  assert.ok(createFakeStorageResult);
  assert.strictEqual(Storage.wallets.length, 0);
  assert.strictEqual(Storage.cachedPassword, 'fakePassword');
  w = new SegwitP2SHWallet();
  w.setLabel('fakewallet');
  await w.generate();
  Storage.wallets.push(w);
  await Storage.saveToDisk();

  // now will decrypt storage. will try to decrypt FAKE storage (second in the list) while
  // currently decrypted is the MAIN (non-fake) storage. this should throw an exception

  const Storage4 = new BlueApp();
  isEncrypted = await Storage4.storageIsEncrypted();
  assert.ok(isEncrypted);
  let loadResult = await Storage4.loadFromDisk('password');
  assert.ok(loadResult);

  let wasException = false;
  try {
    await Storage4.decryptStorage('fakePassword');
  } catch (_) {
    wasException = true;
  }

  assert.ok(wasException);

  // now we will load fake storage, and we will decrypt it, which efficiently makes it main
  // storage, purging other buckets. this should be possible since if user wants to shoot himsel in the foot
  // he should be able to do it.

  const Storage5 = new BlueApp();
  isEncrypted = await Storage5.storageIsEncrypted();
  assert.ok(isEncrypted);
  loadResult = await Storage5.loadFromDisk('fakePassword');
  assert.ok(loadResult);

  // testing that isPasswordInUse() works:
  assert.ok(await Storage5.isPasswordInUse('fakePassword'));
  assert.ok(await Storage5.isPasswordInUse('password'));
  assert.ok(!(await Storage5.isPasswordInUse('blablablabla')));

  // Password checks must not change the currently active storage bucket.
  const fakeWallet = Storage5.wallets[0];
  fakeWallet.setLabel('updated-fakewallet');

  await Storage5.saveToDisk();

  // The real bucket must remain intact.
  const RealStorage = new BlueApp();
  loadResult = await RealStorage.loadFromDisk('password');

  assert.ok(loadResult);
  assert.strictEqual(RealStorage.wallets.length, 1);
  assert.strictEqual(RealStorage.wallets[0].getLabel(), 'testlabel');

  // The fake bucket must contain the updated data.
  const FakeStorage = new BlueApp();
  loadResult = await FakeStorage.loadFromDisk('fakePassword');

  assert.ok(loadResult);
  assert.strictEqual(FakeStorage.wallets.length, 1);
  assert.strictEqual(FakeStorage.wallets[0].getLabel(), 'updated-fakewallet');

  // now we will decrypt storage. label of wallet should be testlabel

  const Storage6 = new BlueApp();
  isEncrypted = await Storage6.storageIsEncrypted();
  assert.ok(isEncrypted);
  loadResult = await Storage6.loadFromDisk('fakePassword');
  assert.ok(loadResult);
  const decryptStorageResult = await Storage6.decryptStorage('fakePassword');
  assert.ok(decryptStorageResult);

  const Storage7 = new BlueApp();
  isEncrypted = await Storage7.storageIsEncrypted();
  assert.strictEqual(isEncrypted, false);
  const storage5loadResult = await Storage7.loadFromDisk();
  assert.ok(storage5loadResult);
  assert.strictEqual(Storage7.wallets[0].getLabel(), 'updated-fakewallet');
});

it('aborts save when the active encrypted bucket cannot be verified', async () => {
  /** @type {BlueApp} */
  const Storage = new BlueApp();

  // Create the real storage.
  const realWallet = new SegwitP2SHWallet();
  realWallet.setLabel('testlabel');
  await realWallet.generate();

  Storage.wallets.push(realWallet);
  await Storage.saveToDisk();
  await Storage.encryptStorage('password');

  // Create the fake storage.
  const createFakeStorageResult = await Storage.createFakeStorage('fakePassword');
  assert.ok(createFakeStorageResult);

  const fakeWallet = new SegwitP2SHWallet();
  fakeWallet.setLabel('fakewallet');
  await fakeWallet.generate();

  Storage.wallets.push(fakeWallet);
  await Storage.saveToDisk();

  // Load the fake storage. It is the second bucket.
  const FakeStorage = new BlueApp();
  const loadResult = await FakeStorage.loadFromDisk('fakePassword');
  assert.ok(loadResult);

  // Corrupt the active bucket's ciphertext.
  const raw = await FakeStorage.getItem('data');
  assert.ok(raw);

  const buckets = JSON.parse(raw);
  assert.strictEqual(buckets.length, 2);

  buckets[1] = 'corrupted-ciphertext';

  await FakeStorage.setItem('data', JSON.stringify(buckets));

  // Keep a snapshot of every bucket before attempting the save.
  const bucketsBeforeSave = JSON.parse(await FakeStorage.getItem('data'));

  // Saving must fail because the active bucket cannot be decrypted.
  await assert.rejects(FakeStorage.saveToDisk());

  // Neither bucket should have been overwritten.
  const bucketsAfterSave = JSON.parse(await FakeStorage.getItem('data'));

  assert.deepStrictEqual(bucketsAfterSave, bucketsBeforeSave);

  // The original real bucket must still be accessible.
  const RealStorage = new BlueApp();
  const realLoadResult = await RealStorage.loadFromDisk('password');

  assert.ok(realLoadResult);
  assert.strictEqual(RealStorage.wallets.length, 1);
  assert.strictEqual(RealStorage.wallets[0].getLabel(), 'testlabel');
});

const createEncryptedStorage = async () => {
  /** @type {BlueApp} */
  const Storage = new BlueApp();
  const w = new SegwitP2SHWallet();
  w.setLabel('testlabel');
  await w.generate();
  Storage.wallets.push(w);
  await Storage.saveToDisk();
  await Storage.encryptStorage('password');
  return Storage;
};

it('save in flight does not wipe the real storage when a fake storage is created', async () => {
  const Storage = await createEncryptedStorage();

  const save = Storage.saveToDisk(); // not awaited: it is waiting for realm to open
  assert.ok(await Storage.createFakeStorage('fakePassword'));
  await save;

  const RealStorage = new BlueApp();
  assert.ok(await RealStorage.loadFromDisk('password'));
  assert.strictEqual(RealStorage.wallets.length, 1);
  assert.strictEqual(RealStorage.wallets[0].getLabel(), 'testlabel');

  const FakeStorage = new BlueApp();
  assert.ok(await FakeStorage.loadFromDisk('fakePassword'));
  assert.strictEqual(FakeStorage.wallets.length, 0);
});

it('save in flight leaves the encryption flag in line with the data when the storage is decrypted', async () => {
  const Storage = await createEncryptedStorage();
  const { setItem } = Storage;

  let decrypt;
  Storage.setItem = (key, value) => {
    decrypt ??= Storage.decryptStorage('password'); // drops the password at once, while the save in flight is writing
    return setItem(key, value);
  };
  const backup = {}; // what goes to realm, which is read when the secure storage fails
  Storage.saveToRealmKeyValue = (realm, key, value) => {
    backup[key] = value;
  };
  await Storage.saveToDisk();

  // if the app is killed here, the next launch must read the data the way the flag says
  assert.strictEqual(Array.isArray(JSON.parse(await Storage.getItem('data'))), await Storage.storageIsEncrypted());
  assert.strictEqual(Array.isArray(JSON.parse(backup.data)), Boolean(backup[BlueApp.FLAG_ENCRYPTED]));

  assert.ok(await decrypt);
  assert.strictEqual(Storage.wallets.length, 1);
});

it('Appstorage - address_metadata labels: set, persist', async () => {
  const addr = 'bc1qaxxc4gwx6rd6rymq08qwpxhesd4jqu93lvjsyt';

  /** @type {BlueApp} */
  const Storage = new BlueApp();
  const w = new SegwitP2SHWallet();
  await w.generate();
  Storage.wallets.push(w);

  Storage.address_metadata[addr] = { label: 'rent' };
  await Storage.saveToDisk();

  const Storage2 = new BlueApp();
  await Storage2.loadFromDisk();
  assert.strictEqual(Storage2.address_metadata[addr].label, 'rent');
});

it('Appstorage - hashIt() works', async () => {
  const storage = new BlueApp();
  assert.strictEqual(storage.hashIt('hello'), '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
});

it('refuses to overwrite encrypted storage when there is no cached password', async () => {
  const Storage = new BlueApp();
  const realWallet = new SegwitP2SHWallet();
  realWallet.setLabel('real');
  await realWallet.generate();
  Storage.wallets.push(realWallet);
  await Storage.saveToDisk();
  await Storage.encryptStorage('password');

  const bucketsBefore = await Storage.getItem('data');

  // Simulate the empty-password unlock: encrypted storage was never decrypted.
  const unlocked = new BlueApp();
  assert.strictEqual(unlocked.cachedPassword, false);
  const trap = new SegwitP2SHWallet();
  trap.setLabel('trap');
  await trap.generate();
  unlocked.wallets.push(trap);

  await assert.rejects(unlocked.saveToDisk());

  assert.strictEqual(await unlocked.getItem('data'), bucketsBefore);
  assert.strictEqual(await unlocked.storageIsEncrypted(), true);

  const reloaded = new BlueApp();
  assert.strictEqual(await reloaded.loadFromDisk('password'), true);
  assert.strictEqual(reloaded.wallets.length, 1);
  assert.strictEqual(reloaded.wallets[0].getLabel(), 'real');
});

it('still decrypts storage when Password Protected is turned off', async () => {
  const Storage = new BlueApp();
  const realWallet = new SegwitP2SHWallet();
  realWallet.setLabel('real');
  await realWallet.generate();
  Storage.wallets.push(realWallet);
  await Storage.saveToDisk();
  await Storage.encryptStorage('password');

  const loaded = new BlueApp();
  assert.strictEqual(await loaded.loadFromDisk('password'), true);
  assert.strictEqual(await loaded.decryptStorage('password'), true);

  const after = new BlueApp();
  assert.strictEqual(await after.storageIsEncrypted(), false);
  assert.strictEqual(await after.loadFromDisk(), true);
  assert.strictEqual(after.wallets.length, 1);
  assert.strictEqual(after.wallets[0].getLabel(), 'real');
});
