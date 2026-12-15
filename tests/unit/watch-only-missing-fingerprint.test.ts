import * as bitcoin from 'bitcoinjs-lib';
import { WatchOnlyWallet } from '../../class/wallets/watch-only-wallet';
import loc from '../../loc';

const message = loc.wallets.missing_fingerprint_for_hardware_wallet;
const zpub = 'zpub6rjLjQVqVnj7crz9E4QWj4WgczmEseJq22u2B6k2HZr6NE2PQx3ZYg8BnbjN9kCfHymSeMd2EpwpM5iiz5Nrb3TzvddxW2RMcE3VXdVaXHk';
const taprootXpub = 'xpub6C85eQDGy5NKEqCPnrnf4QcvxQCzRiTZFTa6YfuDU1hSQGWQHf6QBHogKXaS8hUhtvk6ND4btTdiWic26UKrk1pWrU4CQGrQoGxd6DP33Sw';
const target = [{ address: 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu', value: 5000 }];

function watchOnly(secret: string): WatchOnlyWallet {
  const w = new WatchOnlyWallet();
  w.setSecret(secret);
  w.init();
  return w;
}

function unsignedPsbt(w: WatchOnlyWallet, txidByte = '11'): bitcoin.Psbt {
  const utxos = [{ value: 20000, address: w._getExternalAddressByIndex(0), vout: 0, txid: txidByte.repeat(32) }];
  return w.createTransaction(utxos, target, 1, w._getInternalAddressByIndex(0)).psbt;
}

// what combinePsbt throws when the signer returns the PSBT without signatures
function combineError(w: WatchOnlyWallet, psbt: bitcoin.Psbt): unknown {
  try {
    w.combinePsbt(psbt, psbt.toBase64());
  } catch (e) {
    return e;
  }
  throw new Error('combinePsbt did not throw');
}

describe('WatchOnlyWallet missing master fingerprint', () => {
  it('explains "Not finalized" for an unsigned PSBT from a bare zpub', () => {
    const w = watchOnly(zpub);
    const psbt = unsignedPsbt(w);
    const err = combineError(w, psbt);
    expect((err as Error).message).toBe('Not finalized');
    expect(WatchOnlyWallet.combineErrorMessage(err, psbt)).toBe(message);
  });

  it('keeps explaining an old PSBT after the fingerprint is set, while new PSBTs carry it', () => {
    const w = watchOnly(zpub);
    const oldPsbt = unsignedPsbt(w);
    w.setMasterFingerprintFromHex('8cce63f8');

    expect(WatchOnlyWallet.combineErrorMessage(combineError(w, oldPsbt), oldPsbt)).toBe(message);

    const newPsbt = unsignedPsbt(w);
    expect(WatchOnlyWallet.combineErrorMessage(combineError(w, newPsbt), newPsbt)).toBe('Not finalized');
  });

  it('handles taproot derivations', () => {
    const bare = watchOnly(`tr([00000000/86'/0'/0']${taprootXpub})`);
    const bareTaprootPsbt = unsignedPsbt(bare);
    expect(bareTaprootPsbt.data.inputs[0].tapBip32Derivation?.length).toBe(1);
    expect(WatchOnlyWallet.psbtHasMissingMasterFingerprint(bareTaprootPsbt)).toBe(true);

    const withFingerprint = watchOnly(`tr([97311f91/86'/0'/0']${taprootXpub})`);
    expect(WatchOnlyWallet.psbtHasMissingMasterFingerprint(unsignedPsbt(withFingerprint))).toBe(false);
  });

  it('leaves other errors unchanged', () => {
    const psbt = unsignedPsbt(watchOnly(zpub));
    const other = 'Combine: One of the Psbts does not have the same transaction';
    expect(WatchOnlyWallet.combineErrorMessage(new Error(other), psbt)).toBe(other);
    expect(WatchOnlyWallet.combineErrorMessage(new Error('Not finalized'), undefined)).toBe('Not finalized');
  });

  it('does not flag a PSBT with a signature, a real fingerprint on any input, or no derivations', () => {
    const signed = unsignedPsbt(watchOnly(zpub));
    const pubkey = signed.data.inputs[0].bip32Derivation![0].pubkey;
    // smallest DER signature + sighash byte that bip174 accepts
    const signature = Uint8Array.from([0x30, 0x06, 0x02, 0x01, 0x01, 0x02, 0x01, 0x01, 0x01]);
    signed.updateInput(0, { partialSig: [{ pubkey, signature }] });
    expect(WatchOnlyWallet.psbtHasMissingMasterFingerprint(signed)).toBe(false);

    const mixed = unsignedPsbt(watchOnly(zpub));
    const real = unsignedPsbt(watchOnly(`[8cce63f8/84'/0'/0']${zpub}`), '22');
    mixed.addInput({ hash: real.txInputs[0].hash, index: real.txInputs[0].index, ...real.data.inputs[0] });
    expect(WatchOnlyWallet.psbtHasMissingMasterFingerprint(mixed)).toBe(false);

    const noDerivations = new bitcoin.Psbt();
    noDerivations.addInput({ hash: '33'.repeat(32), index: 0 });
    expect(WatchOnlyWallet.psbtHasMissingMasterFingerprint(noDerivations)).toBe(false);
    expect(WatchOnlyWallet.psbtHasMissingMasterFingerprint(new bitcoin.Psbt())).toBe(false);
  });
});
