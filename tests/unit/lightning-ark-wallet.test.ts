import assert from 'assert';

import { ArkAddress } from '@arkade-os/sdk';
import bolt11 from 'bolt11';
import { sha256 } from '@noble/hashes/sha256';
import { ArkRealmSchemas, ARK_REALM_SCHEMA_VERSION } from '@arkade-os/sdk/repositories/realm';

import { LightningArkWallet, __testing__ as walletTesting } from '../../class/wallets/lightning-ark-wallet.ts';
import { hexToUint8Array } from '../../blue_modules/uint8array-extras/index';
import { resetArkadeTestState } from '../helpers/arkadeMocks';
import Lnurl from '../../class/lnurl';
import { SENDER, storedChainSwap, storedReceive, storedSend } from '../helpers/strandedSend';

const TEST_MNEMONIC = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

beforeEach(() => {
  resetArkadeTestState();
});

describe('LightningArkWallet — pure', () => {
  describe('isAddressValid', () => {
    const w = new LightningArkWallet();

    it('accepts known valid Ark addresses', () => {
      assert.ok(
        w.isAddressValid(
          'ark1qq4hfssprtcgnjzf8qlw2f78yvjau5kldfugg29k34y7j96q2w4t5z8sz5n95k570z5r004szc9h2q3qprkzdd5zveujdpx24srcrqg8hf6j4v',
        ),
      );
      assert.ok(
        w.isAddressValid(
          'ark1qqellv77udfmr20tun8dvju5vgudpf9vxe8jwhthrkn26fz96pawqfdy8nk05rsmrf8h94j26905e7n6sng8y059z8ykn2j5xcuw4xt8ngt9rw',
        ),
      );
      assert.ok(
        w.isAddressValid(
          'ark1qq4hfssprtcgnjzf8qlw2f78yvjau5kldfugg29k34y7j96q2w4t4sedhdvfcgaky2qk2p55wj4ut38v9tnpuvjr8ee8hv6htp23pzjpwx5esw',
        ),
      );
    });

    it('rejects truncated, malformed, or non-ark addresses', () => {
      assert.ok(
        !w.isAddressValid(
          'ark1qqellv77udfmr20tun8dvju5vgudpf9vxe8jwhthrkn26fz96pawqfdy8nk05rsmrf8h94j26905e7n6sng8y059z8ykn2j5xcuw4xt8ngt9r',
        ),
        'truncated bech32m -> reject',
      );
      assert.ok(
        !w.isAddressValid(
          'ark1qqellv77udfmr20tun8dvju5vgudpf9vxe8jwhthrkn26fz96pawqfdy8nk05rsmrf8h94j26905e7n6sng8y059z8ykn2j5xcuw4xt8ngt9',
        ),
      );
      assert.ok(!w.isAddressValid('ark1sfhshhehehwer'), 'gibberish ark1 -> reject');
      assert.ok(!w.isAddressValid('test'), 'plain text -> reject');
      assert.ok(!w.isAddressValid('bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh'), 'bech32 BTC address -> reject');
      assert.ok(!w.isAddressValid(''), 'empty -> reject');
    });
  });

  describe('decodeInvoice', () => {
    const w = new LightningArkWallet();
    const invoice =
      'lnbc20n1p59n9nkpp58s49flel3cz5u3lrve8qeqzxljxmu0gja06elfcgwrx2e9nq959ssp5z7ytwq0rm6yq8evn2kteduj6a0rs4svn3sfwvg92a29f8l022jjqxq9z0rgqnp4qvyndeaqzman7h898jxm98dzkm0mlrsx36s93smrur7h0azyyuxc5rzjq25carzepgd4vqsyn44jrk85ezrpju92xyrk9apw4cdjh6yrwt5jgqqqqrt49lmtcqqqqqqqqqqq86qq9qrzjqwghf7zxvfkxq5a6sr65g0gdkv768p83mhsnt0msszapamzx2qvuxqqqqrt49lmtcqqqqqqqqqqq86qq9qcqzpgdq023mk7gryv9uhxgq9qyyssqy4mv8te3l6mrc7qf4pksh4m4z76jz7s2qrwxd7q2s22ghnanqt33e9p0nahz9fr32g00vn2vhc9rrhpvtr54s40tle25tyyvp59sdpsqty30rp';

    it('extracts amount, description, payment hash, expiry, and routing fields', () => {
      const decoded = w.decodeInvoice(invoice);
      assert.strictEqual(decoded.num_satoshis, 2);
      assert.strictEqual(decoded.num_millisatoshis, 2000);
      assert.strictEqual(decoded.timestamp, 1750701686);
      assert.strictEqual(decoded.expiry, 2592000);
      assert.strictEqual(decoded.description, 'Two days ');
      assert.strictEqual(decoded.payment_hash, '3c2a54ff3f8e054e47e3664e0c8046fc8dbe3d12ebf59fa70870ccac96602d0b');
      assert.strictEqual(decoded.destination, '030936e7a016fb3f5ce53c8db29da2b6dfbf8e068ea058c363e0fd77f444270d8a');
      assert.strictEqual(decoded.fallback_addr, '');
      assert.strictEqual(decoded.description_hash, '');
      assert.strictEqual(decoded.cltv_expiry, '40');
      assert.strictEqual(decoded.route_hints.length, 0);
    });
  });

  describe('isInvoiceExpired', () => {
    const w = new LightningArkWallet();
    // Real BOLT11 with timestamp 1761137387, expiry 86400 (1 day) → expired now.
    const invoice =
      'lnbc6670n1p5jp0p9pp5jmyumdwfejjxzwhxh7wnckeugcwcpkqtf5t6dh2fzykjjh4hkatqdq6235x2grhdaexggrs09exzmtfvscqz3txqyyzzssp5ae74xvmlk5q6vxsxe3sqm90w2x4x0ekejt7qp9ca5zzhu83ru8hq9qxpqysgql4dexpmwacw98va6v6smww69a3w6hs5ng0573v8skyhlj7lylt8r65jm5zqaa7hzx3vlrs2fr3h0rtqjw7x94xprdwqy6rr9ff5pnxsppnpr5q';

    it('flags an old invoice as expired against the current clock', () => {
      assert.strictEqual(w.isInvoiceExpired(invoice), true);
    });

    it('treats the invoice as fresh if "now" is set to a moment before expiry', () => {
      // 1763752997 < timestamp (1761137387) + expiry (86400 * 30=2592000) wait, this BOLT11
      // actually has expiry=2592000 (30 days). Pinning: 1763752997 falls inside the
      // 30-day window, so the invoice has not expired yet.
      assert.strictEqual(w.isInvoiceExpired(invoice, 1763752997), false);
    });
  });
});

