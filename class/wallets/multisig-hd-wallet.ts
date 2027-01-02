import BIP32Factory, { BIP32Interface } from 'bip32';
import * as bip39 from 'bip39';
import * as bitcoin from 'bitcoinjs-lib';
import { Psbt, Transaction } from 'bitcoinjs-lib';
import b58 from 'bs58check';
import { CoinSelectOutput, CoinSelectReturnInput, CoinSelectTarget } from 'coinselect';
import { sha256 } from '@noble/hashes/sha256';
import { ECPairFactory } from 'ecpair';
import * as mn from 'electrum-mnemonic';

import * as BlueElectrum from '../../blue_modules/BlueElectrum';
import ecc from '../../blue_modules/noble_ecc';
import { decodeUR } from '../../blue_modules/ur';
import { AbstractHDElectrumWallet } from './abstract-hd-electrum-wallet';
import { CreateTransactionResult, CreateTransactionTarget, CreateTransactionUtxo } from './types';
import {
  uint8ArrayToHex,
  hexToUint8Array,
  concatUint8Arrays,
  uint8ArrayToString,
  compareUint8Arrays,
} from '../../blue_modules/uint8array-extras';

const ECPair = ECPairFactory(ecc);
const bip32 = BIP32Factory(ecc);

type SeedOpts = {
  prefix: string;
  passphrase?: string;
};

type TBip32Derivation = {
  masterFingerprint: Uint8Array;
  path: string;
  pubkey: Uint8Array;
}[];

type TOutputData =
  | {
      bip32Derivation: TBip32Derivation;
      redeemScript: Uint8Array;
    }
  | {
      bip32Derivation: TBip32Derivation;
      witnessScript: Uint8Array;
    }
  | {
      bip32Derivation: TBip32Derivation;
      redeemScript: Uint8Array;
      witnessScript: Uint8Array;
    };

const electrumSegwit = (passphrase?: string): SeedOpts => ({
  prefix: mn.PREFIXES.segwit,
  ...(passphrase ? { passphrase } : {}),
});

const electrumStandart = (passphrase?: string): SeedOpts => ({
  prefix: mn.PREFIXES.standard,
  ...(passphrase ? { passphrase } : {}),
});

const ELECTRUM_SEED_PREFIX = 'electrumseed:';

export class MultisigHDWallet extends AbstractHDElectrumWallet {
  static readonly type = 'HDmultisig';
  static readonly typeReadable = 'Multisig Vault';
  // @ts-ignore: override
  public readonly type = MultisigHDWallet.type;
  public readonly typeReadable = MultisigHDWallet.typeReadable;

  static FORMAT_P2WSH = 'p2wsh';
  static FORMAT_P2SH_P2WSH = 'p2sh-p2wsh';
  static FORMAT_P2SH_P2WSH_ALT = 'p2wsh-p2sh';
  static FORMAT_P2SH = 'p2sh';

  static PATH_NATIVE_SEGWIT = "m/48'/0'/0'/2'";
  static PATH_WRAPPED_SEGWIT = "m/48'/0'/0'/1'";
  static PATH_LEGACY = "m/45'";

  private _m: number = 0; //  minimum required signatures so spend (m out of n)
  private _cosigners: string[] = []; // array of xpubs or mnemonic seeds
  private _cosignersFingerprints: string[] = []; // array of according fingerprints  (if any provided)
  private _cosignersCustomPaths: string[] = []; // array of according paths (if any provided)
  private _cosignersPassphrases: (string | undefined)[] = []; // array of according passphrases (if any provided)
  private _isNativeSegwit: boolean = false;
  private _isWrappedSegwit: boolean = false;
  private _isLegacy: boolean = false;
  private _nodes: Record<number, Record<number, BIP32Interface>> = {}; // nodeIndex -> cosignerIndex -> BIP32Interface
  private _cosignerXpubCache: Record<string, string> = {}; // cosigner+path+passphrase -> xpub, since deriving xpub from seed is expensive
  public _derivationPath: string = '';
  public gap_limit: number = 20;

  isLegacy() {
    return this._isLegacy;
  }

  isNativeSegwit() {
    return this._isNativeSegwit;
  }

  isWrappedSegwit() {
    return this._isWrappedSegwit;
  }

  setWrappedSegwit() {
    this._isWrappedSegwit = true;
    this._isNativeSegwit = false;
    this._isLegacy = false;
  }

  setNativeSegwit() {
    this._isNativeSegwit = true;
    this._isWrappedSegwit = false;
    this._isLegacy = false;
  }

  setLegacy() {
    this._isLegacy = true;
    this._isNativeSegwit = false;
    this._isWrappedSegwit = false;
  }

  setM(m: number) {
    this._m = m;
  }

  /**
   * @returns {number} How many minumim signatures required to authorize a spend
   */
  getM(): number {
    return this._m;
  }

  /**
   * @returns {number} Total count of cosigners
   */
  getN(): number {
    return this._cosigners.length;
  }

  /**
   * Editable copy of the already-parsed cosigners.
   * Round-tripping through getSecret()/setSecret() re-runs BIP39 for every seed.
   */
  cloneCosigners(): MultisigHDWallet {
    const clone = new MultisigHDWallet();
    const label = this.getLabel();
    if (label) clone.setLabel(label);
    clone.setM(this.getM());
    clone._derivationPath = this._derivationPath;
    clone._isNativeSegwit = this._isNativeSegwit;
    clone._isWrappedSegwit = this._isWrappedSegwit;
    clone._isLegacy = this._isLegacy;
    clone._cosigners = this._cosigners.slice();
    clone._cosignersFingerprints = this._cosignersFingerprints.slice();
    clone._cosignersCustomPaths = this._cosignersCustomPaths.slice();
    clone._cosignersPassphrases = this._cosignersPassphrases.slice();
    clone._cosignerXpubCache = { ...this._cosignerXpubCache };
    return clone;
  }

  setDerivationPath(path: string) {
    this._derivationPath = path;
    switch (this._derivationPath) {
      case "m/48'/0'/0'/2'":
        this.setNativeSegwit();
        break;
      case "m/48'/0'/0'/1'":
        this.setWrappedSegwit();
        break;
      case "m/45'":
      case "m/44'":
        this.setLegacy();
        break;
    }
  }

  getCustomDerivationPathForCosigner(index: number): string | false {
    if (index === 0) throw new Error('cosigners indexation starts from 1');
    if (index > this.getN()) return false;
    return this._cosignersCustomPaths[index - 1] || this.getDerivationPath()!;
  }

  getCosigner(index: number) {
    if (index === 0) throw new Error('cosigners indexation starts from 1');
    return this._cosigners[index - 1];
  }

  /**
   * Cosigner's xpub, taken from the cache when its seed was already derived
   */
  getCosignerXpub(index: number): string {
    if (index === 0) throw new Error('cosigners indexation starts from 1');
    return this._getXpubFromCosignerIndex(index - 1);
  }

  getFingerprint(index: number) {
    if (index === 0) throw new Error('cosigners fingerprints indexation starts from 1');
    return this._cosignersFingerprints[index - 1];
  }

  getCosignerForFingerprint(fp: string) {
    const index = this._cosignersFingerprints.indexOf(fp);
    return this._cosigners[index];
  }

