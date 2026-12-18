import bip38 from 'bip38';
import wif from 'wif';

import loc from '../loc';
import { HDAezeedWallet } from './wallets/hd-aezeed-wallet';
import { HDLegacyBreadwalletWallet } from './wallets/hd-legacy-breadwallet-wallet';
import { HDLegacyElectrumSeedP2PKHWallet } from './wallets/hd-legacy-electrum-seed-p2pkh-wallet';
import { HDLegacyP2PKHWallet } from './wallets/hd-legacy-p2pkh-wallet';
import { HDSegwitBech32Wallet } from './wallets/hd-segwit-bech32-wallet';
import { HDSegwitElectrumSeedP2WPKHWallet } from './wallets/hd-segwit-electrum-seed-p2wpkh-wallet';
import { HDSegwitP2SHWallet } from './wallets/hd-segwit-p2sh-wallet';
import { HDTaprootWallet } from './wallets/hd-taproot-wallet';
import { LegacyWallet } from './wallets/legacy-wallet';
import { LightningCustodianWallet } from './wallets/lightning-custodian-wallet';
import { LightningArkWallet } from './wallets/lightning-ark-wallet';
import { MultisigHDWallet } from './wallets/multisig-hd-wallet';
import { SegwitBech32Wallet } from './wallets/segwit-bech32-wallet';
import { SegwitP2SHWallet } from './wallets/segwit-p2sh-wallet';
import { SLIP39LegacyP2PKHWallet, SLIP39SegwitBech32Wallet, SLIP39SegwitP2SHWallet } from './wallets/slip39-wallets';
import { TaprootWallet } from './wallets/taproot-wallet';
import { WatchOnlyWallet } from './wallets/watch-only-wallet';
import bip39WalletFormatsElectrum from './bip39_wallet_formats.json'; // https://github.com/spesmilo/electrum/blob/master/electrum/bip39_wallet_formats.json
import bip39WalletFormatsBlueWallet from './bip39_wallet_formats_bluewallet.json';
import type { TWallet } from './wallets/types';
import { errorMessage } from '../helpers/errorMessage';

