import assert from 'assert';
import * as bitcoin from 'bitcoinjs-lib';
import { SPFactory } from 'silent-payments';

import { HDTaprootWallet } from '../../class/wallets/hd-taproot-wallet';
import { TaprootWallet } from '../../class/wallets/taproot-wallet';
import ecc from '../../blue_modules/noble_ecc';
import { uint8ArrayToHex } from '../../blue_modules/uint8array-extras';

const utxos = [
  {
    height: 0,
    value: 181385,
    address: 'bc1p84mlccwgz7vz2y7xp0yy98zz5h8myyjd7zdncw6dzw9cm5yglu9qm4qrjg',
    txid: 'e97f982766537c5330b50ef521bbcd8811971eb7cc9fd64bda45266136f27b82',
    vout: 0,
    wif: 'L1qB2ugfwSjM1CCuZtq4T6Ban9tAWSETpoq6NyNR9W9wNK3d5L2p',
  },
];

describe('Taproot HD (BIP86)', () => {
  it('can create', async function () {
    const mnemonic = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    const hd = new HDTaprootWallet();
    hd.setSecret(mnemonic);

    assert.strictEqual(true, hd.validateMnemonic());
    assert.strictEqual(hd.getMasterFingerprintHex(), '73C5DA0A');
    assert.strictEqual(
      'xpub6BgBgsespWvERF3LHQu6CnqdvfEvtMcQjYrcRzx53QJjSxarj2afYWcLteoGVky7D3UKDP9QyrLprQ3VCECoY49yfdDEHGCtMMj92pReUsQ',
      hd.getXpub(),
    );

    assert.strictEqual(hd._getExternalAddressByIndex(0), 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr');
    assert.strictEqual(hd._getExternalAddressByIndex(1), 'bc1p4qhjn9zdvkux4e44uhx8tc55attvtyu358kutcqkudyccelu0was9fqzwh');

    assert.strictEqual(hd._getInternalAddressByIndex(0), 'bc1p3qkhfews2uk44qtvauqyr2ttdsw7svhkl9nkm9s9c3x4ax5h60wqwruhk7');

    assert.strictEqual(hd._getExternalWIFByIndex(0), 'KyRv5iFPHG7iB5E4CqvMzH3WFJVhbfYK4VY7XAedd9Ys69mEsPLQ');
    assert.ok(hd._getInternalWIFByIndex(0) !== hd._getInternalWIFByIndex(1));

    const w = new TaprootWallet();
    w.setSecret(hd._getExternalWIFByIndex(0) as string);

    assert.strictEqual(w.getAddress(), hd._getExternalAddressByIndex(0));

    assert.ok(hd.getAllExternalAddresses().includes('bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr'));

    assert.strictEqual(hd._getDerivationPathByAddress(hd._getExternalAddressByIndex(0)), "m/86'/0'/0'/0/0");
    assert.strictEqual(hd._getDerivationPathByAddress(hd._getExternalAddressByIndex(1)), "m/86'/0'/0'/0/1");
    assert.strictEqual(hd._getDerivationPathByAddress(hd._getInternalAddressByIndex(0)), "m/86'/0'/0'/1/0");
    assert.strictEqual(hd._getDerivationPathByAddress(hd._getInternalAddressByIndex(1)), "m/86'/0'/0'/1/1");

    assert.strictEqual(hd.getMasterFingerprintHex(), '73C5DA0A');

    let u8a = hd._getPubkeyByAddress(hd._getExternalAddressByIndex(0));
    assert(u8a);
    assert.strictEqual(uint8ArrayToHex(u8a), 'cc8a4bc64d897bddc5fbc2f670f7a8ba0b386779106cf1223c6fc5d7cd6fc115');
    u8a = hd._getPubkeyByAddress(hd._getInternalAddressByIndex(0));
    assert(u8a);
    assert.strictEqual(uint8ArrayToHex(u8a), '399f1b2f4393f29a18c937859c5dd8a77350103157eb880f02e8c08214277cef');
  });

  it('can generate addresses only via zpub', function () {
    const xpub = 'xpub6BgBgsespWvERF3LHQu6CnqdvfEvtMcQjYrcRzx53QJjSxarj2afYWcLteoGVky7D3UKDP9QyrLprQ3VCECoY49yfdDEHGCtMMj92pReUsQ';
    const hd = new HDTaprootWallet();
    hd._xpub = xpub;
    assert.strictEqual(hd._getExternalAddressByIndex(0), 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr');
    assert.strictEqual(hd._getExternalAddressByIndex(1), 'bc1p4qhjn9zdvkux4e44uhx8tc55attvtyu358kutcqkudyccelu0was9fqzwh');
    assert.strictEqual(hd._getInternalAddressByIndex(0), 'bc1p3qkhfews2uk44qtvauqyr2ttdsw7svhkl9nkm9s9c3x4ax5h60wqwruhk7');
    assert.ok(hd._getInternalAddressByIndex(0) !== hd._getInternalAddressByIndex(1));

    assert.ok(hd.getAllExternalAddresses().includes('bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr'));
    assert.ok(hd.getAllExternalAddresses().includes('bc1p4qhjn9zdvkux4e44uhx8tc55attvtyu358kutcqkudyccelu0was9fqzwh'));
    assert.ok(!hd.getAllExternalAddresses().includes('bc1p3qkhfews2uk44qtvauqyr2ttdsw7svhkl9nkm9s9c3x4ax5h60wqwruhk7')); // not internal
  });

  it('can generate', async () => {
    const hd = new HDTaprootWallet();
    const hashmap: Record<string, boolean> = {};
    for (let c = 0; c < 1000; c++) {
      await hd.generate();
      const secret = hd.getSecret();
      assert.strictEqual(secret.split(' ').length, 12);
      if (hashmap[secret]) {
        throw new Error('Duplicate secret generated!');
      }
      hashmap[secret] = true;
      assert.ok(secret.split(' ').length === 12 || secret.split(' ').length === 24);
    }

    const hd2 = new HDTaprootWallet();
    hd2.setSecret(hd.getSecret());
    assert.ok(hd2.validateMnemonic());
  });

  it('can make xpub', async () => {
    if (!process.env.HD_MNEMONIC_BIP84) {
      console.error('process.env.HD_MNEMONIC_BIP84 not set, skipped');
      return;
    }

    const hd = new HDTaprootWallet();
    hd.setSecret(process.env.HD_MNEMONIC_BIP84);

    assert.strictEqual(true, hd.validateMnemonic());
    assert.strictEqual(
      'xpub6D7Yb9GhEurKUHVVcpeaCRMBydwrJN3uoy2Mqt7UZXuVezdreniHwedHPGtzct3Fy7JgN6XqdJvw9svHvLHHDuh4RTDArPizwttxaHCzSCP',
      hd.getXpub(),
    );
  });

  it('can createTransaction with a correct feerate', async () => {
    if (!process.env.HD_MNEMONIC_BIP84) {
      console.error('process.env.HD_MNEMONIC_BIP84 not set, skipped');
      return;
    }
    const hd = new HDTaprootWallet();
    hd.setSecret(process.env.HD_MNEMONIC_BIP84);
    assert.ok(hd.validateMnemonic());

    const targetFeeRate = 1;
    const { tx, psbt, outputs } = hd.createTransaction(
      utxos,
      [{ address: '13HaCAB4jf7FYSZexJxoczyDDnutzZigjS' }],
      targetFeeRate,
      hd._getInternalAddressByIndex(0),
    );

    assert.strictEqual(outputs.length, 1);
    assert(tx);

    const actualFeerate = Number(psbt.getFee()) / tx.virtualSize();
    assert.strictEqual(
      Math.round(actualFeerate) >= targetFeeRate && actualFeerate <= targetFeeRate + 1,
      true,
      `bad feerate, got ${actualFeerate}, expected at least ${targetFeeRate}; fee: ${psbt.getFee()}; virsualSize: ${tx.virtualSize()} vbytes; ${tx.toHex()}`,
    );

    // txid: 7a84a51cfd06db19037526ab60eb0f55fa6c9f4ff87bdfc5ec174e3375e38f0d
    assert.strictEqual(
      tx.toHex(),
      '02000000000101827bf236612645da4bd69fccb71e971188cdbb21f50eb530537c536627987fe90000000000000000800123c40200000000001976a91419129d53e6319baf19dba059bead166df90ab8f588ac0140bbf80293348710449dc44af7d9c31afb3935cce96687b29a0bab1e3dd344c1a604f5e7ee10586486940334c7b64bbbc034721275da3086822f2b1e987a79431500000000',
    );
  });

  it('can createTransaction with a correct feerate 2', async () => {
    if (!process.env.HD_MNEMONIC_BIP84) {
      console.error('process.env.HD_MNEMONIC_BIP84 not set, skipped');
      return;
    }
    const hd = new HDTaprootWallet();
    hd.setSecret(process.env.HD_MNEMONIC_BIP84);
    assert.ok(hd.validateMnemonic());

    const targetFeeRate = 10;
    const { tx, psbt, outputs } = hd.createTransaction(
      utxos,
      [
        { address: 'bc1pgrhjjw52p6a03v635f7cnl6ttvuz9f34ujhaefm6xqtscd3m473szkl92g', value: 10000 },
        { address: 'bc1pm6lqlel3qxefsx0v39nshtghasvvp6ghn3e5hd5q280j5m9h7csqrkzssu', value: 10000 },
        { address: 'bc1ptestlpef53v6vyku3f9rk0ve2mek2fdwnd9k6q3mnyn6vs9nqlsqqnejxf', value: 10000 },
      ],
      targetFeeRate,
      hd._getInternalAddressByIndex(0),
    );

    assert.strictEqual(outputs.length, 4);
    assert(tx);

    const actualFeerate = Number(psbt.getFee()) / tx.virtualSize();
    assert.strictEqual(
      Math.round(actualFeerate) >= targetFeeRate && actualFeerate <= targetFeeRate + 1,
      true,
      `bad feerate, got ${actualFeerate}, expected at least ${targetFeeRate}; fee: ${psbt.getFee()}; virsualSize: ${tx.virtualSize()} vbytes; ${tx.toHex()}`,
    );
  });

  it('pays requested feerate when there is a p2tr change output', () => {
    const hd = new HDTaprootWallet();
    hd.setSecret('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
    assert.ok(hd.validateMnemonic());

    const address = hd._getExternalAddressByIndex(0);
    const txid = 'e97f982766537c5330b50ef521bbcd8811971eb7cc9fd64bda45266136f27b82';
    const ownUtxos = [
      { height: 0, value: 100000, address, txid, vout: 0 },
      { height: 0, value: 100000, address, txid, vout: 1 },
    ];

    const { tx, fee, outputs } = hd.createTransaction(
      ownUtxos,
      [{ address: 'bc1pgrhjjw52p6a03v635f7cnl6ttvuz9f34ujhaefm6xqtscd3m473szkl92g', value: 150000 }],
      1,
      hd._getInternalAddressByIndex(0),
    );

    assert.strictEqual(outputs.length, 2);
    assert(tx);
    const vsize = tx.virtualSize();
    assert.ok(fee >= vsize, `fee ${fee} is below 1 sat/vbyte for ${vsize} vbytes`);
    assert.ok(fee <= vsize + 4, `fee ${fee} overpays for ${vsize} vbytes`);
  });

  it('can send to a silent payment address so that receiver can detect it', () => {
    const SilentPayment = SPFactory(ecc);
    const receiverSeed = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
    const hd = new HDTaprootWallet();
    hd.setSecret('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');

    const ownUtxos = [0, 1, 2, 3].map(index => ({
      value: 10000,
      address: hd._getExternalAddressByIndex(index),
      txid: 'e97f982766537c5330b50ef521bbcd8811971eb7cc9fd64bda45266136f27b82',
      vout: index,
      wif: hd._getExternalWIFByIndex(index),
    }));

    // each utxo on its own (keys of both parities), then all of them in a single tx
    for (const spend of [...ownUtxos.map(u => [u]), ownUtxos]) {
      const { tx } = hd.createTransaction(
        spend,
        [{ address: SilentPayment.seedToCode(receiverSeed).address, value: spend.length * 10000 - 2000 }],
        1,
        hd._getInternalAddressByIndex(0),
      );
      assert(tx);
      assert.strictEqual(tx.ins.length, spend.length);

      const prevoutScripts = tx.ins.map(input => bitcoin.address.toOutputScript(ownUtxos[input.index].address));
      const tweak = SilentPayment.computeTweakForTx(tx, prevoutScripts);
      assert(tweak);
      assert.strictEqual(SilentPayment.detectOurUtxos(tx, receiverSeed, uint8ArrayToHex(tweak)).length, 1);
    }
  });

  it('can spend coins received to a BIP47 joint address', () => {
    const hd = new HDTaprootWallet();
    hd.setSecret('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
    const payer = 'PM8TJi1RuCrgSHTzGMoayUf8xUW6zYBGXBPSWwTiMhMMwqto7G6NA4z9pN5Kn8Pbhryo2eaHMFRRcidCGdB3VCDXJD4DdPD2ZyG3ScLMEvtStAetvPMo';
    hd._receive_payment_codes = [payer];
    const address = hd._getBIP47AddressReceive(payer, 3); // a key with odd y, the harder one to sign for
    assert.ok(address.startsWith('bc1p'));

    const { tx } = hd.createTransaction(
      [{ value: 100000, address, txid: 'e97f982766537c5330b50ef521bbcd8811971eb7cc9fd64bda45266136f27b82', vout: 0 }],
      [{ address: 'bc1pgrhjjw52p6a03v635f7cnl6ttvuz9f34ujhaefm6xqtscd3m473szkl92g' }],
      1,
      hd._getInternalAddressByIndex(0),
    );

    assert(tx);
    // the signature is the one the joint address asks for
    const script = bitcoin.address.toOutputScript(address);
    const hash = tx.hashForWitnessV1(0, [script], [100000n], bitcoin.Transaction.SIGHASH_DEFAULT);
    assert.ok(ecc.verifySchnorr?.(hash, script.subarray(2), tx.ins[0].witness[0]));
  });
});