describe('LightningArkWallet — getTransactions mapping', () => {
  let w: LightningArkWallet;

  beforeEach(() => {
    w = new LightningArkWallet();
    w.setSecret('arkade://' + TEST_MNEMONIC);
  });

  it('returns an empty list when there is no history', () => {
    assert.deepStrictEqual(w.getTransactions(), []);
  });

  it('maps a pending boarding UTXO as a "Pending refill" bitcoind_tx row', () => {
    (w as any)._boardingUtxos = [{ txid: 'boardtx', vout: 0, value: 50000, status: { block_time: 1700005000 } }];

    const txs = w.getTransactions();
    assert.strictEqual(txs.length, 1);
    assert.strictEqual(txs[0].type, 'bitcoind_tx');
    assert.strictEqual(txs[0].description, 'Pending refill');
    assert.strictEqual(txs[0].value, 50000);
    assert.strictEqual(txs[0].timestamp, 1700005000);
    assert.strictEqual(txs[0].txid, 'boarding-utxo-boardtx:0');
    // No invoice payload → TransactionListItem keeps refills on the on-chain
    // TransactionStatus detail (the counterpart to the enrichment assertions above).
    assert.strictEqual(txs[0].payment_request, undefined);
  });

  it('falls back to "now" when the boarding UTXO has no block_time yet', () => {
    (w as any)._boardingUtxos = [{ txid: 'pendingboard', vout: 1, value: 100, status: {} }];
    const before = Math.floor(Date.now() / 1000);
    const tx = w.getTransactions()[0];
    const after = Math.floor(Date.now() / 1000);
    assert.ok(tx.timestamp! >= before && tx.timestamp! <= after, 'timestamp falls within now ± 1s');
  });

  it('maps a settled boarding history record as a "Refill" bitcoind_tx row', () => {
    (w as any)._transactionsHistory = [
      {
        key: { boardingTxid: 'abc', commitmentTxid: '', arkTxid: '' },
        type: 'RECEIVED',
        settled: true,
        amount: 100000,
        createdAt: 1700006000_000, // SDK uses ms; mapper divides by 1000
      },
    ];

    const txs = w.getTransactions();
    assert.strictEqual(txs.length, 1);
    assert.strictEqual(txs[0].description, 'Refill');
    assert.strictEqual(txs[0].value, 100000);
    assert.strictEqual(txs[0].timestamp, 1700006000);
    assert.strictEqual(txs[0].txid, 'boarding-abc');
    assert.strictEqual(txs[0].payment_request, undefined);
  });

  it('skips unsettled boarding history records (only completed refills surface)', () => {
    (w as any)._transactionsHistory = [
      {
        key: { boardingTxid: 'pending', commitmentTxid: '', arkTxid: '' },
        type: 'RECEIVED',
        settled: false,
        amount: 5000,
        createdAt: 1700007000_000,
      },
    ];
    assert.deepStrictEqual(w.getTransactions(), []);
  });

  it('skips non-RECEIVED boarding history records (e.g. SENT, FORFEITED)', () => {
    (w as any)._transactionsHistory = [
      {
        key: { boardingTxid: 'sent', commitmentTxid: '', arkTxid: '' },
        type: 'SENT',
        settled: true,
        amount: 5000,
        createdAt: 1700007000_000,
      },
    ];
    assert.deepStrictEqual(w.getTransactions(), []);
  });

  it('does not list a refill as both settled "Refill" and "Pending refill" when the feeds overlap', () => {
    // During the settlement transition the boarding UTXO can still be in
    // getBoardingUtxos() for a beat after the settled history entry appears.
    // The settled "Refill" (pass 1) must win; the pending row for the same
    // boarding txid is suppressed so the refill is never double-listed.
    (w as any)._transactionsHistory = [
      {
        key: { boardingTxid: 'dup', commitmentTxid: '', arkTxid: '' },
        type: 'RECEIVED',
        settled: true,
        amount: 100000,
        createdAt: 1700009000_000,
      },
    ];
    (w as any)._boardingUtxos = [{ txid: 'dup', vout: 0, value: 100000, status: { block_time: 1700009000 } }];

    const txs = w.getTransactions();
    assert.strictEqual(txs.length, 1, 'only the settled refill row survives');
    assert.strictEqual(txs[0].txid, 'boarding-dup');
    assert.strictEqual(txs[0].description, 'Refill');
  });

  it('maps a native Ark RECEIVED entry (no boardingTxid) as a positive bitcoind_tx row', () => {
    (w as any)._transactionsHistory = [
      {
        key: { boardingTxid: '', commitmentTxid: '', arkTxid: 'arkrx1' },
        type: 'RECEIVED',
        settled: true,
        amount: 7777,
        createdAt: 1700008000_000,
      },
    ];
    const txs = w.getTransactions();
    assert.strictEqual(txs.length, 1);
    assert.strictEqual(txs[0].type, 'bitcoind_tx');
    assert.strictEqual(txs[0].description, 'Received');
    assert.strictEqual(txs[0].value, 7777);
    assert.strictEqual(txs[0].timestamp, 1700008000);
    assert.strictEqual(txs[0].txid, 'ark-arkrx1');
  });

  it('maps a native Ark SENT entry (no boardingTxid) as a negative bitcoind_tx row', () => {
    (w as any)._transactionsHistory = [
      {
        key: { boardingTxid: '', commitmentTxid: '', arkTxid: 'arktx2' },
        type: 'SENT',
        settled: true,
        amount: 4321, // SDK reports magnitude; mapper signs from `type`
        createdAt: 1700009000_000,
      },
    ];
    const txs = w.getTransactions();
    assert.strictEqual(txs.length, 1);
    assert.strictEqual(txs[0].description, 'Sent');
    assert.strictEqual(txs[0].value, -4321);
    assert.strictEqual(txs[0].timestamp, 1700009000);
    assert.strictEqual(txs[0].txid, 'ark-arktx2');
  });

  it('falls back to commitmentTxid when arkTxid is missing', () => {
    (w as any)._transactionsHistory = [
      {
        key: { boardingTxid: '', commitmentTxid: 'commit-only', arkTxid: '' },
        type: 'RECEIVED',
        settled: true,
        amount: 100,
        createdAt: 1700009500_000,
      },
    ];
    assert.strictEqual(w.getTransactions()[0].txid, 'ark-commit-only');
  });
});