// Canonicalize a user-typed derivation path: trim, iOS smart quotes and h/H hardened notation
// become ', a leading M becomes m. The stored form must use ' because bitcoinjs derivePath
// rejects h notation (its schema is /^(m\/)?(\d+'?\/)*\d+'?$/).
export const normalizeDerivationPath = (path: string): string =>
  path.trim().replace(/[‘’]/g, "'").replace(/[hH]/g, "'").replace(/^M\//, 'm/');

// https://github.com/bitcoinjs/bip32/blob/master/ts-src/bip32.ts#L43
// require m/ so bip174 does not drop the first path level (it treats index 0 as m); normalize
// first so h notation (m/84h/0h/0h) is accepted the same as m/84'/0'/0'
export const validateBip32 = (path: string) => normalizeDerivationPath(path).match(/^m\/(\d+'?\/)*\d+'?$/) !== null;

// because original file bip39WalletFormatsElectrum is from Electrum X and doesn't contain p2tr wallets, we need to add it
bip39WalletFormatsElectrum.push({
  description: 'Standard BIP86 native taproot',
  derivation_path: "m/86'/0'/0'",
  script_type: 'p2tr',
  iterate_accounts: true,
});

type TStatus = {
  cancelled: boolean;
  stopped: boolean;
  wallets: TWallet[];
};

export type TImport = {
  promise: Promise<TStatus>;
  stop: () => void;
};

// 'passphrase' is the optional BIP39/SLIP39/Electrum seed passphrase (may be typed or scanned).
// 'password' is a required secret: BIP38 key password or AEZEED password.
export type TPasswordKind = 'passphrase' | 'password';

// script type prefixes for single private keys, same spelling as Electrum (p2wpkh:WIF)
const PREFIXED_WIF_WALLETS = {
  p2pkh: LegacyWallet,
  p2wpkh: SegwitBech32Wallet,
  'p2wpkh-p2sh': SegwitP2SHWallet,
  p2tr: TaprootWallet,
} as const;
const PREFIXED_WIF_REGEX = /^(p2pkh|p2wpkh-p2sh|p2wpkh|p2tr):\s*(\S+)$/i;

/**
 * Function that starts wallet search and import process. It has async generator inside, so
 * that the process can be stoped at any time. It reporst all the progress through callbacks.
 *
 * @param askPassphrase {boolean} If true import process will call onPassword callback for wallet with optional password.
 * @param searchAccounts {boolean} If true import process will scan for all known derivation path from bip39_wallet_formats.json. If false it will use limited version.
 * @param onProgress {function} Callback to report scanning progress
 * @param onWallet {function} Callback to report wallet found
 * @param onPassword {function} Callback to ask for password if needed
 * @returns {{promise: Promise, stop: function}}
 */
const startImport = (
  importTextOrig: string,
  askPassphrase: boolean = false,
  searchAccounts: boolean = false,
  offline: boolean = false,
  onProgress: (name: string) => void,
  onWallet: (wallet: TWallet) => void,
  onPassword: (title: string, text: string, kind?: TPasswordKind) => Promise<string>,
): TImport => {
  // state
  let promiseResolve: (arg: TStatus) => void;
  let promiseReject: (reason?: unknown) => void;
  let running = true; // if you put it to false, internal generator stops
  const wallets: TWallet[] = [];
  const promise = new Promise<TStatus>((resolve, reject) => {
    promiseResolve = resolve;
    promiseReject = reject;
  });

  // helpers
  // in offline mode all wallets are considered used
  const wasUsed = async (wallet: TWallet): Promise<boolean> => {
    if (offline) return true;
    return wallet.wasEverUsed();
  };
  const fetch = async (wallet: TWallet, balance: boolean = false, transactions: boolean = false) => {
    if (offline) return;
    if (balance) await wallet.fetchBalance();
    if (transactions) await wallet.fetchTransactions();
  };

  // actions
  const reportProgress = (name: string) => {
    onProgress(name);
  };
  const reportFinish = (cancelled: boolean = false, stopped: boolean = false) => {
    promiseResolve({ cancelled, stopped, wallets });
  };
  const reportWallet = (wallet: TWallet) => {
    if (wallets.some(w => w.getID() === wallet.getID())) return; // do not add duplicates
    wallets.push(wallet);
    onWallet(wallet);
  };
  const stop = () => (running = false);

  async function* importGenerator() {
    // The plan:
    // -3. ask for password, if needed and validate it
    // -2. check if BIP38 encrypted
    // -1a. check if multisig
    // -1. check lightning custodian
    // 0. check if its HDSegwitBech32Wallet (BIP84)
    // 1. check if its HDSegwitP2SHWallet (BIP49)
    // 2. check if its HDLegacyP2PKHWallet (BIP44)
    // 3. check if its HDLegacyBreadwalletWallet (no BIP, just "m/0")
    // 3.1 check HD Electrum legacy
    // 3.2 check if its AEZEED
    // 3.3 check if its SLIP39
    // 3.4 check if its HDTaprootWallet (BIP86)
    // 3.5 check if its a WIF with a script type prefix (p2wpkh:WIF)
    // 4. check if its Segwit WIF (P2SH)
    // 4.5 check if its Taproot WIF
    // 5. check if its Legacy WIF
    // 6. check if its address (watch-only wallet)
    // 7. check if its private key (segwit address P2SH) TODO
    // 7. check if its private key (legacy address) TODO
    // 8. check if its a json array from BC-UR with multiple accounts
    let text = importTextOrig.trim();
    let password;

    // WIF with a script type prefix, as used by Electrum and printed on paper wallets (p2wpkh:WIF):
    // the prefix says which address the key controls, so there is nothing to probe.
    // If the key is not valid for that script type (garbage, testnet, or an uncompressed key with
    // a segwit/taproot prefix) we fall through and the rest of the procedure finds nothing
    const prefixed = text.match(PREFIXED_WIF_REGEX);
    if (prefixed) {
      const scriptType = prefixed[1].toLowerCase() as keyof typeof PREFIXED_WIF_WALLETS;
      const wallet = new PREFIXED_WIF_WALLETS[scriptType]();
      wallet.setSecret(prefixed[2]);
      if (wallet.getAddress()) {
        yield { progress: 'wif ' + scriptType };
        await fetch(wallet, true);
        yield { wallet };
        return;
      }
    }

    // BIP38 password required
    if (text.startsWith('6P')) {
      do {
        password = await onPassword(loc.wallets.looks_like_bip38, loc.wallets.enter_bip38_password);
      } while (!password);
    }

    // HD BIP39 wallet password is optinal
    const hd = new HDSegwitBech32Wallet();
    hd.setSecret(text);
    if (askPassphrase && hd.validateMnemonic()) {
      password = await onPassword(loc.wallets.import_passphrase_title, loc.wallets.import_passphrase_message, 'passphrase');
    }

    // AEZEED password needs to be correct
    const aezeed = new HDAezeedWallet();
    aezeed.setSecret(text);
    if (await aezeed.mnemonicInvalidPassword()) {
      do {
        password = await onPassword('', loc.wallets.enter_bip38_password);
        aezeed.setPassphrase(password);
      } while (await aezeed.mnemonicInvalidPassword());
    }

    // SLIP39 wallet password is optinal
    if (askPassphrase && text.includes('\n')) {
      const s1 = new SLIP39SegwitP2SHWallet();
      s1.setSecret(text);

      if (s1.validateMnemonic()) {
        password = await onPassword(loc.wallets.import_passphrase_title, loc.wallets.import_passphrase_message, 'passphrase');
      }
    }

    // ELECTRUM segwit wallet password is optinal
    const electrum1 = new HDSegwitElectrumSeedP2WPKHWallet();
    electrum1.setSecret(text);
    if (askPassphrase && electrum1.validateMnemonic()) {
      password = await onPassword(loc.wallets.import_passphrase_title, loc.wallets.import_passphrase_message, 'passphrase');
    }

    // ELECTRUM legacy wallet password is optinal
    const electrum2 = new HDLegacyElectrumSeedP2PKHWallet();
    electrum2.setSecret(text);
    if (askPassphrase && electrum2.validateMnemonic()) {
      password = await onPassword(loc.wallets.import_passphrase_title, loc.wallets.import_passphrase_message, 'passphrase');
    }

    // is it bip38 encrypted
    if (text.startsWith('6P') && password) {
      const decryptedKey = await bip38.decryptAsync(text, password);

      if (decryptedKey) {
        text = wif.encode(0x80, decryptedKey.privateKey, decryptedKey.compressed);
      }
    }

    // is it multisig?
    yield { progress: 'multisignature' };
    const ms = new MultisigHDWallet();
    ms.setSecret(text);
    if (ms.getN() > 0 && ms.getM() > 0) {
      await fetch(ms, true, false);
      yield { wallet: ms };
    }

    // is it lightning custodian?
    yield { progress: 'lightning custodian' };
    if (text.startsWith('blitzhub://') || text.startsWith('lndhub://')) {
      const lnd = new LightningCustodianWallet();
      if (text.includes('@')) {
        const split = text.split('@');
        lnd.setBaseURI(split[1]);
        lnd.setSecret(split[0]);
      }
      await lnd.init();
      if (!offline) {
        await lnd.authorize();
        await lnd.fetchTransactions();
        await lnd.fetchUserInvoices();
        await lnd.fetchPendingTransactions();
        await lnd.fetchBalance();
      }
      yield { wallet: lnd };
    }

    // is it lightning ark wallet?
    yield { progress: 'lightning ark' };
    if (text.startsWith('arkade://')) {
      const ark = new LightningArkWallet();
      ark.setSecret(text);
      // Defer init() to first wallet open when offline — init touches the ASP
      // and delegator over the network. We still detect the wallet by prefix
      // and persist it with its secret.
      // A network or SDK failure during init must not abort the import: the
      // wallet type and secret are known, and the SDK runtime can be brought
      // up the next time the wallet is opened.
      if (!offline) {
        try {
          await ark.init();
          // Restore any previous Boltz swap activity for this seed exactly
          // once, here at import time. We never run this on later wallet
          // opens — the app does not sweep all swaps on bootstrap. A failure
          // must not block the import: the wallet itself is fine, the
          // restored rows are an optional bonus for imported-from-elsewhere
          // wallets.
          try {
            await ark.restoreSwaps();
          } catch (e) {
            console.log('[wallet-import] restoreSwaps failed:', errorMessage(e));
          }
          try {
            await ark.fetchBalance();
            await ark.fetchTransactions();
          } catch (e) {
            console.log('[wallet-import] initial Ark sync failed:', errorMessage(e));
          }
        } catch (e) {
          console.log('[wallet-import] Ark init failed; deferring to next open:', errorMessage(e));
        }
      }
      yield { wallet: ark };
    }

    // check bip39 wallets
    yield { progress: 'bip39' };
    const hd2 = new HDSegwitBech32Wallet();
    hd2.setSecret(text);
    if (password) {
      hd2.setPassphrase(password);
    }
    if (hd2.validateMnemonic()) {
      let walletFound = false;
      // by default we don't try all the paths and options
      const searchPaths = searchAccounts ? bip39WalletFormatsElectrum : bip39WalletFormatsBlueWallet;
      for (const i of searchPaths) {
        // we need to skip m/0' p2pkh from default scan list. It could be a BRD wallet and will be handled later
        if (i.derivation_path === "m/0'" && i.script_type === 'p2pkh') continue;
        let paths;
        if (i.iterate_accounts && searchAccounts) {
          const basicPath = i.derivation_path.slice(0, -2); // remove 0' from the end
          paths = [...Array(10).keys()].map(j => basicPath + j + "'"); // add account number
        } else {
          paths = [i.derivation_path];
        }
        let WalletClass;
        switch (i.script_type) {
          case 'p2pkh':
            WalletClass = HDLegacyP2PKHWallet;
            break;
          case 'p2wpkh-p2sh':
            WalletClass = HDSegwitP2SHWallet;
            break;
          case 'p2tr':
            WalletClass = HDTaprootWallet;
            break;
          default:
            // p2wpkh
            WalletClass = HDSegwitBech32Wallet;
        }
        for (const path of paths) {
          const wallet = new WalletClass();
          wallet.setSecret(text);
          if (password) {
            wallet.setPassphrase(password);
          }
          wallet.setDerivationPath(path);
          yield { progress: `bip39 ${i.script_type} ${path}` };
          if (await wasUsed(wallet)) {
            yield { wallet };
            walletFound = true;
          } else {
            break; // don't check second account if first one is empty
          }
        }
      }

      // m/0' p2pkh is a special case. It could be regular a HD wallet or a BRD wallet.
      // to decide which one is it let's compare number of transactions
      const m0Legacy = new HDLegacyP2PKHWallet();
      m0Legacy.setSecret(text);
      if (password) {
        m0Legacy.setPassphrase(password);
      }
      m0Legacy.setDerivationPath("m/0'");
      yield { progress: "bip39 p2pkh m/0'" };
      // BRD doesn't support passphrase and only works with 12 words seeds
      // do not try to guess BRD wallet in offline mode
      if (!password && text.split(' ').length === 12 && !offline) {
        const brd = new HDLegacyBreadwalletWallet();
        brd.setSecret(text);

        if (await wasUsed(m0Legacy)) {
          await m0Legacy.fetchBalance();
          await m0Legacy.fetchTransactions();
          yield { progress: 'BRD' };
          await brd.fetchBalance();
          await brd.fetchTransactions();
          if (brd.getTransactions().length > m0Legacy.getTransactions().length) {
            yield { wallet: brd };
          } else {
            yield { wallet: m0Legacy };
          }
          walletFound = true;
        }
      } else {
        if (await wasUsed(m0Legacy)) {
          yield { wallet: m0Legacy };
          walletFound = true;
        }
      }

      // if we havent found any wallet for this seed suggest new bech32 wallet
      if (!walletFound) {
        yield { wallet: hd2 };
      }
    }

    yield { progress: 'wif' };

    const segwitWallet = new SegwitP2SHWallet();
    segwitWallet.setSecret(text);
    if (segwitWallet.getAddress()) {
      // ok its a valid WIF
      let walletFound = false;

      yield { progress: 'wif p2wpkh' };
      const segwitBech32Wallet = new SegwitBech32Wallet();
      segwitBech32Wallet.setSecret(text);
      if (await wasUsed(segwitBech32Wallet)) {
        // yep, its single-address bech32 wallet
        await fetch(segwitBech32Wallet, true);
        walletFound = true;
        yield { wallet: segwitBech32Wallet };
      }

      yield { progress: 'wif p2tr' };
      const taprootWallet = new TaprootWallet();
      taprootWallet.setSecret(text);
      if (await wasUsed(taprootWallet)) {
        // yep, its single-address taproot wallet
        await fetch(taprootWallet, true);
        walletFound = true;
        yield { wallet: taprootWallet };
      }

      yield { progress: 'wif p2wpkh-p2sh' };
      if (await wasUsed(segwitWallet)) {
        // yep, its single-address p2wpkh wallet
        await fetch(segwitWallet, true);
        walletFound = true;
        yield { wallet: segwitWallet };
      }

      // default wallet is Legacy
      yield { progress: 'wif p2pkh' };
      const legacyWallet = new LegacyWallet();
      legacyWallet.setSecret(text);
      if (await wasUsed(legacyWallet)) {
        // yep, its single-address legacy wallet
        await fetch(legacyWallet, true);
        walletFound = true;
        yield { wallet: legacyWallet };
      }

      // if no wallets was ever used, import all of them
      if (!walletFound) {
        yield { wallet: segwitBech32Wallet };
        yield { wallet: segwitWallet };
        yield { wallet: legacyWallet };
        yield { wallet: taprootWallet };
      }
    }

    // case - WIF is valid, just has uncompressed pubkey
    yield { progress: 'wif p2pkh' };
    const legacyWallet = new LegacyWallet();
    legacyWallet.setSecret(text);
    if (legacyWallet.getAddress()) {
      await fetch(legacyWallet, true, true);
      yield { wallet: legacyWallet };
    }

    yield { progress: 'Private key in hex/base64' };

    // check if text is in hex or base64 format
    const isHexKey = /^[0-9a-fA-F]{64}$/.test(text);
    const isBase64Key = /^[A-Za-z0-9+/=]{43,44}$/.test(text);

    let rawKeyBuffer;
    let privateKey;

    if (isHexKey) {
      rawKeyBuffer = Buffer.from(text, 'hex');
    } else if (isBase64Key) {
      rawKeyBuffer = Buffer.from(text, 'base64');
    }

    if (rawKeyBuffer && rawKeyBuffer.length === 32) {
      let walletFound = false;

      // convert the bytes to Wallet import format, 0x80 for mainnet,
      // start with uncompressed p2pkh
      privateKey = wif.encode(0x80, rawKeyBuffer, false);

      yield { progress: 'p2pkh uncompressed' };
      const legacyWalletUncompressed = new LegacyWallet('Legacy (P2PKH) - Uncompressed');
      legacyWalletUncompressed.setSecret(privateKey);

      if (await wasUsed(legacyWalletUncompressed)) {
        await fetch(legacyWalletUncompressed, true);
        walletFound = true;
        yield { wallet: legacyWalletUncompressed };
      }

      // compressed is true for other wallet types
      privateKey = wif.encode(0x80, rawKeyBuffer, true);

      yield { progress: 'p2wpkh' };
      const segwitBech32Wallet = new SegwitBech32Wallet();
      segwitBech32Wallet.setSecret(privateKey);

      if (await wasUsed(segwitBech32Wallet)) {
        await fetch(segwitBech32Wallet, true);
        walletFound = true;
        yield { wallet: segwitBech32Wallet };
      }

      yield { progress: 'p2tr' };
      const taprootWallet = new TaprootWallet();

      taprootWallet.setSecret(privateKey);
      if (await wasUsed(taprootWallet)) {
        await fetch(taprootWallet, true);
        walletFound = true;
        yield { wallet: taprootWallet };
      }

      yield { progress: 'p2wpkh-p2sh' };

      segwitWallet.setSecret(privateKey);
      if (await wasUsed(segwitWallet)) {
        await fetch(segwitWallet, true);
        walletFound = true;
        yield { wallet: segwitWallet };
      }

      yield { progress: 'p2pkh compressed' };
      const legacyWalletCompressed = new LegacyWallet('Legacy (P2PKH) - Compressed');
      legacyWalletCompressed.setSecret(privateKey);

      if (await wasUsed(legacyWalletCompressed)) {
        await fetch(legacyWalletCompressed, true);
        walletFound = true;
        yield { wallet: legacyWalletCompressed };
      }

      if (!walletFound) {
        yield { wallet: segwitBech32Wallet };
        yield { wallet: segwitWallet };
        yield { wallet: legacyWalletCompressed };
        yield { wallet: taprootWallet };
        yield { wallet: legacyWalletUncompressed };
      }
    }

    // maybe its a watch-only address?
    yield { progress: 'watch only' };
    const wo1 = new WatchOnlyWallet();
    wo1.setSecret(text);
    if (wo1.valid()) {
      wo1.init();
      if (text.startsWith('xpub')) {
        // for xpub we also check ypub and zpub. If any of them was used, we import it.
        let found = false;
        const pubs = [text, wo1._xpubToYpub(text), wo1._xpubToZpub(text)];
        for (const pub of pubs) {
          const wo2 = new WatchOnlyWallet();
          wo2.setSecret(pub);
          wo2.init();
          if (await wasUsed(wo2)) {
            yield { wallet: wo2 };
            found = true;
          }
        }
        if (!found) {
          await fetch(wo1, true);
          yield { wallet: wo1 };
        }
      } else {
        await fetch(wo1, true);
        yield { wallet: wo1 };
      }
    }

    // electrum p2wpkh-p2sh
    yield { progress: 'electrum p2wpkh-p2sh' };
    const el1 = new HDSegwitElectrumSeedP2WPKHWallet();
    el1.setSecret(text);
    if (password) {
      el1.setPassphrase(password);
    }
    if (el1.validateMnemonic()) {
      yield { wallet: el1 }; // not fetching txs or balances, fuck it, yolo, life is too short
    }

    // electrum p2wpkh-p2sh
    yield { progress: 'electrum p2pkh' };
    const el2 = new HDLegacyElectrumSeedP2PKHWallet();
    el2.setSecret(text);
    if (password) {
      el2.setPassphrase(password);
    }
    if (el2.validateMnemonic()) {
      yield { wallet: el2 }; // not fetching txs or balances, fuck it, yolo, life is too short
    }

    // is it AEZEED?
    yield { progress: 'aezeed' };
    const aezeed2 = new HDAezeedWallet();
    aezeed2.setSecret(text);
    if (password) {
      aezeed2.setPassphrase(password);
    }
    if (await aezeed2.validateMnemonicAsync()) {
      yield { wallet: aezeed2 }; // not fetching txs or balances, fuck it, yolo, life is too short
    }

    // Let's try SLIP39
    yield { progress: 'SLIP39' };
    const s1 = new SLIP39SegwitP2SHWallet();
    s1.setSecret(text);

    if (s1.validateMnemonic()) {
      yield { progress: 'SLIP39 p2wpkh-p2sh' };
      if (password) {
        s1.setPassphrase(password);
      }
      if (await wasUsed(s1)) {
        yield { wallet: s1 };
      }

      yield { progress: 'SLIP39 p2pkh' };
      const s2 = new SLIP39LegacyP2PKHWallet();
      if (password) {
        s2.setPassphrase(password);
      }
      s2.setSecret(text);
      if (await wasUsed(s2)) {
        yield { wallet: s2 };
      }

      yield { progress: 'SLIP39 p2wpkh' };
      const s3 = new SLIP39SegwitBech32Wallet();
      s3.setSecret(text);
      if (password) {
        s3.setPassphrase(password);
      }
      yield { wallet: s3 };
    }

    // is it BC-UR payload with multiple accounts?
    yield { progress: 'BC-UR' };
    try {
      const json = JSON.parse(text);
      if (Array.isArray(json)) {
        for (const account of json) {
          if (account.ExtPubKey && account.MasterFingerprint && account.AccountKeyPath) {
            const wallet = new WatchOnlyWallet();
            wallet.setSecret(JSON.stringify(account));
            wallet.init();
            // multisig vault keys are not wallets of their own: Ypub / Zpub are not valid here, the rest goes by BIP45 / BIP48 path
            if (!wallet.valid() || /^(m\/)?(45'|48'\/\d+'\/\d+'\/\d+')/.test(account.AccountKeyPath)) continue;
            yield { wallet };
          }
        }
      }
    } catch (_) {}

    // is it a generic JSON with multiple accounts?
    yield { progress: 'multi-account generic JSON' };
    try {
      const json = JSON.parse(text);

      if (json.chain === 'BTC' && json.xfp) {
        for (const account of ['bip86', 'bip84', 'bip49', 'bip44']) {
          if (json[account] && json[account].desc) {
            const wallet = new WatchOnlyWallet();
            wallet.setSecret(json[account].desc);
            wallet.init();
            yield { wallet };
          }
        }
      }
    } catch (_) {}
  }

  // POEHALI
  (async () => {
    const generator = importGenerator();
    while (true) {
      const next = await generator.next();
      if (!running) throw new Error('Discovery stopped'); // break if stop() has been called
      if (next.value?.progress) reportProgress(next.value.progress);
      if (next.value?.wallet) reportWallet(next.value.wallet);
      if (next.done) break; // break if generator has been finished
      await new Promise(resolve => setTimeout(resolve, 1)); // try not to block the thread
    }
    reportFinish();
  })().catch(e => {
    if (e.message === 'Cancel Pressed') {
      reportFinish(true);
      return;
    } else if (e.message === 'Discovery stopped') {
      reportFinish(undefined, true);
      return;
    }
    promiseReject(e);
  });

  return { promise, stop };
};

export default startImport;
