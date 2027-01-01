import AsyncStorage from '@react-native-async-storage/async-storage';
import { sha256 } from '@noble/hashes/sha256';
import DefaultPreference from 'react-native-default-preference';
import RNFS from 'react-native-fs';
import Keychain from 'react-native-keychain';
import RNSecureKeyStore, { ACCESSIBLE } from 'react-native-secure-key-store';
import Realm from 'realm';

import * as encryption from '../blue_modules/encryption';
import presentAlert from '../components/Alert';
import loc from '../loc';
import { randomBytes } from './rng';
import { HDAezeedWallet } from './wallets/hd-aezeed-wallet';
import { HDLegacyBreadwalletWallet } from './wallets/hd-legacy-breadwallet-wallet';
import { HDLegacyElectrumSeedP2PKHWallet } from './wallets/hd-legacy-electrum-seed-p2pkh-wallet';
import { HDLegacyP2PKHWallet } from './wallets/hd-legacy-p2pkh-wallet';
import { HDSegwitBech32Wallet } from './wallets/hd-segwit-bech32-wallet';
import { HDSegwitElectrumSeedP2WPKHWallet } from './wallets/hd-segwit-electrum-seed-p2wpkh-wallet';
import { HDSegwitP2SHWallet } from './wallets/hd-segwit-p2sh-wallet';
import { LegacyWallet } from './wallets/legacy-wallet';
import { LightningCustodianWallet } from './wallets/lightning-custodian-wallet';
import { MultisigHDWallet } from './wallets/multisig-hd-wallet';
import { SegwitBech32Wallet } from './wallets/segwit-bech32-wallet';
import { SegwitP2SHWallet } from './wallets/segwit-p2sh-wallet';
import { SLIP39LegacyP2PKHWallet, SLIP39SegwitBech32Wallet, SLIP39SegwitP2SHWallet } from './wallets/slip39-wallets';
import { ExtendedTransaction, Transaction, TWallet } from './wallets/types';
import { WatchOnlyWallet } from './wallets/watch-only-wallet';
import { getLNDHub } from '../helpers/lndHub';
import { LightningArkWallet } from './wallets/lightning-ark-wallet.ts';
import { hexToUint8Array, uint8ArrayToHex } from '../blue_modules/uint8array-extras';
import { HDTaprootWallet } from './wallets/hd-taproot-wallet';
import { TaprootWallet } from './wallets/taproot-wallet';
import { errorMessage } from '../helpers/errorMessage';

let usedBucketNum: false | number = false;
let savingInProgress = 0; // its both a flag and a counter of attempts to write to disk

function isRealmDecryptionError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return message.includes('Realm file decryption failed') || message.includes('failed the HMAC check');
}

export type TTXMetadata = {
  [txid: string]: {
    memo?: string;
  };
};

export type TCounterpartyMetadata = {
  /**
   * our contact identifier, such as bip47 payment code
   */
  [counterparty: string]: {
    /**
     * custom human-readable name we assign ourselves
     */
    label: string;
    /**
     * some counterparties cannot be deleted because they sent a notif tx onchain, so we just mark them as hidden when user deletes
     */
    hidden?: boolean;
  };
};

export type TAddressMetadata = {
  [address: string]: {
    label: string;
  };
};

type TRealmTransaction = {
  walletid: string;
  tx: string;
} & ({ internal: boolean; index: number } | { internal: null; index: null });

type TRealmKeyValue = {
  key: string;
  value: string;
};

type TBucketStorage = {
  wallets: string[]; // array of serialized wallets, not actual wallet objects
  tx_metadata: TTXMetadata;
  counterparty_metadata: TCounterpartyMetadata;
  address_metadata?: TAddressMetadata; // absent in older buckets
};

const isReactNative = typeof navigator !== 'undefined' && navigator?.product === 'ReactNative';

export class BlueApp {
  static FLAG_ENCRYPTED = 'data_encrypted';
  static LNDHUB = 'lndhub';
  static DO_NOT_TRACK = 'donottrack';
  static HANDOFF_STORAGE_KEY = 'HandOff';

  private static _instance: BlueApp | null = null;

  static keys2migrate = [BlueApp.HANDOFF_STORAGE_KEY, BlueApp.DO_NOT_TRACK];

  public cachedPassword?: false | string;
  public tx_metadata: TTXMetadata;
  public counterparty_metadata: TCounterpartyMetadata;
  public address_metadata: TAddressMetadata;
  public wallets: TWallet[];

  constructor() {
    this.wallets = [];
    this.tx_metadata = {};
    this.counterparty_metadata = {};
    this.address_metadata = {};
    this.cachedPassword = false;
  }

  static getInstance(): BlueApp {
    if (!BlueApp._instance) {
      BlueApp._instance = new BlueApp();
    }

    return BlueApp._instance;
  }