  getCosignerPassphrase(index: number) {
    if (index === 0) throw new Error('cosigners indexation starts from 1');
    return this._cosignersPassphrases[index - 1];
  }

  static isXpubValid(key: string): boolean {
    let xpub;

    try {
      const tempWallet = new MultisigHDWallet();
      xpub = tempWallet._zpubToXpub(key);
      bip32.fromBase58(xpub);
      return true;
    } catch (_) {}

    return false;
  }

  static isXprvValid(xprv: string): boolean {
    try {
      xprv = MultisigHDWallet.convertMultisigXprvToRegularXprv(xprv);
      bip32.fromBase58(xprv);
      return true;
    } catch (_) {
      return false;
    }
  }

  static isValidElectrumSeed(seed: string) {
    return mn.validateMnemonic(seed, mn.PREFIXES.segwit) || mn.validateMnemonic(seed, mn.PREFIXES.standard);
  }

  /**
   *
   * @param key {string} Either xpub or mnemonic phrase
   * @param fingerprint {string} Fingerprint for cosigner that is added as xpub
   * @param path {string} Custom path (if any) for cosigner that is added as mnemonics
   * @param passphrase {string} BIP38 Passphrase (if any)
   */
  addCosigner(key: string, fingerprint?: string, path?: string, passphrase?: string) {
    if (MultisigHDWallet.isXpubString(key) && !fingerprint) {
      throw new Error('fingerprint is required when adding cosigner as xpub (watch-only)');
    }

    if (path && !MultisigHDWallet.isPathValid(path)) {
      throw new Error('path is not valid');
    }

    if (MultisigHDWallet.isXprvString(key)) {
      // nop, but probably should validate xprv
    } else if (MultisigHDWallet.isXpubString(key)) {
      // nop, just validate
      if (!MultisigHDWallet.isXpubValid(key)) throw new Error('Not a valid xpub: ' + key);
    } else if (key.startsWith(ELECTRUM_SEED_PREFIX) && fingerprint && path) {
      // its an electrum seed
      const mnemonic = key.replace(ELECTRUM_SEED_PREFIX, '');
      try {
        mn.mnemonicToSeedSync(mnemonic, electrumStandart(passphrase));
        this.setLegacy();
      } catch (_) {
        try {
          mn.mnemonicToSeedSync(mnemonic, electrumSegwit(passphrase));
          this.setNativeSegwit();
        } catch (__) {
          throw new Error('Not a valid electrum seed');
        }
      }
    } else {
      // mnemonics. lets derive fingerprint (if it wasnt provided)
      if (!bip39.validateMnemonic(key)) throw new Error('Not a valid mnemonic phrase');
      fingerprint = fingerprint || MultisigHDWallet.mnemonicToFingerprint(key, passphrase);
    }

    if (fingerprint && this._cosignersFingerprints.indexOf(fingerprint.toUpperCase()) !== -1 && fingerprint !== '00000000') {
      // 00000000 is a special case, means we have no idea what the FP is but its okay
      throw new Error('Duplicate fingerprint');
    }

    const index = this._cosigners.length;
    this._cosigners[index] = key;
    if (fingerprint) this._cosignersFingerprints[index] = fingerprint.toUpperCase();
    if (path) this._cosignersCustomPaths[index] = path;
    if (passphrase) this._cosignersPassphrases[index] = passphrase;
  }

  static convertMultisigXprvToRegularXprv(Zprv: string) {
    let data = b58.decode(Zprv);
    data = data.slice(4);
    return b58.encode(concatUint8Arrays([hexToUint8Array('0488ade4'), data]));
  }

  static convertXprvToXpub(xprv: string) {
    const restored = bip32.fromBase58(MultisigHDWallet.convertMultisigXprvToRegularXprv(xprv));
    return restored.neutered().toBase58();
  }

  /**
   * Stored cosigner can be EITHER xpub (or Zpub or smth), OR mnemonic phrase. This method converts it to xpub
   *
   * @param index {number}
   * @returns {string} xpub
   * @private
   */
  protected _getXpubFromCosignerIndex(index: number) {
    if (!this._cosigners || !this._cosigners[index]) {
      throw new Error('Invalid cosigner index or cosigners not initialized');
    }
    let cosigner: string = this._cosigners[index];
    const cacheKey =
      cosigner + '|' + (this._cosignersCustomPaths[index] || this._derivationPath) + '|' + (this._cosignersPassphrases[index] ?? '');
    if (this._cosignerXpubCache[cacheKey]) return this._cosignerXpubCache[cacheKey]; // cache hit
    if (MultisigHDWallet.isXprvString(cosigner)) cosigner = MultisigHDWallet.convertXprvToXpub(cosigner);
    let xpub = cosigner;
    if (!MultisigHDWallet.isXpubString(cosigner)) {
      xpub = MultisigHDWallet.seedToXpub(
        cosigner,
        this._cosignersCustomPaths[index] || this._derivationPath,
        this._cosignersPassphrases[index],
      );
    }
    return (this._cosignerXpubCache[cacheKey] = this._zpubToXpub(xpub));
  }

  _getExternalAddressByIndex(index: number) {
    if (!this._m) throw new Error('m is not set');
    index = +index;
    if (this.external_addresses_cache[index]) return this.external_addresses_cache[index]; // cache hit

    const address = this._getAddressFromNode(0, index);
    this.external_addresses_cache[index] = address;
    return address;
  }

  _getAddressFromNode(nodeIndex: number, index: number) {
    this._nodes = this._nodes || {};
    const pubkeys = [];
    for (const [cosignerIndex] of this._cosigners.entries()) {
      this._nodes[nodeIndex] = this._nodes[nodeIndex] || {};
      let _node;

      if (!this._nodes[nodeIndex][cosignerIndex]) {
        const xpub = this._getXpubFromCosignerIndex(cosignerIndex);
        const hdNode = bip32.fromBase58(xpub);
        _node = hdNode.derive(nodeIndex);
        this._nodes[nodeIndex][cosignerIndex] = _node;
      } else {
        _node = this._nodes[nodeIndex][cosignerIndex];
      }

      pubkeys.push(_node.derive(index).publicKey);
    }

    if (this.isWrappedSegwit()) {
      const { address } = bitcoin.payments.p2sh({
        redeem: bitcoin.payments.p2wsh({
          redeem: bitcoin.payments.p2ms({ m: this._m, pubkeys: MultisigHDWallet.sortBuffers(pubkeys) }),
        }),
      });
      if (!address) {
        throw new Error('Internal error: could not make p2sh address');
      }

      return address;
    } else if (this.isNativeSegwit()) {
      const { address } = bitcoin.payments.p2wsh({
        redeem: bitcoin.payments.p2ms({ m: this._m, pubkeys: MultisigHDWallet.sortBuffers(pubkeys) }),
      });
      if (!address) {
        throw new Error('Internal error: could not make p2wsh address');
      }

      return address;
    } else if (this.isLegacy()) {
      const { address } = bitcoin.payments.p2sh({
        redeem: bitcoin.payments.p2ms({ m: this._m, pubkeys: MultisigHDWallet.sortBuffers(pubkeys) }),
      });
      if (!address) {
        throw new Error('Internal error: could not make p2sh address');
      }

      return address;
    } else {
      throw new Error('Dont know how to make address');
    }
  }

