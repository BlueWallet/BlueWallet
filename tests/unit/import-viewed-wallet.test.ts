import { isImportableViewedWallet, publicWalletImportText } from '../../hooks/useImportViewedWallet';
import { WatchOnlyWallet } from '../../class/wallets/watch-only-wallet';
import { TWallet } from '../../class/wallets/types';
import { Chain } from '../../models/bitcoinUnits';

const address = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const xpub = 'xpub6CDgeTHt97zmW24XoYdjH9PVFMUj6qcYAe9SZXMKRKJbvTNeZhutNkQqajLyZrQ9DCqdnGenKhBD6UTrT1nHnoLCfFHkdeX8hDsZx1je6b2';

it('offers a valid address only when no wallet owns it', () => {
  const wallet = { chain: Chain.ONCHAIN, weOwnAddress: (candidate: string) => candidate === address } as unknown as TWallet;
  expect(isImportableViewedWallet({ kind: 'address', value: address }, [])).toBe(true);
  expect(isImportableViewedWallet({ kind: 'address', value: address }, [wallet])).toBe(false);
  expect(isImportableViewedWallet({ kind: 'address', value: 'not an address' }, [])).toBe(false);
});

it('recognizes existing public keys including watch-only wallets and descriptors', () => {
  const existing = new WatchOnlyWallet().setSecret(xpub);
  expect(isImportableViewedWallet({ kind: 'xpub', value: xpub }, [])).toBe(true);
  expect(isImportableViewedWallet({ kind: 'xpub', value: `wpkh([00000000/84'/0'/0']${xpub})` }, [existing])).toBe(false);
  expect(isImportableViewedWallet({ kind: 'xpub', value: 'not a public key' }, [])).toBe(false);
});

it('preserves the fingerprint, path and script type in import text', () => {
  const text = publicWalletImportText(xpub, 'deadbeef', "m/84'/0'/0'", 'p2wpkh');
  expect(text).toBe(`wpkh([deadbeef/84'/0'/0']${xpub})`);
  const imported = new WatchOnlyWallet().setSecret(text);
  expect(imported.valid()).toBe(true);
  imported.init();
  expect(imported.getMasterFingerprintHex()).toBe('deadbeef');
  expect(imported.getDerivationPath()).toBe("m/84'/0'/0'");
  expect(imported.segwitType).toBe('p2wpkh');
  expect(isImportableViewedWallet({ kind: 'xpub', value: text }, [])).toBe(true);
  expect(publicWalletImportText(text, 'deadbeef', "m/84'/0'/0'", 'p2wpkh')).toBe(text);
});

it('does not offer an import when ownership cannot be checked', () => {
  const wallet = {
    chain: Chain.ONCHAIN,
    weOwnAddress: () => {
      throw new Error('not ready');
    },
  } as unknown as TWallet;
  expect(isImportableViewedWallet({ kind: 'address', value: address }, [wallet])).toBe(false);
});

it('imports public multisig descriptors and coordination files without offering duplicates', () => {
  const descriptor =
    'wsh(sortedmulti(2,[1104442d/48h/0h/0h/2h]xpub6ERaLLFZ3qu7X4cpiMAvSZ6UZVXJfxY5FoNvVJgai1V78DmeNHTcNVfu4cK2RmvTNXU4s1tFpGMPTwqoQ1RraE2o9iiNw2s2aHESpandSFY/0/*,[8cce63f8/48h/0h/0h/2h]xpub6FCSLcRY99737oUAnvXd1k2gSz9P4zi4gQJ8UChSPSCxCK7XS9kLzoLHKNBiR26d3ivT7w3oka9f4BepVLoQ875XzgejjbDo626R6NBUJDW/0/*))';
  const { MultisigHDWallet } = require('../../class/wallets/multisig-hd-wallet');
  const { publicHandoffData } = require('../../helpers/publicHandoffData');
  const wallet = new MultisigHDWallet().setSecret(descriptor);
  const setup = wallet.getSecret(true);
  expect(publicHandoffData(descriptor)).toBe(descriptor);
  expect(publicHandoffData(setup)).toContain('Policy: 2 of 2');
  expect(isImportableViewedWallet({ kind: 'xpub', value: descriptor }, [])).toBe(true);
  expect(isImportableViewedWallet({ kind: 'xpub', value: setup }, [wallet])).toBe(false);
  expect(publicHandoffData(`${setup}\nseed: abandon abandon abandon`)).toBeNull();
  expect(publicHandoffData(`${descriptor}xprv`)).toBeNull();
});
