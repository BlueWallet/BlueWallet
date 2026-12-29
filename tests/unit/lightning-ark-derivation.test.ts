import assert from 'assert';

import { DefaultVtxo, ExecutorManagerImpl, Wallet, networks } from '@arkade-os/sdk';

import { createSwapClient } from '@arkade-os/swap';
import { LightningArkWallet, __testing__ } from '../../class/wallets/lightning-ark-wallet.ts';
import { hexToUint8Array } from '../../blue_modules/uint8array-extras';
import { resetArkadeTestState } from '../helpers/arkadeMocks';
import { FAKE_ASP_INFO, installSdkProviderSpies, restoreSdkProviderSpies } from '../helpers/sdkProviderMocks';

jest.mock('@arkade-os/swap', () => {
  const actual = jest.requireActual('@arkade-os/swap');
  return { ...actual, createSwapClient: jest.fn(actual.createSwapClient) };
});

const TEST_MNEMONIC = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

// Locked Ark address for TEST_MNEMONIC against the canned FAKE_ASP_INFO
// (mainnet signerPubkey, unilateralExitDelay = 605184). It is the wallet's own
// DefaultVtxo address: no delegate tapscript, since the Executor replaced the
// delegator and renews through its own contracts.
//
// What this pins:
//   - LightningArkWallet's BIP86 derivation path (m/86'/0'/0'/0/0).
//   - Wallet.secret -> identity wiring (the `arkade://` strip).
//   - The choice of DefaultVtxo: a `delegateProvider` creeping back into
//     Wallet.create would change the address and strand funds.
//   - The csvTimelock format (seconds) and value derived from
//     ASP `unilateralExitDelay`.
//   - The Arkade address encoding (mainnet `ark` HRP, server-pubkey carrier).
//
// What this does NOT pin: the production ASP state. The test runs against
// canned inputs.
//
// Any change to identity path or script construction must break this
// assertion. To regenerate after a deliberate change: replace EXPECTED with
// `'__CAPTURE_ME__'`, run the test, copy the printed address, paste it here,
// lock again.
const EXPECTED_ARK_ADDRESS =
  'ark1qq4hfssprtcgnjzf8qlw2f78yvjau5kldfugg29k34y7j96q2w4t59s7u3fgnd3lyjda00ycjq53mgxl6wsxspe4s72t5dss3q6w5clv0xpgal';
const EXPECTED_NAMESPACE = 'e13b00f781e8dfc57f8f2a936220ff24d132eaaf8c85d4b10b5337645085ee9a';

beforeEach(() => {
  resetArkadeTestState();
});

describe('LightningArkWallet derivation regression', () => {
  it('derives the locked Ark address for the test mnemonic', async () => {
    const w = new LightningArkWallet();
    w.setSecret('arkade://' + TEST_MNEMONIC);

    // Faithfully replicates the SDK's setupWalletConfig recipe:
    //   serverPubKey = hex.decode(info.signerPubkey).slice(1)
    //   csvTimelock = delayToTimelock(info.unilateralExitDelay)
    //   offchainTapscript = new DefaultVtxo.Script({pubKey, serverPubKey, csvTimelock})
    //   arkAddress = offchainTapscript.address(network.hrp, serverPubKey).encode()
    const identity = w._getIdentity();
    const userPubKey = await identity.xOnlyPublicKey();
    const serverPubKey = hexToUint8Array(FAKE_ASP_INFO.signerPubkey).slice(1);

    const offchainTapscript = new DefaultVtxo.Script({
      pubKey: userPubKey,
      serverPubKey,
      csvTimelock: { value: BigInt(FAKE_ASP_INFO.unilateralExitDelay), type: 'seconds' },
    });

    const address = offchainTapscript.address(networks.bitcoin.hrp, serverPubKey).encode();

    assert.strictEqual(address, EXPECTED_ARK_ADDRESS);
  });

  it('locks the namespace value so a derivation tweak cannot silently re-key Realm', () => {
    // BlueWallet's per-wallet Realm path is keyed by hashIt(secret). A change
    // in this hash splits a wallet from its existing Realm file and Keychain
    // entry, stranding funds. Pin it.
    const w = new LightningArkWallet();
    w.setSecret('arkade://' + TEST_MNEMONIC);
    const namespace = w.getNamespace();
    assert.strictEqual(namespace, EXPECTED_NAMESPACE);
  });
});