describe('LightningArkWallet — Realm schema integration', () => {
  it('opens the Ark schemas', () => {
    const arkNames = ArkRealmSchemas.map((s: any) => s.name);

    assert.ok(arkNames.includes('ArkVtxo'), 'Ark schema list missing ArkVtxo');
    assert.ok(arkNames.includes('ArkUtxo'), 'Ark schema list missing ArkUtxo');
    assert.ok(arkNames.includes('ArkContract'), 'Ark schema list missing ArkContract');
    assert.ok(arkNames.includes('ArkWalletState'), 'Ark schema list missing ArkWalletState');
    assert.ok(arkNames.includes('ArkTransaction'), 'Ark schema list missing ArkTransaction');

    assert.strictEqual(typeof ARK_REALM_SCHEMA_VERSION, 'number');
    assert.ok(ARK_REALM_SCHEMA_VERSION >= 1, 'schemaVersion must be a positive integer');
  });
});

describe('LightningArkWallet — serialization', () => {
  it('saveToDisk-style Object.assign({}, wallet) skips the runtime SDK wallet', () => {
    // The constructor installs the runtime SDK field as non-enumerable so
    // saveToDisk can't try to serialise a half-built SDK graph through
    // JSON.stringify, and the wallet stays initialised across saves.
    const w = new LightningArkWallet();
    w.setSecret('arkade://' + TEST_MNEMONIC);
    (w as any)._wallet = { fake: 'wallet' };

    // Touch the namespace cache so we can assert it stays non-enumerable too.
    w.getNamespace();

    const cloned = Object.assign({}, w) as unknown as Record<string, unknown>;
    assert.ok(!('_wallet' in cloned), '_wallet must not be enumerable');
    assert.ok(!('_namespaceCache' in cloned), '_namespaceCache must not be enumerable');

    // The value is still present on the instance itself.
    assert.deepStrictEqual((w as any)._wallet, { fake: 'wallet' });
  });

  it('drops legacy Boltz keys from a wallet restored from an old blob', () => {
    const blob = {
      type: LightningArkWallet.type,
      secret: 'arkade://' + TEST_MNEMONIC,
      _swapHistory: [{ id: 'old' }],
      _limitMin: 333,
      _limitMax: 1000000,
      _feePercentage: 0.5,
      _submarineFeePercentage: 0.1,
      _submarineMinerFees: 21,
      _feesLoaded: true,
    };
    const restored = LightningArkWallet.fromJson(JSON.stringify(blob)) as unknown as LightningArkWallet;

    restored.prepareForSerialization();

    const saved = JSON.parse(JSON.stringify(Object.assign({}, restored)));
    for (const key of Object.keys(blob).filter(k => k.startsWith('_'))) {
      assert.ok(!(key in saved), `${key} must not be saved again`);
    }
    assert.strictEqual(saved.secret, blob.secret, 'the secret survives');
  });

  it('getNamespace requires a secret', () => {
    const w = new LightningArkWallet();
    assert.throws(() => w.getNamespace(), /No secret provided/);
  });

  it('getNamespace memoizes per secret and self-invalidates on secret change', () => {
    const w = new LightningArkWallet();
    w.setSecret('arkade://' + TEST_MNEMONIC);

    const first = w.getNamespace();
    assert.strictEqual(w.getNamespace(), first, 'second call must return cached value');

    // Spy on the hash function to confirm we don't recompute on cache hits.
    let hashCalls = 0;
    const originalHashIt = (w as any).hashIt;
    (w as any).hashIt = (s: string) => {
      hashCalls += 1;
      return originalHashIt.call(w, s);
    };
    w.getNamespace();
    assert.strictEqual(hashCalls, 0, 'cached path must skip hashIt');

    // A different secret must produce a different namespace (cache invalidates).
    w.setSecret('arkade://legal winner thank year wave sausage worth useful legal winner thank yellow');
    const second = w.getNamespace();
    assert.notStrictEqual(second, first, 'namespace must change when secret changes');
    assert.strictEqual(hashCalls, 1, 'cache miss must recompute exactly once');
  });

  it('exposes module-private caches via __testing__ for tests only', () => {
    // These caches are exposed for the deletion-vs-init race test. Pin the
    // shape so a future refactor doesn't silently drop the test surface.
    assert.ok('staticWalletCache' in walletTesting);
    assert.ok('initInFlight' in walletTesting);
    assert.ok('boardingLock' in walletTesting);
  });
});