  _getInternalAddressByIndex(index: number) {
    if (!this._m) throw new Error('m is not set');
    index = +index;
    if (this.internal_addresses_cache[index]) return this.internal_addresses_cache[index]; // cache hit

    const address = this._getAddressFromNode(1, index);
    this.internal_addresses_cache[index] = address;
    return address;
  }

  static seedToXpub(mnemonic: string, path: string, passphrase?: string): string {
    let seed;
    if (mnemonic.startsWith(ELECTRUM_SEED_PREFIX)) {
      seed = MultisigHDWallet.convertElectrumMnemonicToSeed(mnemonic, passphrase);
    } else {
      seed = bip39.mnemonicToSeedSync(mnemonic, passphrase);
    }

    const root = bip32.fromSeed(seed);
    const child = root.derivePath(path).neutered();
    return child.toBase58();
  }

  /**
   * Returns xpub with correct prefix accodting to this objects set derivation path, for example 'Zpub' (with
   * capital Z) for bech32 multisig
   * @see https://github.com/satoshilabs/slips/blob/master/slip-0132.md
   *
   * @param xpub {string} Any kind of xpub, including zpub etc since we are only swapping the prefix bytes
   * @returns {string}
   */
  convertXpubToMultisignatureXpub(xpub: string): string {
    let data = b58.decode(xpub);
    data = data.slice(4);
    if (this.isNativeSegwit()) {
      return b58.encode(concatUint8Arrays([hexToUint8Array('02aa7ed3'), data]));
    } else if (this.isWrappedSegwit()) {
      return b58.encode(concatUint8Arrays([hexToUint8Array('0295b43f'), data]));
    }

    return xpub;
  }

  static isXpubString(xpub: string): boolean {
    return ['xpub', 'ypub', 'zpub', 'Ypub', 'Zpub'].includes(xpub.substring(0, 4));
  }

  static isXprvString(xpub: string): boolean {
    return ['xprv', 'yprv', 'zprv', 'Yprv', 'Zprv'].includes(xpub.substring(0, 4));
  }

  /**
   * Converts fingerprint that is stored as a deciman number to hex string (all caps)
   *
   * @param xfp {number} For example 64392470
   * @returns {string} For example 168DD603
   */
  static ckccXfp2fingerprint(xfp: string | number): string {
    let masterFingerprintHex = Number(xfp).toString(16);
    while (masterFingerprintHex.length < 8) masterFingerprintHex = '0' + masterFingerprintHex; // conversion without explicit zero might result in lost byte

    // poor man's little-endian conversion:
    // ¯\_(ツ)_/¯
    return (
      masterFingerprintHex[6] +
      masterFingerprintHex[7] +
      masterFingerprintHex[4] +
      masterFingerprintHex[5] +
      masterFingerprintHex[2] +
      masterFingerprintHex[3] +
      masterFingerprintHex[0] +
      masterFingerprintHex[1]
    ).toUpperCase();
  }

  getXpub() {
    return this.getSecret(true);
  }

  getSecret(coordinationSetup = false) {
    let ret = '# BlueWallet Multisig setup file\n';
    if (coordinationSetup) ret += '# this file contains only public keys and is safe to\n# distribute among cosigners\n';
    if (!coordinationSetup) ret += '# this file may contain private information\n';
    ret += '#\n';
    ret += 'Name: ' + this.getLabel() + '\n';
    ret += 'Policy: ' + this.getM() + ' of ' + this.getN() + '\n';

    let hasCustomPaths = 0;
    const customPaths: Record<string, number> = {};
    for (let index = 0; index < this.getN(); index++) {
      if (this._cosignersCustomPaths[index]) hasCustomPaths++;
      if (this._cosignersCustomPaths[index]) customPaths[this._cosignersCustomPaths[index]] = 1;
    }

    let printedGlobalDerivation = false;
    const derivationPath = this.getDerivationPath();
    if (derivationPath) customPaths[derivationPath] = 1;
    if (Object.keys(customPaths).length === 1) {
      // we have exactly one path, for everyone. lets just print it
      for (const path of Object.keys(customPaths)) {
        ret += 'Derivation: ' + path + '\n';
        printedGlobalDerivation = true;
      }
    }

    if (hasCustomPaths !== this.getN() && !printedGlobalDerivation) {
      printedGlobalDerivation = true;
      ret += 'Derivation: ' + this.getDerivationPath() + '\n';
    }

    if (this.isNativeSegwit()) {
      ret += 'Format: P2WSH\n';
    } else if (this.isWrappedSegwit()) {
      ret += 'Format: P2SH-P2WSH\n';
    } else if (this.isLegacy()) {
      ret += 'Format: P2SH\n';
    } else {
      ret += 'Format: unknown\n';
    }
    ret += '\n';

    for (let index = 0; index < this.getN(); index++) {
      if (
        this._cosignersCustomPaths[index] &&
        ((printedGlobalDerivation && this._cosignersCustomPaths[index] !== this.getDerivationPath()) || !printedGlobalDerivation)
      ) {
        ret += '# derivation: ' + this._cosignersCustomPaths[index] + '\n';
        // if we printed global derivation and this cosigned _has_ derivation and its different from global - we print it ;
        // or we print it if cosigner _has_ some derivation set and we did not print global
      }
      if (MultisigHDWallet.isXpubString(this._cosigners[index])) {
        ret += this._cosignersFingerprints[index] + ': ' + this._cosigners[index] + '\n';
      } else {
        if (coordinationSetup) {
          const xpub = this.convertXpubToMultisignatureXpub(
            MultisigHDWallet.seedToXpub(
              this._cosigners[index],
              this._cosignersCustomPaths[index] || this._derivationPath,
              this._cosignersPassphrases[index],
            ),
          );
          let fingerprint: string;
          let mnemonic = this._cosigners[index];
          const passphrase = this._cosignersPassphrases[index];
          if (mnemonic.startsWith(ELECTRUM_SEED_PREFIX)) {
            mnemonic = mnemonic.replace(ELECTRUM_SEED_PREFIX, '');
            const seed = MultisigHDWallet.convertElectrumMnemonicToSeed(mnemonic, passphrase);
            fingerprint = MultisigHDWallet.seedToFingerprint(seed);
          } else {
            fingerprint = MultisigHDWallet.mnemonicToFingerprint(mnemonic, this._cosignersPassphrases[index]);
          }

          ret += fingerprint + ': ' + xpub + '\n';
        } else {
          ret += 'seed: ' + this._cosigners[index];
          if (this._cosignersPassphrases[index]) ret += ' - ' + this._cosignersPassphrases[index];
          ret += '\n# warning! sensitive information, do not disclose ^^^ \n';
        }
      }

      ret += '\n';
    }

    return ret;
  }