  async migrateKeys() {
    // do not migrate keys if we are not in RN env
    if (!isReactNative) {
      return;
    }

    for (const key of BlueApp.keys2migrate) {
      try {
        const value = await RNSecureKeyStore.get(key);
        if (value) {
          await AsyncStorage.setItem(key, value);
          await RNSecureKeyStore.remove(key);
        }
      } catch (_) {}
    }
  }

  /**
   * Wrapper for storage call. Secure store works only in RN environment. AsyncStorage is
   * used for cli/tests
   */
  setItem = (key: string, value: string): Promise<void> => {
    if (isReactNative) {
      return RNSecureKeyStore.set(key, value, { accessible: ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
    } else {
      return AsyncStorage.setItem(key, value);
    }
  };

  /**
   * Wrapper for storage call. Secure store works only in RN environment. AsyncStorage is
   * used for cli/tests
   */
  getItem = (key: string): Promise<string | null> => {
    if (isReactNative) {
      return RNSecureKeyStore.get(key);
    } else {
      return AsyncStorage.getItem(key);
    }
  };

  getItemWithFallbackToRealm = async (key: string): Promise<string | null> => {
    let value;
    try {
      return await this.getItem(key);
    } catch (error) {
      console.warn('error reading', key, errorMessage(error));
      console.warn('fallback to realm');
      const realmKeyValue = await this.openRealmKeyValue();
      const obj = realmKeyValue.objectForPrimaryKey<{ key: string; value: string }>('KeyValue', key);
      value = obj?.value;
      realmKeyValue.close();
      if (value) {
        console.warn('successfully recovered', value.length, 'bytes from realm for key', key);
        return value;
      }
      return null;
    }
  };

  storageIsEncrypted = async (): Promise<boolean> => {
    let data;
    try {
      data = await this.getItemWithFallbackToRealm(BlueApp.FLAG_ENCRYPTED);
    } catch (error) {
      console.warn('error reading `' + BlueApp.FLAG_ENCRYPTED + '` key:', errorMessage(error));
      return false;
    }

    return Boolean(data);
  };

  isPasswordInUse = async (password: string) => {
    try {
      const data = await this.getItem('data');
      return Boolean(data && this.decryptData(data, password));
    } catch (_e) {
      return false;
    }
  };

  /**
   * Iterates through all values of `data` trying to
   * decrypt each one, and returns first one successfully decrypted
   */
  decryptData(data: string, password: string): false | { decrypted: string; bucketIndex: number } {
    data = JSON.parse(data);
    let decrypted;
    let num = 0;
    for (const value of data) {
      decrypted = encryption.decrypt(value, password);

      if (decrypted) {
        return { decrypted, bucketIndex: num };
      }
      num++;
    }

    return false;
  }

  decryptStorage = async (password: string): Promise<boolean> => {
    if (password === this.cachedPassword) {
      this.cachedPassword = undefined;
      await this.saveToDisk();
      this.deleteRealmForTransactions(password); // its transactions are in the Realm of the default password now
      this.wallets = [];
      this.tx_metadata = {};
      this.counterparty_metadata = {};
      this.address_metadata = {};
      usedBucketNum = false;
      return this.loadFromDisk();
    } else {
      throw new Error('Incorrect password. Please, try again.');
    }
  };

  encryptStorage = async (password: string): Promise<void> => {
    // assuming the storage is not yet encrypted
    await this.saveToDisk();
    const data = await this.getItem('data');
    // TODO: refactor ^^^ (should not save & load to fetch data)
    if (data === null) throw new Error(loc.settings.encrypt_storage_empty);

    const encrypted = encryption.encrypt(data, password);
    this.cachedPassword = password;
    await this.setItem('data', JSON.stringify([encrypted])); // array as we might have many buckets with storages
    await this.setItem(BlueApp.FLAG_ENCRYPTED, '1');
    usedBucketNum = 0;
  };

  /**
   * Cleans up all current application data (wallets, tx metadata etc)
   * Encrypts the bucket and saves it storage
   */
  createFakeStorage = async (fakePassword: string): Promise<boolean> => {
    usedBucketNum = false; // resetting currently used bucket so we wont overwrite it
    this.wallets = [];
    this.tx_metadata = {};
    this.counterparty_metadata = {};
    this.address_metadata = {};

    const data: TBucketStorage = {
      wallets: [],
      tx_metadata: {},
      counterparty_metadata: {},
      address_metadata: {},
    };

    const raw = await this.getItem('data');
    if (raw === null) throw new Error(loc.settings.encrypt_storage_empty);
    const buckets: string[] = JSON.parse(raw);
    buckets.push(encryption.encrypt(JSON.stringify(data), fakePassword));
    this.cachedPassword = fakePassword;
    const bucketsString = JSON.stringify(buckets);
    await this.setItem('data', bucketsString);
    return (await this.getItem('data')) === bucketsString;
  };

  hashIt = (s: string): string => {
    return uint8ArrayToHex(sha256(s));
  };

  /**
   * File and encryption key of the Realm database with transactions, for user's password OR default password.
   */
  realmForTransactionsPathAndKey(cachedPassword?: false | string) {
    const cacheFolderPath = RNFS.CachesDirectoryPath; // Path to cache folder
    const password = this.hashIt(cachedPassword || 'fyegjitkyf[eqjnc.lf');
    const buf = hexToUint8Array(this.hashIt(password) + this.hashIt(password));
    const encryptionKey = Int8Array.from(buf);
    const fileName = this.hashIt(this.hashIt(password)) + '-wallettransactions.realm';
    const path = `${cacheFolderPath}/${fileName}`; // Use cache folder path
    return { path, encryptionKey };
  }

  /**
   * Each password has a Realm database with transactions of its own, and the one of a password that is not in use
   * anymore stays on disk. The one of the default password (pass nothing) can be opened by anyone.
   */
  deleteRealmForTransactions(cachedPassword?: string): void {
    const { path } = this.realmForTransactionsPathAndKey(cachedPassword);
    if (path === this.realmForTransactionsPathAndKey(this.cachedPassword).path) return; // the one in use
    try {
      if (Realm.exists({ path })) Realm.deleteFile({ path });
    } catch (error) {
      console.warn('failed to delete realm with transactions:', errorMessage(error));
    }
  }

  /**
   * Returns instace of the Realm database, which is encrypted either by cached user's password OR default password.
   * Database file is deterministically derived from encryption key.
   */
  async getRealmForTransactions() {
    const { path, encryptionKey } = this.realmForTransactionsPathAndKey(this.cachedPassword);

    const schema: Realm.ObjectSchema[] = [
      {
        name: 'WalletTransactions',
        properties: {
          walletid: { type: 'string', indexed: true },
          internal: 'bool?', // true - internal, false - external
          index: 'int?',
          tx: 'string', // stringified json
        },
      },
    ];
    return Realm.open({
      schema,
      path,
      encryptionKey,
      excludeFromIcloudBackup: true,
    });
  }

  /**
   * Returns instace of the Realm database, which is encrypted by random bytes stored in keychain.
   * Database file is static.
   *
   * @returns {Promise<Realm>}
   */
  async openRealmKeyValue(): Promise<Realm> {
    const service = 'realm_encryption_key';
    let password;
    const credentials = await Keychain.getGenericPassword({ service });
    if (credentials) {
      password = credentials.password;
    } else {
      const buf = await randomBytes(64);
      password = uint8ArrayToHex(buf);
      await Keychain.setGenericPassword(service, password, { service });
    }

    const buf = hexToUint8Array(password);
    const encryptionKey = Int8Array.from(buf);
    const path = this.keyValueRealmPath();

    const schema: Realm.ObjectSchema[] = [
      {
        name: 'KeyValue',
        primaryKey: 'key',
        properties: {
          key: { type: 'string', indexed: true },
          value: 'string', // stringified json, or whatever
        },
      },
    ];
    return Realm.open({
      schema,
      path,
      encryptionKey,
      excludeFromIcloudBackup: true,
    });
  }

  saveToRealmKeyValue(realmkeyValue: Realm, key: string, value: string) {
    realmkeyValue.write(() => {
      realmkeyValue.create(
        'KeyValue',
        {
          key,
          value,
        } satisfies TRealmKeyValue,
        Realm.UpdateMode.Modified,
      );
    });
  }

  /**
   * Loads from storage all wallets and
   * maps them to `this.wallets`
   *
   * @param password If present means storage must be decrypted before usage
   * @returns {Promise.<boolean>}
   */
  async loadFromDisk(password?: string): Promise<boolean> {
    // Wrap inside a try so if anything goes wrong it wont block loadFromDisk from continuing
    try {
      await this.moveRealmFilesToCacheDirectory();
    } catch (error) {
      console.warn('moveRealmFilesToCacheDirectory error:', errorMessage(error));
    }
    let dataIsFromKeystore = true;
    let dataRaw: string | false | null = await this.getItem('data').catch(() => {
      dataIsFromKeystore = false;
      return this.getItemWithFallbackToRealm('data');
    });
    if (password && dataRaw !== null) {
      const result = this.decryptData(dataRaw, password);
      if (result) {
        dataRaw = result.decrypted;
        usedBucketNum = result.bucketIndex;
        // password is good, cache it
        this.cachedPassword = password;
      } else {
        dataRaw = false;
      }
    }
    if (dataRaw !== null && dataRaw !== false) {
      let realm;
      try {
        realm = await this.getRealmForTransactions();
      } catch (error) {
        presentAlert({ message: errorMessage(error) });
      }
      const data: TBucketStorage = JSON.parse(dataRaw);
      if (!data.wallets) return false;
      const wallets = data.wallets;
      // Bucket-wide, not per-wallet, so hoisted out of the loop: an empty wallets array must still
      // load it. `?? {}` because older buckets predate some of these fields.
      this.tx_metadata = data.tx_metadata ?? {};
      this.counterparty_metadata = data.counterparty_metadata ?? {};
      this.address_metadata = data.address_metadata ?? {};
      for (const key of wallets) {
        // deciding which type is wallet and instantiating correct object
        const tempObj = JSON.parse(key);
        let unserializedWallet: TWallet;
        switch (tempObj.type) {
          case SegwitBech32Wallet.type:
            unserializedWallet = SegwitBech32Wallet.fromJson(key);
            break;
          case SegwitP2SHWallet.type:
            unserializedWallet = SegwitP2SHWallet.fromJson(key);
            break;
          case WatchOnlyWallet.type:
            unserializedWallet = WatchOnlyWallet.fromJson(key);
            unserializedWallet.init();
            if (unserializedWallet.isHd() && !unserializedWallet.isXpubValid()) {
              continue;
            }
            break;
          case HDLegacyP2PKHWallet.type:
            unserializedWallet = HDLegacyP2PKHWallet.fromJson(key);
            break;
          case HDSegwitP2SHWallet.type:
            unserializedWallet = HDSegwitP2SHWallet.fromJson(key);
            break;
          case HDSegwitBech32Wallet.type:
            unserializedWallet = HDSegwitBech32Wallet.fromJson(key);
            break;
          case HDTaprootWallet.type:
            unserializedWallet = HDTaprootWallet.fromJson(key);
            break;
          case TaprootWallet.type:
            unserializedWallet = TaprootWallet.fromJson(key);
            break;
          case HDLegacyBreadwalletWallet.type:
            unserializedWallet = HDLegacyBreadwalletWallet.fromJson(key);
            break;
          case HDLegacyElectrumSeedP2PKHWallet.type:
            unserializedWallet = HDLegacyElectrumSeedP2PKHWallet.fromJson(key);
            break;
          case HDSegwitElectrumSeedP2WPKHWallet.type:
            unserializedWallet = HDSegwitElectrumSeedP2WPKHWallet.fromJson(key);
            break;
          case MultisigHDWallet.type:
            unserializedWallet = MultisigHDWallet.fromJson(key);
            break;
          case HDAezeedWallet.type:
            unserializedWallet = HDAezeedWallet.fromJson(key);
            // migrate password to this.passphrase field
            // remove this code somewhere in year 2022
            if (unserializedWallet.secret.includes(':')) {
              const [mnemonic, passphrase] = unserializedWallet.secret.split(':');
              unserializedWallet.secret = mnemonic;
              unserializedWallet.passphrase = passphrase;
            }

            break;
          case SLIP39SegwitP2SHWallet.type:
            unserializedWallet = SLIP39SegwitP2SHWallet.fromJson(key);
            break;
          case SLIP39LegacyP2PKHWallet.type:
            unserializedWallet = SLIP39LegacyP2PKHWallet.fromJson(key);
            break;
          case SLIP39SegwitBech32Wallet.type:
            unserializedWallet = SLIP39SegwitBech32Wallet.fromJson(key);
            break;
          case LightningArkWallet.type:
            unserializedWallet = LightningArkWallet.fromJson(key);
            break;
          case LightningCustodianWallet.type: {
            unserializedWallet = LightningCustodianWallet.fromJson(key);
            let lndhub: string | undefined;
            try {
              lndhub = await getLNDHub();
            } catch (error) {
              console.warn(error);
            }

            if (unserializedWallet.baseURI) {
              unserializedWallet.setBaseURI(unserializedWallet.baseURI); // not really necessary, just for the sake of readability
              console.log('using saved uri for for ln wallet:', unserializedWallet.baseURI);
            } else if (lndhub) {
              console.log('using wallet-wide settings ', lndhub, 'for ln wallet');
              unserializedWallet.setBaseURI(lndhub);
            } else {
              console.log('wallet does not have a baseURI. Continuing init...');
            }
            unserializedWallet.init();
            break;
          }
          case 'lightningLdk':
            // since ldk wallets are deprecated and removed, we need to handle a case when such wallet still exists in storage
            unserializedWallet = new HDSegwitBech32Wallet();
            unserializedWallet.setSecret(tempObj.secret.replace('ldk://', ''));
            break;
          case LegacyWallet.type:
          default:
            unserializedWallet = LegacyWallet.fromJson(key);
            break;
        }

        try {
          if (realm) this.inflateWalletFromRealm(realm, unserializedWallet);
        } catch (error) {
          presentAlert({ message: errorMessage(error) });
        }

        // done
        const ID = unserializedWallet.getID();
        if (!this.wallets.some(wallet => wallet.getID() === ID)) {
          this.wallets.push(unserializedWallet);
        }
      }
      // left by a save that did not get to it, or by a version that never did it. The list of the fallback may be an older one
      if (realm && dataIsFromKeystore)
        this.deleteMissingWalletsFromRealm(
          realm,
          this.wallets.map(wallet => wallet.getID()),
        );
      if (realm) realm.close();
      return true;
    } else {
      return false; // failed loading data or loading/decryptin data
    }
  }

  /**
   * Lookup wallet in list by it's secret and
   * remove it from `this.wallets`
   *
   * @param wallet {AbstractWallet}
   */
  deleteWallet = (wallet: TWallet): void => {
    const ID = wallet.getID();
    const tempWallets = [];

    for (const value of this.wallets) {
      if (value.getID() === ID) {
        // the one we should delete
        // nop
      } else {
        // the one we must keep
        tempWallets.push(value);
      }
    }
    this.wallets = tempWallets;
  };

  inflateWalletFromRealm(realm: Realm, walletToInflate: TWallet) {
    const transactions = realm.objects<TRealmTransaction>('WalletTransactions');
    const transactionsForWallet = transactions.filtered(`walletid = "${walletToInflate.getID()}"`);
    for (const tx of transactionsForWallet) {
      if (tx.internal === false) {
        if ('_hdWalletInstance' in walletToInflate && walletToInflate._hdWalletInstance) {
          const hd = walletToInflate._hdWalletInstance;
          hd._txs_by_external_index[tx.index] = hd._txs_by_external_index[tx.index] || [];
          const transaction = JSON.parse(tx.tx);
          hd._txs_by_external_index[tx.index].push(transaction);
        } else {
          walletToInflate._txs_by_external_index[tx.index] = walletToInflate._txs_by_external_index[tx.index] || [];
          const transaction = JSON.parse(tx.tx);
          (walletToInflate._txs_by_external_index[tx.index] as Transaction[]).push(transaction);
        }
      } else if (tx.internal === true) {
        if ('_hdWalletInstance' in walletToInflate && walletToInflate._hdWalletInstance) {
          const hd = walletToInflate._hdWalletInstance;
          hd._txs_by_internal_index[tx.index] = hd._txs_by_internal_index[tx.index] || [];
          const transaction = JSON.parse(tx.tx);
          hd._txs_by_internal_index[tx.index].push(transaction);
        } else {
          walletToInflate._txs_by_internal_index[tx.index] = walletToInflate._txs_by_internal_index[tx.index] || [];
          const transaction = JSON.parse(tx.tx);
          (walletToInflate._txs_by_internal_index[tx.index] as Transaction[]).push(transaction);
        }
      } else {
        // Legacy single-address wallets - store under index 0
        walletToInflate._txs_by_external_index = walletToInflate._txs_by_external_index || {};
        walletToInflate._txs_by_external_index[0] = walletToInflate._txs_by_external_index[0] || [];
        const transaction = JSON.parse(tx.tx);
        walletToInflate._txs_by_external_index[0].push(transaction);
      }
    }
  }

  offloadWalletToRealm(realm: Realm, wallet: TWallet): void {
    const id = wallet.getID();
    const walletToSave = ('_hdWalletInstance' in wallet && wallet._hdWalletInstance) || wallet;

    if (walletToSave._txs_by_external_index) {
      realm.write(() => {
        // cleanup all existing transactions for the wallet first
        const walletTransactionsToDelete = realm.objects('WalletTransactions').filtered(`walletid = '${id}'`);
        realm.delete(walletTransactionsToDelete);

        // insert new ones:
        for (const [indexStr, txs] of Object.entries(walletToSave._txs_by_external_index)) {
          for (const tx of txs) {
            realm.create(
              'WalletTransactions',
              {
                walletid: id,
                internal: false,
                index: parseInt(indexStr, 10),
                tx: JSON.stringify(tx),
              } satisfies TRealmTransaction,
              Realm.UpdateMode.Modified,
            );
          }
        }

        for (const [indexStr, txs] of Object.entries(walletToSave._txs_by_internal_index)) {
          for (const tx of txs) {
            realm.create(
              'WalletTransactions',
              {
                walletid: id,
                internal: true,
                index: parseInt(indexStr, 10),
                tx: JSON.stringify(tx),
              } satisfies TRealmTransaction,
              Realm.UpdateMode.Modified,
            );
          }
        }
      });
    }
  }

  /**
   * Deleting a wallet only takes it out of the list, this is what removes its transactions from Realm.
   */
  deleteMissingWalletsFromRealm(realm: Realm, ids: string[]): void {
    try {
      realm.write(() => {
        realm.delete(realm.objects('WalletTransactions').filtered('NOT walletid IN $0', ids));
      });
    } catch (error) {
      console.warn('failed to delete transactions of missing wallets:', errorMessage(error));
    }
  }

  /**
   * Serializes and saves to storage object data.
   * If cached password is saved - finds the correct bucket
   * to save to, encrypts and then saves.
   *
   * @returns {Promise} Result of storage save
   */
  async saveToDisk(): Promise<void> {
    if (savingInProgress) {
      console.warn('saveToDisk is in progress');
      if (++savingInProgress > 10) presentAlert({ message: 'Critical error. Last actions were not saved' }); // should never happen
      await new Promise(resolve => setTimeout(resolve, 1000 * savingInProgress)); // sleep
      return this.saveToDisk();
    }
    savingInProgress = 1;
    let primaryStorageCommitted = false;
    let realm: Realm | undefined;

    try {
      const walletsToSave: string[] = []; // serialized wallets
      const walletsToSaveIds: string[] = []; // this.wallets may change while we wait for the keystore
      try {
        realm = await this.getRealmForTransactions();
      } catch (error) {
        presentAlert({ message: errorMessage(error) });
      }
      for (const key of this.wallets) {
        if (typeof key === 'boolean') continue;
        key.prepareForSerialization();
        const keyCloned = Object.assign({}, key); // stripped-down version of a wallet to save to secure keystore
        if ('_hdWalletInstance' in key) {
          const k = keyCloned as WatchOnlyWallet;
          k._hdWalletInstance = Object.assign({}, key._hdWalletInstance);
          k._hdWalletInstance._txs_by_external_index = {};
          k._hdWalletInstance._txs_by_internal_index = {};
        }
        if (realm) this.offloadWalletToRealm(realm, key);
        // stripping down:
        if (key._txs_by_external_index) {
          keyCloned._txs_by_external_index = {};
          keyCloned._txs_by_internal_index = {};
        }

        if ('_bip47_instance' in keyCloned) {
          delete keyCloned._bip47_instance; // since it wont be restored into a proper class instance
        }

        walletsToSave.push(JSON.stringify({ ...keyCloned, type: keyCloned.type }));
        walletsToSaveIds.push(key.getID());
      }

      let data: TBucketStorage | string[] /* either a bucket, or an array of encrypted buckets */ = {
        wallets: walletsToSave,
        tx_metadata: this.tx_metadata,
        counterparty_metadata: this.counterparty_metadata,
        address_metadata: this.address_metadata,
      };

      // password and buckets are read only here, right before the write: both could have changed while this save was waiting
      const raw = this.cachedPassword ? await this.getItemWithFallbackToRealm('data') : null;
      const password = this.cachedPassword;
      // cachedPassword is false when encrypted storage was never unlocked, and undefined while decryptStorage is turning encryption off.
      if (!password && this.cachedPassword !== undefined && (await this.storageIsEncrypted())) {
        const stored = await this.getItemWithFallbackToRealm('data');
        let storedIsEncryptedBuckets = false;
        try {
          storedIsEncryptedBuckets = Array.isArray(JSON.parse(stored ?? 'null'));
        } catch (_) {}
        if (storedIsEncryptedBuckets) throw new Error(loc.settings.encrypt_storage_bucket_invalid);
      }
      if (password) {
        if (raw === null) throw new Error(loc.settings.encrypt_storage_empty);
        const buckets: string[] = JSON.parse(raw);
        // `usedBucketNum` is a hint only: a bucket is replaced only if it opens with the current password
        let num = typeof usedBucketNum === 'number' && encryption.decrypt(buckets[usedBucketNum] ?? '', password) ? usedBucketNum : -1;
        if (num === -1) num = buckets.findIndex(bucket => encryption.decrypt(bucket, password));
        if (num === -1) throw new Error(loc.settings.encrypt_storage_bucket_invalid);
        usedBucketNum = num;
        buckets[num] = encryption.encrypt(JSON.stringify(data), password);
        data = buckets;
      }

      await this.setItem('data', JSON.stringify(data));
      // only now, with the list in the keystore: a wallet that is still in storage must keep its transactions
      if (realm) this.deleteMissingWalletsFromRealm(realm, walletsToSaveIds);
      if (realm && password) this.deleteRealmForTransactions(); // nothing uses the one of the default password anymore
      await this.setItem(BlueApp.FLAG_ENCRYPTED, password ? '1' : '');
      primaryStorageCommitted = true;

      // Realm copy is a backup of what was just committed to secure storage.
      await this.backupToRealmKeyValue(JSON.stringify(data), password ? '1' : '');
    } catch (error) {
      console.error('save to disk exception:', errorMessage(error));
      presentAlert({ message: 'save to disk exception: ' + errorMessage(error) });
      if (!primaryStorageCommitted) throw error;
    } finally {
      if (realm) realm.close();
      savingInProgress = 0;
    }
  }

  /**
   * For each wallet, fetches balance from remote endpoint.
   * Use getter for a specific wallet to get actual balance.
   * Returns void.
   * If index is present then fetch only from this specific wallet
   */
  fetchWalletBalances = async (index?: number): Promise<void> => {
    console.log('fetchWalletBalances for wallet#', typeof index === 'undefined' ? '(all)' : index);
    if (index || index === 0) {
      let c = 0;
      for (const wallet of this.wallets) {
        if (c++ === index) {
          await wallet.fetchBalance();
        }
      }
    } else {
      await Promise.all(
        this.wallets.map(async wallet => {
          console.log('fetching balance for', wallet.getLabel());
          await wallet.fetchBalance();
        }),
      );
    }
  };

  /**
   * Fetches from remote endpoint all transactions for each wallet.
   * Returns void.
   * To access transactions - get them from each respective wallet.
   * If index is present then fetch only from this specific wallet.
   *
   * @param index {Integer} Index of the wallet in this.wallets array,
   *                        blank to fetch from all wallets
   * @return {Promise.<void>}
   */
  fetchWalletTransactions = async (index?: number) => {
    console.log('fetchWalletTransactions for wallet#', typeof index === 'undefined' ? '(all)' : index);
    if (index || index === 0) {
      let c = 0;
      for (const wallet of this.wallets) {
        if (c++ === index) {
          await wallet.fetchTransactions();

          if ('fetchPendingTransactions' in wallet) {
            await wallet.fetchPendingTransactions();
            await wallet.fetchUserInvoices();
          }
        }
      }
    } else {
      await Promise.all(
        this.wallets.map(async wallet => {
          await wallet.fetchTransactions();
          if ('fetchPendingTransactions' in wallet) {
            await wallet.fetchPendingTransactions();
            await wallet.fetchUserInvoices();
          }
        }),
      );
    }
  };

  fetchSenderPaymentCodes = async (index?: number) => {
    console.log('fetchSenderPaymentCodes for wallet#', typeof index === 'undefined' ? '(all)' : index);
    if (index || index === 0) {
      const wallet = this.wallets[index];
      try {
        if (!(wallet.allowBIP47() && wallet.isBIP47Enabled() && 'fetchBIP47SenderPaymentCodes' in wallet)) return;
        await wallet.fetchBIP47SenderPaymentCodes();
      } catch (error) {
        console.error('Failed to fetch sender payment codes for wallet', index, error);
      }
    } else {
      await Promise.all(
        this.wallets.map(async wallet => {
          try {
            if (!(wallet.allowBIP47() && wallet.isBIP47Enabled() && 'fetchBIP47SenderPaymentCodes' in wallet)) return;
            await wallet.fetchBIP47SenderPaymentCodes();
          } catch (error) {
            console.error('Failed to fetch sender payment codes for wallet', wallet.label, error);
          }
        }),
      );
    }
  };

  getWallets = (): TWallet[] => {
    return this.wallets;
  };

  /**
   * Getter for all transactions in all wallets.
   * But if index is provided - only for wallet with corresponding index
   *
   * @param index {number|undefined} Wallet index in this.wallets. Empty (or undef) for all wallets.
   * @param limit {number} How many txs return, starting from the earliest. Default: all of them.
   * @param includeWalletsWithHideTransactionsEnabled {boolean} Wallets' _hideTransactionsInWalletsList property determines wether the user wants this wallet's txs hidden from the main list view.
   */
  getTransactions = (
    index?: number,
    limit: number = Infinity,
    includeWalletsWithHideTransactionsEnabled: boolean = false,
  ): ExtendedTransaction[] => {
    if (index || index === 0) {
      let txs: Transaction[] = [];
      let c = 0;
      for (const wallet of this.wallets) {
        if (c++ === index) {
          txs = txs.concat(wallet.getTransactions());

          const txsRet: ExtendedTransaction[] = [];
          const walletID = wallet.getID();
          const walletPreferredBalanceUnit = wallet.getPreferredBalanceUnit();
          txs.map(tx =>
            txsRet.push({
              ...tx,
              walletID,
              walletPreferredBalanceUnit,
            }),
          );
          return txsRet;
        }
      }
    }

    const txs: ExtendedTransaction[] = [];
    for (const wallet of this.wallets.filter(w => includeWalletsWithHideTransactionsEnabled || !w.getHideTransactionsInWalletsList())) {
      const walletTransactions: Transaction[] = wallet.getTransactions();
      const walletID = wallet.getID();
      const walletPreferredBalanceUnit = wallet.getPreferredBalanceUnit();
      for (const t of walletTransactions) {
        txs.push({
          ...t,
          walletID,
          walletPreferredBalanceUnit,
        });
      }
    }

    return txs
      .sort((a, b) => {
        return b.timestamp - a.timestamp;
      })
      .slice(0, limit);
  };

  /**
   * Getter for a sum of all balances of all wallets
   */
  getBalance = (): number => {
    let finalBalance = 0;
    for (const wal of this.wallets) {
      finalBalance += wal.getBalance();
    }
    return finalBalance;
  };

  isHandoffEnabled = async (): Promise<boolean> => {
    try {
      return !!(await AsyncStorage.getItem(BlueApp.HANDOFF_STORAGE_KEY));
    } catch (_) {}
    return false;
  };

  setIsHandoffEnabled = async (value: boolean): Promise<void> => {
    await AsyncStorage.setItem(BlueApp.HANDOFF_STORAGE_KEY, value ? '1' : '');
  };

  isDoNotTrackEnabled = async (): Promise<boolean> => {
    try {
      const keyExists = await AsyncStorage.getItem(BlueApp.DO_NOT_TRACK);
      if (keyExists !== null) {
        const doNotTrackValue = !!keyExists;
        if (doNotTrackValue) {
          await DefaultPreference.set(BlueApp.DO_NOT_TRACK, '1');
          AsyncStorage.removeItem(BlueApp.DO_NOT_TRACK);
        } else {
          return Boolean(await DefaultPreference.get(BlueApp.DO_NOT_TRACK));
        }
      }
    } catch (_) {}
    const doNotTrackValue = await DefaultPreference.get(BlueApp.DO_NOT_TRACK);
    return doNotTrackValue === '1' || false;
  };

  setDoNotTrack = async (value: boolean) => {
    if (value) {
      await DefaultPreference.set(BlueApp.DO_NOT_TRACK, '1');
    } else {
      await DefaultPreference.clear(BlueApp.DO_NOT_TRACK);
    }
  };

  /**
   * Simple async sleeper function
   */
  sleep = (ms: number): Promise<void> => {
    return new Promise(resolve => setTimeout(resolve, ms));
  };

  /**
   * Absolute path of the encrypted key/value backup. Must stay in sync with
   * openRealmKeyValue(); a relative path is resolved against Documents, not Caches.
   */
  keyValueRealmPath(): string {
    return `${RNFS.CachesDirectoryPath}/keyvalue.realm`;
  }

  /**
   * Writes the secure-storage payload into the key/value Realm.
   * If the file cannot be decrypted (keychain key rotated, or the file left
   * behind after a signing-team change), delete that cache file and write a
   * fresh backup. The previous purge used a relative path, so the Caches file
   * survived and every later save raised the same alert.
   */
  async backupToRealmKeyValue(payload: string, encrypted: string): Promise<void> {
    const write = (realmkeyValue: Realm) => {
      try {
        this.saveToRealmKeyValue(realmkeyValue, 'data', payload);
        this.saveToRealmKeyValue(realmkeyValue, BlueApp.FLAG_ENCRYPTED, encrypted);
      } finally {
        if (!realmkeyValue.isClosed) realmkeyValue.close();
      }
    };

    try {
      write(await this.openRealmKeyValue());
    } catch (error) {
      if (!isRealmDecryptionError(error)) throw error;
      console.warn('keyvalue realm decryption failed; recreating backup');
      await this.purgeRealmKeyValueFile();
      write(await this.openRealmKeyValue());
    }
  }

  async purgeRealmKeyValueFile(): Promise<void> {
    const path = this.keyValueRealmPath();
    try {
      if (Realm.exists({ path })) {
        Realm.deleteFile({ path });
      }
    } catch (error) {
      console.warn('Realm.deleteFile failed for keyvalue realm:', errorMessage(error));
    }

    // Realm.deleteFile removes the .realm, .lock, .fresh.lock, .note, and .management siblings,
    // but it may have thrown above. Sweep whatever is left.
    for (const sibling of [path, `${path}.lock`, `${path}.fresh.lock`, `${path}.note`, `${path}.management`]) {
      try {
        if (await RNFS.exists(sibling)) await RNFS.unlink(sibling);
      } catch (error) {
        console.warn('failed to delete', sibling, errorMessage(error));
      }
    }
  }

  async moveRealmFilesToCacheDirectory() {
    const documentPath = RNFS.DocumentDirectoryPath; // Path to documentPath folder
    const cachePath = RNFS.CachesDirectoryPath; // Path to cachePath folder
    try {
      if (!(await RNFS.exists(documentPath))) return; // If the documentPath directory does not exist, return (nothing to move)
      const files = await RNFS.readDir(documentPath); // Read all files in documentPath directory
      if (Array.isArray(files) && files.length === 0) return; // If there are no files, return (nothing to move)
      const appRealmFiles = files.filter(
        file => file.name.endsWith('.realm') || file.name.endsWith('.realm.lock') || file.name.includes('.realm.management'),
      );

      for (const file of appRealmFiles) {
        const filePath = `${documentPath}/${file.name}`;
        const newFilePath = `${cachePath}/${file.name}`;
        const fileExists = await RNFS.exists(filePath); // Check if the file exists
        const cacheFileExists = await RNFS.exists(newFilePath); // Check if the file already exists in the cache directory

        if (fileExists) {
          if (cacheFileExists) {
            await RNFS.unlink(newFilePath); // Delete the file in the cache directory if it exists
            console.log(`Existing file removed from cache: ${newFilePath}`);
          }
          await RNFS.moveFile(filePath, newFilePath); // Move the file
          console.log(`Moved Realm file: ${filePath} to ${newFilePath}`);
        } else {
          console.log(`File does not exist: ${filePath}`);
        }
      }
    } catch (error) {
      console.error('Error moving Realm files:', error);
      throw new Error(`Error moving Realm files: ${(error as Error).message}`);
    }
  }
}