describe('LightningArkWallet — generate', () => {
  it('refuses init without a secret', async () => {
    const w = new LightningArkWallet();
    await assert.rejects(() => (w as any).getArkAddress(), /No secret provided/);
  });
});

describe('LightningArkWallet — payments without Lightning', () => {
  const INVOICE =
    'lnbc6670n1p5jp0p9pp5jmyumdwfejjxzwhxh7wnckeugcwcpkqtf5t6dh2fzykjjh4hkatqdq6235x2grhdaexggrs09exzmtfvscqz3txqyyzzssp5ae74xvmlk5q6vxsxe3sqm90w2x4x0ekejt7qp9ca5zzhu83ru8hq9qxpqysgql4dexpmwacw98va6v6smww69a3w6hs5ng0573v8skyhlj7lylt8r65jm5zqaa7hzx3vlrs2fr3h0rtqjw7x94xprdwqy6rr9ff5pnxsppnpr5q';
  let w: LightningArkWallet;
  const fakeWallet: { send: jest.Mock } = { send: jest.fn() };

  beforeEach(() => {
    w = new LightningArkWallet();
    w.setSecret('arkade://' + TEST_MNEMONIC);
    fakeWallet.send.mockReset().mockResolvedValue(undefined);
    // Wire the wallet up as if init() had already completed.
    (w as any)._wallet = fakeWallet;
  });

  it('payInvoice routes a valid Ark address through Wallet.send', async () => {
    const arkAddress = 'ark1qq4hfssprtcgnjzf8qlw2f78yvjau5kldfugg29k34y7j96q2w4t5z8sz5n95k570z5r004szc9h2q3qprkzdd5zveujdpx24srcrqg8hf6j4v';

    await w.payInvoice(arkAddress, 12_345);

    assert.strictEqual(fakeWallet.send.mock.calls.length, 1);
    assert.deepStrictEqual(fakeWallet.send.mock.calls[0][0], {
      address: arkAddress,
      amount: 12_345,
    });
  });

  it('payInvoice refuses a BOLT11 invoice without spending anything', async () => {
    await assert.rejects(() => w.payInvoice(INVOICE), /Lightning is temporarily unavailable/);
    assert.strictEqual(fakeWallet.send.mock.calls.length, 0);
  });

});