  setSecret(secret: string) {
    if (secret.toUpperCase().startsWith('UR:BYTES')) {
      const decoded = decodeUR([secret]) as string;
      const b = hexToUint8Array(decoded);
      secret = uint8ArrayToString(b);
    }

    // is it Coldcard json file?
    let json;
    try {
      json = JSON.parse(secret);
    } catch (_) {}
    if (json && json.xfp && json.p2wsh_deriv && json.p2wsh) {
      this.addCosigner(json.p2wsh, json.xfp); // technically we dont need deriv (json.p2wsh_deriv), since cosigner is already an xpub
      return this;
    }

    // is it electrum json?
    if (json && json.wallet_type && json.wallet_type !== 'standard') {
      const mofn = json.wallet_type.split('of');
      this.setM(parseInt(mofn[0].trim(), 10));
      const n = parseInt(mofn[1].trim(), 10);
      for (let c = 1; c <= n; c++) {
        const cosignerData = json['x' + c + '/'] || json['x' + c];
        if (cosignerData) {
          const derivationPath = cosignerData.derivation ? cosignerData.derivation.replace(/h/g, "'") : undefined;
          const fingerprint =
            (cosignerData.ckcc_xfp
              ? MultisigHDWallet.ckccXfp2fingerprint(cosignerData.ckcc_xfp)
              : cosignerData.root_fingerprint?.toUpperCase()) || '00000000';
          if (cosignerData.seed) {
            this.addCosigner(ELECTRUM_SEED_PREFIX + cosignerData.seed, fingerprint, derivationPath, cosignerData.passphrase);
          } else if (cosignerData.xprv && MultisigHDWallet.isXprvValid(cosignerData.xprv)) {
            this.addCosigner(cosignerData.xprv, fingerprint, derivationPath);
          } else {
            this.addCosigner(cosignerData.xpub, fingerprint, derivationPath);
          }
        }

        if (cosignerData?.xpub?.startsWith('Zpub')) this.setNativeSegwit();
        if (cosignerData?.xpub?.startsWith('Ypub')) this.setWrappedSegwit();
        if (cosignerData?.xpub?.startsWith('xpub')) this.setLegacy();
      }
    }

    // coldcard & cobo txt format:
    let customPathForCurrentCosigner: string | undefined;
    let format: string | undefined;
    for (const line of secret.split('\n')) {
      const [key, ...valueParts] = line.split(':');
      const value = valueParts.join(':');
      switch (key) {
        case 'Name':
          this.setLabel(value.trim());
          break;

        case 'Policy':
          this.setM(parseInt(value.trim().split('of')[0].trim(), 10));
          break;

        case 'Derivation':
          this.setDerivationPath(value.trim());
          break;

        case 'Format':
          format = value.trim();
          break;

        default:
          if (key && value && MultisigHDWallet.isXpubString(value.trim())) {
            const path = customPathForCurrentCosigner ?? this._derivationPath;
            this.addCosigner(value.trim(), key, path);
          } else if (key.replace('#', '').trim() === 'derivation') {
            customPathForCurrentCosigner = value.trim();
          } else if (key === 'seed') {
            const [rawSeed, passphrase] = value.split(' - ');
            const seed = rawSeed.trim();
            let fingerprint: string | undefined;
            if (seed.startsWith(ELECTRUM_SEED_PREFIX)) {
              const electrumSeed = MultisigHDWallet.convertElectrumMnemonicToSeed(seed, passphrase);
              fingerprint = MultisigHDWallet.seedToFingerprint(electrumSeed);
            }
            const path = customPathForCurrentCosigner ?? this._derivationPath;
            this.addCosigner(seed.trim(), fingerprint, path, passphrase);
          }
          break;
      }
    }

    // Format is explicit, so it wins over Derivation regardless of line order
    switch (format) {
      case MultisigHDWallet.FORMAT_P2WSH.toUpperCase():
        this.setNativeSegwit();
        break;
      case MultisigHDWallet.FORMAT_P2SH_P2WSH.toUpperCase():
      case MultisigHDWallet.FORMAT_P2SH_P2WSH_ALT.toUpperCase():
        this.setWrappedSegwit();
        break;
      case MultisigHDWallet.FORMAT_P2SH.toUpperCase():
        this.setLegacy();
        break;
    }

    // is it wallet descriptor?
    // @see https://github.com/bitcoin/bitcoin/blob/master/doc/descriptors.md
    // @see https://github.com/Fonta1n3/FullyNoded/blob/master/Docs/Wallets/Wallet-Export-Spec.md
    if (!json && secret.indexOf('sortedmulti(')) {
      // provided secret was NOT json but plain wallet descriptor text. lets mock json
      json = { descriptor: secret, label: 'Multisig vault' };
    }
    if (secret.indexOf('sortedmulti(') !== -1 && json.descriptor) {
      if (json.label) this.setLabel(json.label);
      if (json.descriptor.includes('sh(wsh(')) {
        this.setWrappedSegwit();
      } else if (json.descriptor.includes('wsh(')) {
        this.setNativeSegwit();
      } else if (json.descriptor.includes('sh(')) {
        this.setLegacy();
      }

      const s2Raw = json.descriptor.substr(json.descriptor.indexOf('sortedmulti(') + 12);
      const closingParen = s2Raw.indexOf(')');
      const s2 = closingParen !== -1 ? s2Raw.substr(0, closingParen) : s2Raw;
      const s3 = s2.split(',');
      const M = parseInt(s3[0], 10);
      const expectedN = s3.length - 1;
      const stripKeySuffix = (key: string) => {
        let xpub = key.trim();
        if (xpub.indexOf('/') !== -1) {
          xpub = xpub.substr(0, xpub.indexOf('/'));
        }
        if (xpub.indexOf(')') !== -1) {
          xpub = xpub.substr(0, xpub.indexOf(')'));
        }
        return xpub;
      };
      const resetParsedDescriptor = () => {
        this._m = 0;
        this._cosigners = [];
        this._cosignersFingerprints = [];
        this._cosignersCustomPaths = [];
        this._cosignersPassphrases = [];
      };

      if (Number.isInteger(M) && M > 0) this.setM(M);

      try {
        for (let c = 1; c < s3.length; c++) {
          const entry = s3[c].trim();
          const m = entry.match(/^\[([^\]]+)\](.+)$/);
          if (m && m.length === 3) {
            const hexFingerprint = m[1].split('/')[0];

            let path = 'm/' + m[1].split('/').slice(1).join('/').replace(/[h]/g, "'");
            if (path === 'm/') {
              // not considered valid by Bip32 lib
              path = 'm/0';
            }
            const xpub = stripKeySuffix(m[2]);

            this.addCosigner(xpub, hexFingerprint.toUpperCase(), path);
          } else if (MultisigHDWallet.isXpubString(entry)) {
            this.addCosigner(stripKeySuffix(entry), '00000000');
          } else {
            // non-standard format without '[' (e.g. Sparrow UR: fingerprint/path + xpub)
            const hexFingerprint = entry.split('/')[0];
            const indexOfXpub = ['xpub', 'ypub', 'zpub', 'Ypub', 'Zpub']
              .map(prefix => entry.indexOf(prefix))
              .find(idx => idx > hexFingerprint.length);
            if (indexOfXpub === undefined) {
              throw new Error('Could not parse cosigner in a descriptor');
            }

            const xpub = stripKeySuffix(entry.substring(indexOfXpub));
            const path = 'm' + entry.substring(hexFingerprint.length, indexOfXpub);

            this.addCosigner(xpub, hexFingerprint.toUpperCase(), path);
          }
        }

        const leftover = closingParen !== -1 ? s2Raw.substr(closingParen + 1) : '';
        if (
          !Number.isInteger(M) ||
          M <= 0 ||
          this.getN() !== expectedN ||
          M > this.getN() ||
          /\[|[xyzXYZ]pub[1-9A-HJ-NP-Za-km-z]/.test(leftover)
        ) {
          resetParsedDescriptor();
        }
      } catch (_) {
        resetParsedDescriptor();
      }
    }

    // is it caravan?
    if (json && json.network === 'mainnet' && json.quorum) {
      this.setM(+json.quorum.requiredSigners);
      if (json.name) this.setLabel(json.name);

      switch (json.addressType.toLowerCase()) {
        case MultisigHDWallet.FORMAT_P2SH:
          this.setLegacy();
          break;
        case MultisigHDWallet.FORMAT_P2SH_P2WSH:
        case MultisigHDWallet.FORMAT_P2SH_P2WSH_ALT:
          this.setWrappedSegwit();
          break;
        case MultisigHDWallet.FORMAT_P2WSH:
        default:
          this.setNativeSegwit();
          break;
      }

      for (const pk of json.extendedPublicKeys) {
        const path = MultisigHDWallet.isPathValid(json.bip32Path) ? json.bip32Path : "m/1'";
        this.addCosigner(pk.xpub, pk.xfp ?? '00000000', path);
      }
    }

    if (!this.getLabel()) this.setLabel('Multisig vault');

    return this;
  }