describe('LightningArkWallet derivation regression — full init pipeline', () => {
  // The algorithmic test above replicates the SDK's setupWalletConfig recipe
  // inline. That catches SDK-level drift but not BlueWallet wiring drift —
  // e.g., adding a `delegateProvider` to Wallet.create would leave the
  // algorithmic test green even though the running wallet would now derive a
  // DelegateVtxo address. This block actually runs `wallet.init()` against
  // the canned providers and asserts the address matches the pinned value,
  // so any wiring change at the call site is caught.
  //
  // Offline init requires three mock layers:
  //   - SDK provider spies (getInfo, fees, limits) so no
  //     HTTP traffic;
  //   - VtxoManager.initializeSubscription stub so the SDK doesn't open SSE
  //     subscriptions or schedule polling timers from its constructor;
  //   - resetArkadeTestState() in afterEach BEFORE restoring spies so the
  //     wallet's setTimeout(VTXO renewal, 1s) — registered at the end of
  //     init — finds an empty staticWalletCache when it eventually fires
  //     and short-circuits before reaching SDK methods that no longer have
  //     stubs installed.
  beforeEach(() => {
    // Fake timers prevent the wallet's `setTimeout(VTXO renewal, 1s)` at the
    // tail of init() from leaking past the test (Jest force-kills the worker
    // otherwise). The full-init derivation does not depend on any real
    // timer firing — it returns synchronously after Wallet.create. Modern
    // fake timers leave the promise microtask queue untouched, so awaits
    // still resolve normally.
    jest.useFakeTimers();
    installSdkProviderSpies();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    // Order matters: clear caches before restoring prototype spies. If the
    // wallet's setTimeout had still been live, an empty staticWalletCache
    // would short-circuit its callback before reaching SDK methods that no
    // longer have stubs installed.
    resetArkadeTestState();
    restoreSdkProviderSpies();
  });

  it('init() + getArkAddress() returns the locked address (catches wiring drift)', async () => {
    const w = new LightningArkWallet();
    w.setSecret('arkade://' + TEST_MNEMONIC);

    await w.init();
    const address = await w.getArkAddress();

    assert.strictEqual(address, EXPECTED_ARK_ADDRESS);
  });

  it('registers renewal only after boarding settles, and a failed boarding does not skip renewal', async () => {
    let refuseBoarding!: (e: Error) => void;
    jest
      .spyOn(ExecutorManagerImpl.prototype, 'registerBoarding')
      .mockImplementation(() => new Promise((_resolve, reject) => (refuseBoarding = reject)));
    const renewal = jest.spyOn(ExecutorManagerImpl.prototype, 'registerRenewal').mockResolvedValue({} as any);
    const w = new LightningArkWallet();
    w.setSecret('arkade://' + TEST_MNEMONIC);

    await w.init();
    await jest.advanceTimersByTimeAsync(10);
    assert.strictEqual(renewal.mock.calls.length, 0);

    refuseBoarding(new Error('boarding refused'));
    await jest.advanceTimersByTimeAsync(10);
    assert.strictEqual(renewal.mock.calls.length, 1);
  });

  it('opens the wallet when the Executor is unreachable', async () => {
    jest.spyOn(ExecutorManagerImpl.prototype, 'registerRenewal').mockRejectedValue(new Error('executor down'));
    const w = new LightningArkWallet();
    w.setSecret('arkade://' + TEST_MNEMONIC);

    await w.init();
    await jest.advanceTimersByTimeAsync(10);

    assert.strictEqual(await w.getArkAddress(), EXPECTED_ARK_ADDRESS);
  });

  it('does not cache a swap client whose restore failed, so the next init() builds a new one', async () => {
    const create = createSwapClient as jest.Mock;
    create.mockClear();
    create.mockImplementationOnce(() => ({ ready: Promise.reject(new Error('restore failed')) }));
    const dispose = jest.spyOn(Wallet.prototype, 'dispose');
    const w = new LightningArkWallet();
    w.setSecret('arkade://' + TEST_MNEMONIC);

    await assert.rejects(w.init(), /restore failed/);
    assert.strictEqual(__testing__.staticSwapClientCache[EXPECTED_NAMESPACE], undefined);
    assert.strictEqual(__testing__.staticWalletCache[EXPECTED_NAMESPACE], undefined);
    assert.strictEqual(dispose.mock.calls.length, 1, 'the abandoned wallet is disposed');

    await w.init();
    assert.strictEqual(create.mock.calls.length, 2);
    assert.ok(__testing__.staticSwapClientCache[EXPECTED_NAMESPACE]);
    assert.strictEqual(await w.getArkAddress(), EXPECTED_ARK_ADDRESS);
  });
});