describe('LightningArkWallet — fetchBalance (headline excludes boarding)', () => {
  // Bypass init() by injecting a fake SDK wallet. The headline balance must be
  // offchain spendable + recoverable only (SDK `total` minus `boarding.total`):
  //   - a pending/unconfirmed refill must NOT inflate the balance, and
  //   - during settlement the SDK transiently reports BOTH the boarding UTXO and
  //     the new preconfirmed VTXO, so counting `total` would double-count it.
  let w: LightningArkWallet;

  const makeBalance = (over: Record<string, any> = {}) => ({
    boarding: { confirmed: 0, unconfirmed: 0, total: 0 },
    settled: 0,
    preconfirmed: 0,
    available: 0,
    recoverable: 0,
    total: 0,
    assets: [],
    ...over,
  });

  beforeEach(() => {
    w = new LightningArkWallet();
    w.setSecret('arkade://' + TEST_MNEMONIC);
  });

  it('excludes confirmed and unconfirmed boarding from the headline balance', async () => {
    const balance = makeBalance({
      boarding: { confirmed: 50_000, unconfirmed: 20_000, total: 70_000 },
      settled: 100_000,
      available: 100_000,
      recoverable: 5_000,
      total: 175_000, // available + recoverable + boarding.total
    });
    (w as any)._wallet = {
      getBalance: jest.fn().mockResolvedValue(balance),
      getBoardingUtxos: jest.fn().mockResolvedValue([]),
    };

    await w.fetchBalance();

    // available (100_000) + recoverable (5_000); boarding (70_000) is excluded.
    assert.strictEqual(w.balance, 105_000);
  });

  it('does not double-count a refill mid-settlement (boarding UTXO + new VTXO both present)', async () => {
    // The boarding UTXO (40_000) is still reported as confirmed boarding while
    // the freshly-settled VTXO already shows up as preconfirmed. SDK `total`
    // would be 80_000; the headline must stay 40_000 (the VTXO, counted once).
    const balance = makeBalance({
      boarding: { confirmed: 40_000, unconfirmed: 0, total: 40_000 },
      preconfirmed: 40_000,
      available: 40_000,
      total: 80_000,
    });
    (w as any)._wallet = {
      getBalance: jest.fn().mockResolvedValue(balance),
      getBoardingUtxos: jest.fn().mockResolvedValue([]),
    };

    await w.fetchBalance();

    assert.strictEqual(w.balance, 40_000);
  });
});

describe('LightningArkWallet — deletion guard', () => {
  let w: LightningArkWallet;

  beforeEach(() => {
    w = new LightningArkWallet();
    w.setSecret('arkade://' + TEST_MNEMONIC);
  });

  // Rows a Boltz build left behind, read under the key their lockups were made with.
  const storeBoltzSwaps = async (...swaps: { id: string; type: string; status: string }[]) => {
    const { getArkadeRealm } = await import('../../blue_modules/arkade-adapters/realm/realmInstance');
    const realm = await getArkadeRealm(w.getNamespace());
    realm.write(() => {
      for (const swap of swaps) {
        realm.create('BoltzSwap', { id: swap.id, type: swap.type, status: swap.status, createdAt: 1, data: JSON.stringify(swap) });
      }
    });
    jest.spyOn(w, '_getIdentity').mockReturnValue({ xOnlyPublicKey: async () => hexToUint8Array(SENDER) } as any);
  };

  // Like the SDK's, the manager reports only lockups registered with it.
  const lockupHolds = (coins: number) => {
    const registered = new Set<string>();
    const getContractsWithVtxos = jest.fn(async ({ script }: { script: string[] }) =>
      script.filter(s => registered.has(s)).map(s => ({ contract: { script: s }, vtxos: Array(coins).fill({}) })),
    );
    (w as any)._wallet = {
      identity: { xOnlyPublicKey: async () => hexToUint8Array(SENDER) },
      getContractManager: async () => ({
        createContract: async ({ script }: { script: string }) => registered.add(script),
        getContractsWithVtxos,
      }),
    };
    return getContractsWithVtxos;
  };

  it('refuses deletion while a failed Boltz send still holds its sats, unless forced', async () => {
    await storeBoltzSwaps(storedSend({ status: 'invoice.failedToPay' }));
    lockupHolds(1);
    const verdict = await w.canDeleteWallet();
    assert.strictEqual(verdict.safe, false);
    assert.match(verdict.message ?? '', /1 failed Lightning payment/);
    assert.strictEqual((await w.canDeleteWallet(true)).safe, true);
  });

  it('allows deletion once a Boltz send lockup is empty, whatever its last status', async () => {
    await storeBoltzSwaps(storedSend({ status: 'swap.created' }));
    lockupHolds(0);
    assert.strictEqual((await w.canDeleteWallet()).safe, true);
  });

  it('does not let Boltz receives or chain swaps block deletion, nor go online for them', async () => {
    await storeBoltzSwaps(storedReceive({ status: 'swap.created' }), storedChainSwap({ status: 'transaction.claimed' }));
    const init = jest.spyOn(w, 'init').mockRejectedValue(new Error('Operator unreachable'));
    assert.strictEqual((await w.canDeleteWallet()).safe, true);
    assert.strictEqual(init.mock.calls.length, 0);
  });

  it('refuses deletion when a Boltz send lockup cannot be read fresh', async () => {
    await storeBoltzSwaps(storedSend());
    lockupHolds(1).mockRejectedValue(new Error('Spendable VTXO read requires an online contract sync'));
    const verdict = await w.canDeleteWallet();
    assert.strictEqual(verdict.safe, false);
    assert.match(verdict.message ?? '', /Cannot verify failed Lightning payments/);
  });
});