  _getDerivationPathByAddressWithCustomPath(address: string, customPathPrefix: string | undefined) {
    const path = customPathPrefix || this._derivationPath;
    for (let c = 0; c < this.next_free_address_index + this.gap_limit; c++) {
      if (this._getExternalAddressByIndex(c) === address) return path + '/0/' + c;
    }
    for (let c = 0; c < this.next_free_change_address_index + this.gap_limit; c++) {
      if (this._getInternalAddressByIndex(c) === address) return path + '/1/' + c;
    }

    return false;
  }

  _getWifForAddress(address: string): false {
    return false;
  }

  _getPubkeyByAddress(address: string): false | Buffer {
    throw new Error('Not applicable in multisig');
  }

  _getDerivationPathByAddress(address: string): string {
    throw new Error('Not applicable in multisig');
  }

  /**
   * Builds bip32Derivation entries (and the corresponding pubkeys) for every cosigner for a given address
   * of this wallet. Used both for inputs and for change outputs.
   */
  _getBip32DerivationsByAddress(address: string) {
    const bip32Derivation: TBip32Derivation = []; // array per each pubkey thats gona be used
    const pubkeys = [];
    for (const [cosignerIndex] of this._cosigners.entries()) {
      const path = this._getDerivationPathByAddressWithCustomPath(
        address,
        this._cosignersCustomPaths[cosignerIndex] || this._derivationPath,
      );
      // ^^ path resembles _custom path_, if provided by user during setup, otherwise default path for wallet type gona be used
      const masterFingerprint = hexToUint8Array(this._cosignersFingerprints[cosignerIndex]);

      if (!path) {
        throw new Error('Could not find derivation path for address ' + address);
      }

      const xpub = this._getXpubFromCosignerIndex(cosignerIndex);
      const hdNode0 = bip32.fromBase58(xpub);
      const splt = path.split('/');
      const internal = +splt[splt.length - 2];
      const index = +splt[splt.length - 1];
      const _node0 = hdNode0.derive(internal);
      const pubkey = _node0.derive(index).publicKey;
      pubkeys.push(pubkey);

      bip32Derivation.push({
        masterFingerprint,
        path,
        pubkey,
      });
    }

    return { bip32Derivation, pubkeys };
  }

  _addPsbtInput(psbt: Psbt, input: CoinSelectReturnInput, sequence: number, masterFingerprintBuffer?: Uint8Array) {
    if (!input.address) {
      throw new Error('Could not find address in input');
    }
    const { bip32Derivation, pubkeys } = this._getBip32DerivationsByAddress(input.address);

    if (!input.txhex) {
      throw new Error('Electrum server didnt provide txhex to properly create PSBT transaction');
    }

    if (this.isNativeSegwit()) {
      const p2wsh = bitcoin.payments.p2wsh({
        redeem: bitcoin.payments.p2ms({ m: this._m, pubkeys: MultisigHDWallet.sortBuffers(pubkeys) }),
      });
      if (!p2wsh.redeem || !p2wsh.output) {
        throw new Error('Could not create p2wsh output');
      }
      const witnessScript = p2wsh.redeem.output;

      psbt.addInput({
        hash: input.txid,
        index: input.vout,
        sequence,
        bip32Derivation,
        witnessUtxo: {
          script: p2wsh.output,
          value: BigInt(input.value),
        },
        witnessScript,
        // hw wallets now require passing the whole previous tx as Buffer, as if it was non-segwit input, to mitigate
        // some hw wallets attack vector
        nonWitnessUtxo: hexToUint8Array(input.txhex),
      });
    } else if (this.isWrappedSegwit()) {
      const p2shP2wsh = bitcoin.payments.p2sh({
        redeem: bitcoin.payments.p2wsh({
          redeem: bitcoin.payments.p2ms({ m: this._m, pubkeys: MultisigHDWallet.sortBuffers(pubkeys) }),
        }),
      });
      if (!p2shP2wsh?.redeem?.redeem?.output || !p2shP2wsh?.redeem?.output || !p2shP2wsh.output) {
        throw new Error('Could not create p2sh-p2wsh output');
      }

      const witnessScript = p2shP2wsh.redeem.redeem.output;
      const redeemScript = p2shP2wsh.redeem.output;

      psbt.addInput({
        hash: input.txid,
        index: input.vout,
        sequence,
        bip32Derivation,
        witnessUtxo: {
          script: p2shP2wsh.output,
          value: BigInt(input.value),
        },
        witnessScript,
        redeemScript,
        // hw wallets now require passing the whole previous tx as Buffer, as if it was non-segwit input, to mitigate
        // some hw wallets attack vector
        nonWitnessUtxo: hexToUint8Array(input.txhex),
      });
    } else if (this.isLegacy()) {
      const p2sh = bitcoin.payments.p2sh({
        redeem: bitcoin.payments.p2ms({ m: this._m, pubkeys: MultisigHDWallet.sortBuffers(pubkeys) }),
      });
      if (!p2sh?.redeem?.output) {
        throw new Error('Could not create p2sh output');
      }
      const redeemScript = p2sh.redeem.output;
      psbt.addInput({
        hash: input.txid,
        index: input.vout,
        sequence,
        bip32Derivation,
        redeemScript,
        nonWitnessUtxo: hexToUint8Array(input.txhex),
      });
    } else {
      throw new Error('Dont know how to add input');
    }

    return psbt;
  }

