import * as bitcoin from 'bitcoinjs-lib';
import { combineErrorMessage, psbtHasMissingMasterFingerprint } from '../../screen/send/psbtWithHardwareWallet';

const pubkey = Buffer.from('0358e1db384dc3e0a8aea11ee41ed993b4567b297401fbccdbe754002cb2714f1f', 'hex');

function makePsbt(masterFingerprintHex: string): bitcoin.Psbt {
  const psbt = new bitcoin.Psbt();
  psbt.addInput({
    hash: '7f3b9e032a84413d7a5027b0d020f8acf80ad28f68b5bce8fa8ac357248c5b80',
    index: 0,
    bip32Derivation: [{ masterFingerprint: Buffer.from(masterFingerprintHex, 'hex'), path: "m/84'/0'/0'/0/0", pubkey }],
    witnessUtxo: { script: bitcoin.payments.p2wpkh({ pubkey }).output!, value: 20000n },
  });
  psbt.addOutput({ address: 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu', value: 5000n });
  psbt.addOutput({ address: 'bc1quuafy8htjjj263cvpj7md84magzmc8svmh8lrm', value: 14900n });
  return psbt;
}

describe('psbtWithHardwareWallet combine error message', () => {
  it('rewrites "Not finalized" when the PSBT inputs carry a 00000000 fingerprint', () => {
    const msg = combineErrorMessage(new Error('Not finalized'), makePsbt('00000000'));
    expect(msg).not.toBe('Not finalized');
    expect(msg.toLowerCase()).toContain('fingerprint');
  });

  it('leaves "Not finalized" untouched when the PSBT has a real fingerprint', () => {
    expect(combineErrorMessage(new Error('Not finalized'), makePsbt('8cce63f8'))).toBe('Not finalized');
  });

  it('leaves other errors untouched even when the PSBT fingerprint is 00000000', () => {
    const other = 'Combine: One of the Psbts does not have the same transaction';
    expect(combineErrorMessage(new Error(other), makePsbt('00000000'))).toBe(other);
  });

  it('still flags a 00000000 PSBT after the wallet fingerprint is edited (PSBT bytes are unchanged)', () => {
    // Editing the fingerprint in wallet settings does not rewrite the already-created PSBT,
    // so a retried unsigned return must still get the actionable message.
    expect(combineErrorMessage(new Error('Not finalized'), makePsbt('00000000'))).not.toBe('Not finalized');
  });

  it('does not flag a PSBT the signer already added a signature to', () => {
    const psbt = makePsbt('00000000');
    // minimal valid DER signature + sighash byte, just to satisfy bip174's partialSig shape check
    const signature = Uint8Array.from([0x30, 0x06, 0x02, 0x01, 0x01, 0x02, 0x01, 0x01, 0x01]);
    psbt.updateInput(0, { partialSig: [{ pubkey: Uint8Array.from(pubkey), signature }] });
    expect(psbtHasMissingMasterFingerprint(psbt)).toBe(false);
    expect(combineErrorMessage(new Error('Not finalized'), psbt)).toBe('Not finalized');
  });
});