describe('LightningArkWallet — refill address', () => {
  it('puts the live boarding address first and still owns the earlier ones', async () => {
    const w = new LightningArkWallet();
    let boarding = 'bc1pown';
    (w as any)._wallet = { getBoardingAddress: async () => boarding };
    await w.fetchBtcAddress();
    boarding = 'bc1pdelegated';
    await w.fetchBtcAddress();
    await w.fetchBtcAddress();

    assert.deepStrictEqual(w.refill_addressess, ['bc1pdelegated', 'bc1pown']);
    assert.strictEqual(await w.getAddressAsync(), 'bc1pdelegated');
    assert.ok(w.weOwnAddress('bc1pown'));
  });
});

describe('LightningArkWallet LNURL receive', () => {
  const ARK_ADDRESS = new ArkAddress(new Uint8Array(32).fill(2), new Uint8Array(32).fill(3), 'ark').encode();
  const BOARDING_ADDRESS = 'bc1pboardingaddress';
  const DOMAIN = 'lnurl.arkade.sh';
  const PREIMAGE = 'ab'.repeat(32);
  const named = (username: string, extra: Record<string, unknown> = {}) => ({
    username,
    handle: username,
    lightningAddress: `${username}@${DOMAIN}`,
    domain: DOMAIN,
    status: 'active',
    nameless: false,
    sessionLnurl: null,
    ...extra,
  });
  const nameless = () => ({
    ...named('sid', { username: null, lightningAddress: null, nameless: true }),
    sessionLnurl: `https://${DOMAIN}/lnurl/sid`,
  });
  const makeInvoice = (timestamp = Math.floor(Date.now() / 1000)) =>
    bolt11.sign(
      bolt11.encode({
        network: { bech32: 'bc', pubKeyHash: 0, scriptHash: 5, validWitnessVersions: [0, 1] },
        satoshis: 1000,
        timestamp,
        tags: [
          { tagName: 'payment_hash', data: Buffer.from(sha256(Buffer.from(PREIMAGE, 'hex'))).toString('hex') },
          { tagName: 'description', data: 'lnurl' },
          { tagName: 'expire_time', data: 600 },
        ],
      }),
      '11'.repeat(32),
    ).paymentRequest!;

  const originalFetch = global.fetch;
  let w: LightningArkWallet;
  let send: jest.Mock;
  let server: {
    addresses: any[];
    paymentOptions: any[] | undefined;
    invoice: string;
    destination: string | undefined;
    verify: Record<string, unknown>;
    down: boolean;
    namingRefused: boolean;
    calls: { method: string; url: string; body?: any }[];
  };

  const payRequest = () => ({
    tag: 'payRequest',
    callback: 'https://lnurl.arkade.sh/lnurl/session-id/callback',
    minSendable: 1000,
    maxSendable: 100000000,
    metadata: '[["text/plain","lnurl"]]',
    commentAllowed: 10,
    paymentOptions: server.paymentOptions,
  });

  beforeEach(() => {
    server = {
      addresses: [],
      paymentOptions: [
        { id: 'arkade', type: 'arkade', minSendable: 1000, maxSendable: 200000000 },
        { id: 'offline-swap', type: 'lightning', minSendable: 500000, maxSendable: 50000000 },
      ],
      invoice: makeInvoice(),
      destination: undefined,
      verify: { status: 'OK', settled: false, preimage: null },
      down: false,
      namingRefused: false,
      calls: [],
    };
    global.fetch = jest.fn(async (input: any, init: any) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      server.calls.push({ method, url, body: init?.body && JSON.parse(init.body) });
      if (server.down) throw new TypeError('Network request failed');
      const { pathname } = new URL(url);
      let body: unknown;
      if (pathname === '/lnurl/address' && method === 'GET') body = server.addresses;
      else if (pathname === '/lnurl/address') body = JSON.parse(init.body).nameless ? nameless() : named('merry-comet');
      else if (pathname.endsWith('/arkade')) body = {};
      else if (method === 'PATCH' && server.namingRefused)
        return new Response(JSON.stringify({ error: 'no names available' }), { status: 409 });
      else if (method === 'PATCH') body = named('quiet-marlin', { sessionLnurl: `https://${DOMAIN}/lnurl/sid` });
      else if (pathname.endsWith('/callback')) {
        body = server.destination
          ? { paymentOption: 'arkade', paymentDestination: server.destination }
          : { pr: server.invoice, routes: [], verify: 'https://lnurl.arkade.sh/verify/1' };
      } else if (pathname === '/verify/1') body = { ...server.verify, pr: server.invoice };
      else body = payRequest();
      return new Response(JSON.stringify(body), { status: 200 });
    }) as any;

    w = new LightningArkWallet();
    w.setSecret('arkade://' + TEST_MNEMONIC);
    send = jest.fn(async () => 'txid');
    (w as any)._wallet = {
      identity: w._getIdentity(),
      getAddress: async () => ARK_ADDRESS,
      getBoardingAddress: async () => BOARDING_ADDRESS,
      send,
    };
    jest.spyOn(w, 'fetchTransactions').mockResolvedValue(undefined as any);
  });

  const claimPublicKey = async () => Buffer.from(await w._getIdentity().compressedPublicKey()).toString('hex');
  const claims = () => server.calls.filter(c => c.method === 'POST' && c.url.endsWith('/lnurl/address'));
  const lightningAddress = async () => (await w.getUnifiedAddress())?.lightningAddress;
  // The session LNURL a nameless claim serves, which naming keeps: the QR stays the same once a name lands
  const assertSessionLnurl = (lnurl: string | undefined) => {
    assert.match(lnurl ?? '', /^LNURL1[02-9AC-HJ-NP-Z]+$/);
    assert.match(String(Lnurl.getUrlFromLnurl(lnurl!)), new RegExp(`^https://${DOMAIN}/lnurl/[0-9a-f]{32}$`));
  };
  const binds = () => server.calls.filter(c => c.url.endsWith('/arkade'));

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('claims a receiver bound to the Arkade address and the boarding address once, names it in place, and asks for the Lightning rail', async () => {
    const first = await w.addInvoice(1000, 'coffee');
    await w.addInvoice(1000, 'tea');

    assert.strictEqual(first, server.invoice);
    const unified = await w.getUnifiedAddress();
    assert.strictEqual(unified?.lightningAddress, `quiet-marlin@${DOMAIN}`);
    assertSessionLnurl(unified?.lnurl);
    assert.strictEqual(claims().length, 1);
    assert.strictEqual(claims()[0].body.nameless, true);
    assert.strictEqual(server.calls.filter(c => c.method === 'PATCH').length, 1);
    assert.strictEqual(binds().length, 1);
    assert.ok(binds()[0].url.endsWith('/lnurl/address/sid/arkade'));
    assert.strictEqual(binds()[0].body.arkadeAddress, ARK_ADDRESS);
    assert.strictEqual(binds()[0].body.boardingAddress, BOARDING_ADDRESS);
    const callback = server.calls.find(c => c.url.includes('/callback'));
    assert.ok(callback?.url.includes('paymentOption=offline-swap'));
    assert.ok(callback?.url.includes('amount=1000000'));
  });

  it('adopts the address it already owns, re-binding it when the boarding address moved', async () => {
    const bound = { arkadeAddress: ARK_ADDRESS, claimPublicKey: await claimPublicKey(), createdAt: 0 };
    server.addresses = [named('merry-comet', { ...bound, boardingAddress: 'bc1pold' })];

    const unified = await w.getUnifiedAddress();
    assert.strictEqual(unified?.lightningAddress, `merry-comet@${DOMAIN}`);
    // named before session LNURLs existed: its QR is the .well-known one
    assert.strictEqual(Lnurl.getUrlFromLnurl(unified!.lnurl), `https://${DOMAIN}/.well-known/lnurlp/merry-comet`);
    assert.strictEqual(claims().length, 0);
    assert.strictEqual(binds().length, 1);
    assert.strictEqual(binds()[0].body.boardingAddress, BOARDING_ADDRESS);
  });

  it('names a nameless receiver from an earlier build in place instead of claiming another', async () => {
    server.addresses = [nameless()];

    assert.strictEqual(await lightningAddress(), `quiet-marlin@${DOMAIN}`);
    assert.strictEqual(claims().length, 0);
    const upgrade = server.calls.find(c => c.method === 'PATCH');
    assert.ok(upgrade?.url.includes('/lnurl/address/sid'));
    assert.deepStrictEqual(upgrade?.body, {});
  });

  it('keeps receiving, and its LNURL, without a Lightning address when the server refuses a name', async () => {
    server.namingRefused = true;
    assert.strictEqual(await w.addInvoice(1000, ''), server.invoice);
    assert.strictEqual((await w.getReceiveLimits())?.min, 500);
    const unified = await w.getUnifiedAddress();
    assert.strictEqual(unified?.lightningAddress, undefined);
    assertSessionLnurl(unified?.lnurl);
    assert.strictEqual(claims().length, 1);
  });

  it('claims once when the receive screen asks for the address and the limits together', async () => {
    await Promise.all([w.getUnifiedAddress(), w.getReceiveLimits()]);
    assert.strictEqual(claims().length, 1);
  });

  it('re-binds the address when the Arkade address rotates mid-session', async () => {
    assert.strictEqual(await lightningAddress(), `quiet-marlin@${DOMAIN}`);
    const bound = { arkadeAddress: ARK_ADDRESS, claimPublicKey: await claimPublicKey(), boardingAddress: BOARDING_ADDRESS, createdAt: 0 };
    server.addresses = [named('merry-comet', bound)];
    const rotated = new ArkAddress(new Uint8Array(32).fill(2), new Uint8Array(32).fill(4), 'ark').encode();
    (w as any)._wallet.getAddress = async () => rotated;

    assert.strictEqual(await lightningAddress(), `merry-comet@${DOMAIN}`);
    assert.strictEqual(claims().length, 1);
    assert.strictEqual(binds().length, 2);
    assert.strictEqual(binds()[1].body.arkadeAddress, rotated);
  });

  it('refuses when the server offers no Lightning rail', async () => {
    server.paymentOptions = [{ id: 'arkade', type: 'arkade' }];
    await assert.rejects(() => w.addInvoice(1000, ''), /unavailable/);
    assert.strictEqual(await w.getReceiveLimits(), null);
  });

  it('retries the claim after a failure rather than caching it', async () => {
    server.down = true;
    await assert.rejects(() => w.addInvoice(1000, ''));
    assert.strictEqual(await w.getReceiveLimits(), null);

    server.down = false;
    assert.strictEqual(await w.addInvoice(1000, ''), server.invoice);
  });

  it("reads the Lightning rail's bounds in sats", async () => {
    const limits = await w.getReceiveLimits();
    assert.strictEqual(limits?.min, 500);
    assert.strictEqual(limits?.max, 50000);
  });

  it('shows the invoice to the receive poll only, and marks it paid once verify proves it', async () => {
    const invoice = await w.addInvoice(1000, 'coffee');

    let [row] = await w.getUserInvoices();
    assert.strictEqual(row.payment_request, invoice);
    assert.strictEqual(row.ispaid, false);
    assert.strictEqual(row.amt, 1000);
    assert.strictEqual(w.isInvoiceGeneratedByWallet(invoice), true);
    assert.strictEqual(w.getTransactions().length, 0, 'history shows the VTXO, not the invoice');

    // A preimage that does not hash to the invoice is not settlement.
    server.verify = { status: 'OK', settled: true, preimage: 'cd'.repeat(32) };
    [row] = await w.getUserInvoices();
    assert.strictEqual(row.ispaid, false);

    server.verify = { status: 'OK', settled: true, preimage: PREIMAGE };
    [row] = await w.getUserInvoices();
    assert.strictEqual(row.ispaid, true);
    assert.strictEqual(row.payment_preimage, PREIMAGE);

    const asked = server.calls.length;
    await w.getUserInvoices();
    assert.strictEqual(server.calls.length, asked, 'a paid invoice is not asked about again');
  });

  it('stops asking about an expired invoice', async () => {
    await w.addInvoice(1000, '');
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 601_000);

    const asked = server.calls.length;
    const [row] = await w.getUserInvoices();
    assert.strictEqual(server.calls.length, asked);
    assert.strictEqual(row.ispaid, false);
  });

  it('saves unexpired LNURL invoices with the wallet, so a restart keeps the self-payment check', async () => {
    const pr = await w.addInvoice(1000, '');
    (w as any)._lnurlInvoices.push({ verify: '', row: { payment_request: 'lnbc1expired', timestamp: 1, expire_time: 1 } });
    w.prepareForSerialization();
    const saved = JSON.stringify(w);
    assert.strictEqual('_lnurlReceiver' in JSON.parse(saved), false);

    const restored = LightningArkWallet.fromJson(saved);
    assert.ok(restored.isInvoiceGeneratedByWallet(pr));
    assert.ok(!restored.isInvoiceGeneratedByWallet('lnbc1expired'), 'expired invoices are dropped before saving');
  });
});

describe('LightningArkWallet — subscribeToIncomingFunds', () => {
  const subscribe = async (...events: object[]) => {
    const w = new LightningArkWallet();
    const stop = jest.fn();
    (w as any)._wallet = {
      notifyIncomingFunds: async (cb: (funds: object) => void) => {
        events.forEach(cb);
        return stop;
      },
    };
    const callback = jest.fn();
    const unsubscribe = await w.subscribeToIncomingFunds(callback);
    return { callback, unsubscribe, stop };
  };

  it('fires for received VTXOs and boarding coins', async () => {
    const { callback } = await subscribe({ type: 'vtxo', newVtxos: [{}], spentVtxos: [] }, { type: 'utxo', coins: [{}] });
    assert.strictEqual(callback.mock.calls.length, 2);
  });

  it('stays quiet when nothing was received', async () => {
    const { callback } = await subscribe({ type: 'vtxo', newVtxos: [], spentVtxos: [{}] }, { type: 'utxo', coins: [] });
    assert.strictEqual(callback.mock.calls.length, 0);
  });

  it('hands back the SDK unsubscribe', async () => {
    const { unsubscribe, stop } = await subscribe();
    unsubscribe();
    assert.strictEqual(stop.mock.calls.length, 1);
  });
});