  _getOutputDataForChange(address: string): TOutputData {
    const { bip32Derivation, pubkeys } = this._getBip32DerivationsByAddress(address);

    if (this.isLegacy()) {
      const p2sh = bitcoin.payments.p2ms({ m: this._m, pubkeys: MultisigHDWallet.sortBuffers(pubkeys) });
      if (!p2sh.output) {
        throw new Error('Could not create redeemScript');
      }
      return {
        bip32Derivation,
        redeemScript: p2sh.output,
      };
    }

    if (this.isWrappedSegwit()) {
      const p2shP2wsh = bitcoin.payments.p2sh({
        redeem: bitcoin.payments.p2wsh({
          redeem: bitcoin.payments.p2ms({ m: this._m, pubkeys: MultisigHDWallet.sortBuffers(pubkeys) }),
        }),
      });
      const witnessScript = p2shP2wsh?.redeem?.redeem?.output;
      const redeemScript = p2shP2wsh?.redeem?.output;
      if (!witnessScript || !redeemScript) {
        throw new Error('Could not create redeemScript or witnessScript');
      }
      return {
        bip32Derivation,
        witnessScript,
        redeemScript,
      };
    }

    if (this.isNativeSegwit()) {
      // not needed by coldcard, apparently..?
      const p2wsh = bitcoin.payments.p2wsh({
        redeem: bitcoin.payments.p2ms({ m: this._m, pubkeys: MultisigHDWallet.sortBuffers(pubkeys) }),
      });
      const witnessScript = p2wsh?.redeem?.output;
      if (!witnessScript) {
        throw new Error('Could not create witnessScript');
      }
      return {
        bip32Derivation,
        witnessScript,
      };
    }

    throw new Error('dont know how to add change output');
  }

  howManySignaturesCanWeMake() {
    let howManyPrivKeysWeGot = 0;
    for (const cosigner of this._cosigners) {
      if (!MultisigHDWallet.isXpubString(cosigner) && !MultisigHDWallet.isXprvString(cosigner)) howManyPrivKeysWeGot++;
    }

    return howManyPrivKeysWeGot;
  }

  getChangeScriptLength(): number {
    // p2wsh is OP_0 + 32 bytes hash
    return this.isNativeSegwit() ? 34 : 25;
  }

  coinselect(
    utxos: CreateTransactionUtxo[],
    targets: CreateTransactionTarget[],
    feeRate: number,
  ): { inputs: CoinSelectReturnInput[]; outputs: CoinSelectOutput[]; fee: number } {
    const _utxos = JSON.parse(JSON.stringify(utxos)) as CreateTransactionUtxo[];

    // overriding script length for proper vbytes calculation
    for (const u of _utxos) {
      if (u.script?.length) {
        continue;
      }

      if (this.isNativeSegwit()) {
        u.script = {
          length: Math.ceil((8 + this.getM() * 74 + this.getN() * 34) / 4),
        };
      } else if (this.isWrappedSegwit()) {
        u.script = {
          length: 35 + Math.ceil((8 + this.getM() * 74 + this.getN() * 34) / 4),
        };
      } else {
        // scriptSig is: OP_0 + M signatures (push opcode + up to 73 bytes of signature with sighash byte) + pushed redeem script
        const redeemScriptLength = 3 + this.getN() * 34;
        const pushLength = redeemScriptLength > 255 ? 3 : redeemScriptLength > 75 ? 2 : 1;
        let length = 1 + this.getM() * 74 + pushLength + redeemScriptLength;
        // coinselect lib counts 1 byte for scriptSig length, but it takes 3 bytes when scriptSig is over 252 bytes
        if (length > 252) length += 2;
        u.script = { length };
      }
    }

    return super.coinselect(_utxos, targets, feeRate);
  }

  /**
   * @inheritDoc
   */
  createTransaction(
    utxos: CreateTransactionUtxo[],
    targets: CoinSelectTarget[],
    feeRate: number,
    changeAddress: string,
    sequence: number,
    skipSigning = false,
    masterFingerprint: number,
  ): CreateTransactionResult {
    if (targets.length === 0) throw new Error('No destination provided');
    if (this.howManySignaturesCanWeMake() === 0) skipSigning = true;

    const { inputs, outputs, fee } = this.coinselect(utxos, targets, feeRate);
    sequence = sequence || AbstractHDElectrumWallet.defaultRBFSequence;

    let psbt = new bitcoin.Psbt();

    let c = 0;
    inputs.forEach(input => {
      c++;
      psbt = this._addPsbtInput(psbt, input, sequence);
    });

    outputs.forEach(output => {
      // if output has no address - this is change output
      let change = false;
      let address: string | undefined = output.address;
      if (!address) {
        change = true;
        output.address = changeAddress;
        address = changeAddress;
      }

      let outputData: Parameters<typeof psbt.addOutput>[0] = {
        address,
        value: BigInt(output.value),
      };

      if (change) {
        outputData = {
          ...outputData,
          ...this._getOutputDataForChange(address),
        };
      }

      psbt.addOutput(outputData);
    });

    if (!skipSigning) {
      // deriving a seed is an expensive pbkdf2 operation, so we prepare each signing cosigner's hd root
      // only once and reuse it for every input
      const hdRoots: BIP32Interface[] = [];
      for (const [cosignerIndex, cosigner] of this._cosigners.entries()) {
        if (MultisigHDWallet.isXpubString(cosigner)) continue;
        // ok this is a mnemonic, lets try to sign
        if (hdRoots.length >= this.getM()) {
          // dont sign more than we need, otherwise there will be "Too many signatures" error
          continue;
        }
        const passphrase = this._cosignersPassphrases[cosignerIndex];
        const seed = cosigner.startsWith(ELECTRUM_SEED_PREFIX)
          ? MultisigHDWallet.convertElectrumMnemonicToSeed(cosigner, passphrase)
          : bip39.mnemonicToSeedSync(cosigner, passphrase);
        hdRoots.push(bip32.fromSeed(seed));
      }

      for (let cc = 0; cc < c; cc++) {
        for (const hdRoot of hdRoots) {
          psbt.signInputHD(cc, hdRoot);
        }
      }
    }

    let tx;
    if (!skipSigning && this.howManySignaturesCanWeMake() >= this.getM()) {
      tx = psbt.finalizeAllInputs().extractTransaction();
    }
    return { tx, inputs, outputs, fee, psbt };
  }

  static convertElectrumMnemonicToSeed(cosigner: string, passphrase?: string) {
    let seed;
    try {
      seed = mn.mnemonicToSeedSync(cosigner.replace(ELECTRUM_SEED_PREFIX, ''), electrumSegwit(passphrase));
    } catch (_) {
      try {
        seed = mn.mnemonicToSeedSync(cosigner.replace(ELECTRUM_SEED_PREFIX, ''), electrumStandart(passphrase));
      } catch (__) {
        throw new Error('Not a valid electrum mnemonic');
      }
    }
    return seed;
  }

  /**
   * @see https://github.com/bitcoin/bips/blob/master/bip-0067.mediawiki
   */
  static sortBuffers(bufArr: Uint8Array[]): Uint8Array[] {
    return bufArr.sort(compareUint8Arrays);
  }

  prepareForSerialization() {
    // deleting structures that cant be serialized
    this._nodes = {};
    this._cosignerXpubCache = {}; // no need to persist the cache
  }

  static isPathValid(path: string): boolean {
    const root = bip32.fromSeed(new Uint8Array(32));
    try {
      root.derivePath(path);
      return true;
    } catch (_) {}
    return false;
  }

  allowSend() {
    return true;
  }

  allowSignVerifyMessage() {
    return false;
  }

  allowLnurlAuth() {
    return false;
  }

  async fetchUtxo() {
    await super.fetchUtxo();
    // now we need to fetch txhash for each input as required by PSBT
    const utxos = this.getUtxo(true);
    const txhexes = await BlueElectrum.multiGetTransactionByTxid(
      utxos.map(x => x.txid),
      false,
    );

    for (const u of utxos) {
      if (txhexes[u.txid]) u.txhex = txhexes[u.txid];
    }

    this._utxo = utxos;
  }

  getID() {
    const string2hash = [...this._cosigners].sort().join(',') + ';' + [...this._cosignersFingerprints].sort().join(',');
    return uint8ArrayToHex(sha256(string2hash));
  }

  calculateFeeFromPsbt(psbt: Psbt) {
    let goesIn = 0;
    // Prefer nonWitnessUtxo per input (same as bitcoinjs-lib). A PSBT may carry both;
    // trusting witnessUtxo first let a false value hide the real fee on legacy inputs,
    // and made mixed segwit+legacy PSBTs drop legacy amounts entirely.
    // Do not throw on a mismatched witnessUtxo: getFee() is called during render without
    // a try/catch, so we just use the real amount for the fee line.
    const txInputs = psbt.txInputs; // getter clones all inputs on every access
    for (let i = 0; i < psbt.data.inputs.length; i++) {
      const inp = psbt.data.inputs[i];
      const txInput = txInputs[i];

      if (inp.nonWitnessUtxo) {
        try {
          const inputTx = bitcoin.Transaction.fromBuffer(inp.nonWitnessUtxo);
          const prevout = inputTx.outs[txInput.index];
          if (prevout && inputTx.getId() === uint8ArrayToHex(new Uint8Array(txInput.hash).reverse())) {
            goesIn += Number(prevout.value);
            continue;
          }
        } catch {
          // unparsable parent tx, fall back to witnessUtxo
        }
      }

      if (inp.witnessUtxo && inp.witnessUtxo.value) {
        goesIn += Number(inp.witnessUtxo.value);
      }
    }

    let goesOut = 0;
    for (const output of psbt.txOutputs) {
      goesOut += Number(output.value);
    }

    return goesIn - goesOut;
  }

  static _isPsbtInputFinalized(input: Psbt['data']['inputs'][number]) {
    return !!(input.finalScriptSig || input.finalScriptWitness);
  }

  /**
   * Signatures the input has towards the quorum, the same way bitcoinjs counts them when finalizing:
   * only signatures by keys from the input's multisig script
   */
  _countInputSignatures(psbt: Psbt, inputIndex: number) {
    const input = psbt.data.inputs[inputIndex];
    // finalized input has no partialSig anymore, but it means we have enough
    // He who knows that enough is enough will always have enough. Lao Tzu
    if (MultisigHDWallet._isPsbtInputFinalized(input)) return this.getM();

    let sigs = 0;
    for (const { pubkey } of input.partialSig || []) {
      try {
        if (psbt.inputHasPubkey(inputIndex, pubkey)) sigs++;
      } catch (_) {
        sigs++; // cannot verify against the script (missing or mismatched), assume the signature counts
      }
    }
    return sigs;
  }

  /**
   * Finalizes inputs that are not finalized yet, finalizing an input twice throws
   */
  static finalizeUnfinalizedInputs(psbt: Psbt) {
    for (let cc = 0; cc < psbt.inputCount; cc++) {
      if (!MultisigHDWallet._isPsbtInputFinalized(psbt.data.inputs[cc])) psbt.finalizeInput(cc);
    }
  }

  /**
   * Drops partial signatures beyond the quorum, in place. bitcoinjs refuses to finalize an input with more
   * signatures than M ("Too many signatures"), but any M valid signatures are enough, so the surplus is just removed.
   * Signatures by keys that are not in the input's script are dropped first, then ones that do not verify.
   */
  _dropSurplusSignatures(psbt: Psbt) {
    const m = this.getM();
    for (let cc = 0; cc < psbt.inputCount; cc++) {
      const input = psbt.data.inputs[cc];
      if (MultisigHDWallet._isPsbtInputFinalized(input) || !input.partialSig || input.partialSig.length <= m) continue;

      const inScript = input.partialSig.filter(({ pubkey }) => {
        try {
          return psbt.inputHasPubkey(cc, pubkey);
        } catch (_) {
          return true; // cannot verify against the script, keep it and let finalize decide
        }
      });
      const verifies = ({ pubkey }: { pubkey: Uint8Array }) => {
        try {
          return psbt.validateSignaturesOfInput(cc, (pk, msghash, sig) => ecc.verify(msghash, pk, sig), pubkey);
        } catch (_) {
          return false; // e.g. no UTXO to compute the sighash; such a signature goes after the verified ones
        }
      };
      const verified = inScript.filter(verifies);
      input.partialSig = [...verified, ...inScript.filter(sig => !verified.includes(sig))].slice(0, m);
    }
  }

  /**
   * Returns a finalized copy and leaves the passed PSBT untouched. Surplus signatures are dropped first, so an
   * over-signed PSBT finalizes too. Throws when an input cannot be finalized (missing script, missing UTXO, too few
   * signatures). Finalizing in place is not safe: bitcoinjs finalizes input by input, so a throw on a later input
   * leaves the earlier ones finalized with their `partialSig` already deleted
   */
  finalizedCopy(psbt: Psbt): Psbt {
    const copy = psbt.clone();
    this._dropSurplusSignatures(copy);
    MultisigHDWallet.finalizeUnfinalizedInputs(copy);
    return copy;
  }

  /**
   * What importing a PSBT to co-sign does with it. Never modifies the passed PSBT.
   * - Quorum already reached: a finalized copy, without adding a signature (another one would only be surplus).
   * - Below quorum and this vault holds keys: a copy with our signatures, finalized if that reaches the quorum.
   * - Below quorum and watch-only: the PSBT as it is, to review or export.
   * Finalize errors throw, so the caller alerts instead of presenting a PSBT that can never be finalized.
   */
  prepareImportedPsbt(psbt: Psbt): Psbt {
    if (this.calculateHowManySignaturesWeHaveFromPsbt(psbt) >= this.getM()) return this.finalizedCopy(psbt);
    if (!this.willCosignImportedPsbt(psbt)) return psbt;
    const copy = psbt.clone();
    this.cosignPsbt(copy);
    return copy;
  }

  /**
   * Whether prepareImportedPsbt() adds our signatures. Signing derives seeds, which is slow.
   */
  willCosignImportedPsbt(psbt: Psbt): boolean {
    return this.calculateHowManySignaturesWeHaveFromPsbt(psbt) < this.getM() && this.howManySignaturesCanWeMake() > 0;
  }

  /**
   * Number of signatures that every input has, i.e. the least signed input decides
   */
  calculateHowManySignaturesWeHaveFromPsbt(psbt: Psbt) {
    let sigsHave = Infinity;
    for (let cc = 0; cc < psbt.inputCount; cc++) {
      sigsHave = Math.min(sigsHave, this._countInputSignatures(psbt, cc));
    }

    return sigsHave === Infinity ? 0 : sigsHave;
  }

  /**
   * Tries to signs passed psbt object (by reference). If there are enough signatures - tries to finalize psbt
   * and returns Transaction (ready to extract hex)
   */
  cosignPsbt(psbt: Psbt): { tx: Transaction | false } {
    // deriving a seed is an expensive pbkdf2 operation, so we prepare each signing cosigner's hd root
    // only once and reuse it for every input
    const hdRoots: { cosignerIndex: number; hdRoot: BIP32Interface }[] = [];
    for (const [cosignerIndex, cosigner] of this._cosigners.entries()) {
      if (MultisigHDWallet.isXpubString(cosigner)) continue;

      let hdRoot;
      if (MultisigHDWallet.isXprvString(cosigner)) {
        const xprv = MultisigHDWallet.convertMultisigXprvToRegularXprv(cosigner);
        hdRoot = bip32.fromBase58(xprv);
      } else {
        const passphrase = this._cosignersPassphrases[cosignerIndex];
        const seed = cosigner.startsWith(ELECTRUM_SEED_PREFIX)
          ? MultisigHDWallet.convertElectrumMnemonicToSeed(cosigner, passphrase)
          : bip39.mnemonicToSeedSync(cosigner, passphrase);
        hdRoot = bip32.fromSeed(seed);
      }
      hdRoots.push({ cosignerIndex, hdRoot });
    }

    for (let cc = 0; cc < psbt.inputCount; cc++) {
      const input = psbt.data.inputs[cc];
      if (MultisigHDWallet._isPsbtInputFinalized(input)) continue;

      for (const { cosignerIndex, hdRoot } of hdRoots) {
        // dont sign more than we need, otherwise there will be "Too many signatures" error
        if (this._countInputSignatures(psbt, cc) >= this.getM()) break;

        try {
          psbt.signInputHD(cc, hdRoot);
        } catch (_) {} // protects agains duplicate cosignings

        if (!psbt.inputHasHDKey(cc, hdRoot)) {
          // failed signing as HD. probably bitcoinjs-lib could not match provided hdRoot's
          // fingerprint (or path?) to the ones in psbt, which is the case of stupid Electrum desktop which can
          // put bullshit paths and fingerprints in created psbt.
          // lets try to find correct priv key and sign manually.
          for (const derivation of psbt.data.inputs[cc].bip32Derivation || []) {
            // okay, here we assume that fingerprint is irrelevant, but ending of the path is somewhat correct and
            // correctly points to `/internal/index`, so we extract pubkey from our stored mnemonics+path and
            // match it to the one provided in PSBT's input, and if we have a match - we are in luck! we can sign
            // with this private key.
            const splt = derivation.path.split('/');
            const internal = +splt[splt.length - 2];
            const index = +splt[splt.length - 1];

            const path =
              hdRoot.depth === 0
                ? this.getCustomDerivationPathForCosigner(cosignerIndex + 1) + `/${internal ? 1 : 0}/${index}`
                : `${internal ? 1 : 0}/${index}`;
            // ^^^ we assume that counterparty has Zpub for specified derivation path
            // if hdRoot.depth !== 0 than this hdnode was recovered from xprv and it already has been set to root path
            const child = hdRoot.derivePath(path);
            if (child.privateKey && psbt.inputHasPubkey(cc, child.publicKey)) {
              const keyPair = ECPair.fromPrivateKey(child.privateKey);
              try {
                psbt.signInput(cc, keyPair);
              } catch (_) {}
            }
          }
        }
      }
    }

    if (this.calculateHowManySignaturesWeHaveFromPsbt(psbt) >= this.getM()) {
      // an input that arrived with more signatures than M would make finalize throw; any M of them are enough
      this._dropSurplusSignatures(psbt);
      MultisigHDWallet.finalizeUnfinalizedInputs(psbt);
      return { tx: psbt.extractTransaction() };
    }

    return { tx: false };
  }

  /**
   * Looks up xpub cosigner by index, and repalces it with seed + passphrase
   */
  replaceCosignerXpubWithSeed(externalIndex: number, mnemonic: string, passphrase?: string) {
    const index = externalIndex - 1;
    const fingerprint = this._cosignersFingerprints[index];
    if (!MultisigHDWallet.isXpubValid(this._cosigners[index])) throw new Error('This cosigner doesnt contain valid xpub');
    if (!bip39.validateMnemonic(mnemonic) && !MultisigHDWallet.isValidElectrumSeed(mnemonic))
      throw new Error('Not a valid mnemonic phrase');
    let calculatedFingerprint: string | undefined;
    if (MultisigHDWallet.isValidElectrumSeed(mnemonic)) {
      mnemonic = ELECTRUM_SEED_PREFIX + mnemonic;
      const electrumSeed = MultisigHDWallet.convertElectrumMnemonicToSeed(mnemonic, passphrase);
      calculatedFingerprint = MultisigHDWallet.seedToFingerprint(electrumSeed);
    } else {
      calculatedFingerprint = MultisigHDWallet.mnemonicToFingerprint(mnemonic, passphrase);
    }
    if (fingerprint !== calculatedFingerprint) {
      throw new Error('Fingerprint of new seed doesnt match');
    }
    this._cosigners[index] = mnemonic.trim();
    this._cosignersPassphrases[index] = passphrase || undefined;
  }

  /**
   * Looks up cosigner with seed by index, and repalces it with xpub
   */
  replaceCosignerSeedWithXpub(externalIndex: number) {
    const index = externalIndex - 1;
    const mnemonics = this._cosigners[index];
    if (!bip39.validateMnemonic(mnemonics) && !MultisigHDWallet.isValidElectrumSeed(mnemonics.replace(ELECTRUM_SEED_PREFIX, '')))
      throw new Error('This cosigner doesnt contain valid xpub mnemonic phrase');
    const passphrase = this._cosignersPassphrases[index];
    const path = this._cosignersCustomPaths[index] || this._derivationPath;
    const xpub = this.convertXpubToMultisignatureXpub(MultisigHDWallet.seedToXpub(mnemonics, path, passphrase));
    this._cosigners[index] = xpub;
    this._cosignersPassphrases[index] = undefined;
  }

  deleteCosigner(fp: string) {
    const foundIndex = this._cosignersFingerprints.indexOf(fp);
    if (foundIndex === -1) throw new Error('Cant find cosigner by fingerprint');

    this._cosignersFingerprints = this._cosignersFingerprints.filter((el, index) => {
      return index !== foundIndex;
    });

    this._cosigners = this._cosigners.filter((el, index) => {
      return index !== foundIndex;
    });

    this._cosignersCustomPaths = this._cosignersCustomPaths.filter((el, index) => {
      return index !== foundIndex;
    });

    this._cosignersPassphrases = this._cosignersPassphrases.filter((el, index) => {
      return index !== foundIndex;
    });
  }

  getFormat() {
    if (this.isNativeSegwit()) return MultisigHDWallet.FORMAT_P2WSH;
    if (this.isWrappedSegwit()) return MultisigHDWallet.FORMAT_P2SH_P2WSH;
    if (this.isLegacy()) return MultisigHDWallet.FORMAT_P2SH;

    throw new Error('This should never happen');
  }

  /**
   * @param fp {string} Exactly 8 chars of hex
   * @return {boolean}
   */
  static isFpValid(fp: string) {
    if (fp.length !== 8) return false;
    return /^[0-9A-F]{8}$/i.test(fp);
  }

  /**
   * Returns TRUE only for _multisignature_ xpubs as per SLIP-0132
   * (capital Z, capital Y, or just xpub)
   * @see https://github.com/satoshilabs/slips/blob/master/slip-0132.md
   *
   * @param xpub
   * @return {boolean}
   */
  static isXpubForMultisig(xpub: string): boolean {
    return ['xpub', 'Ypub', 'Zpub'].includes(xpub.substring(0, 4));
  }

  isSegwit() {
    return this.isNativeSegwit() || this.isWrappedSegwit();
  }
}
