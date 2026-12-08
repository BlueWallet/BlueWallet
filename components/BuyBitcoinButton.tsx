import React from 'react';

import loc from '../loc';
import { Chain } from '../models/bitcoinUnits';
import { BuyBitcoinButtonVariant, MOONPAY_API_KEY, MoonPayRampButton } from './MoonPayRampButton';

export { MOONPAY_API_KEY };
export type { BuyBitcoinButtonVariant };

/** Matches ReceiveDetails: don't wait on a full gap-limit Electrum scan before showing an address. */
export const BUY_BITCOIN_ADDRESS_TIMEOUT_MS = 1000;

export const buyBitcoinUrl = (address: string): string =>
  `https://moonpay-redirect.herokuapp.com/?apiKey=${MOONPAY_API_KEY}&walletAddress=${address}`;

/** ISO 3166-1 alpha-2 codes where Buy Bitcoin stays hidden. */
export const BUY_BITCOIN_HIDDEN_COUNTRIES = new Set<string>(['GB']);

/** Where the buy-bitcoin button sits on an on-chain wallet. Lightning wallets and blocked countries get none. */
export const buyBitcoinButtonVariant = (chain: Chain, transactionCount: number, country: string): BuyBitcoinButtonVariant | null => {
  if (chain !== Chain.ONCHAIN) return null;
  if (BUY_BITCOIN_HIDDEN_COUNTRIES.has(country.toUpperCase())) return null;
  return transactionCount > 0 ? 'list' : 'empty';
};

type BuyBitcoinAddressWallet = {
  getAddressAsync(): Promise<string | false | undefined>;
  getAddress(): string | false | undefined;
  _getExternalAddressByIndex?(index: number): string | false | undefined;
  getNextFreeAddressIndex?(): number;
};

const isUsableAddress = (address: string | false | null | undefined): address is string =>
  typeof address === 'string' && address.length > 0;

/**
 * Prefer a freshly scanned receive address, but only wait `timeoutMs` for Electrum.
 * After that, derive the next address locally — the same fallback ReceiveDetails uses.
 */
export const resolveBuyBitcoinReceiveAddress = async (
  wallet: BuyBitcoinAddressWallet,
  {
    isElectrumDisabled,
    sleep,
    saveToDisk,
    timeoutMs = BUY_BITCOIN_ADDRESS_TIMEOUT_MS,
  }: {
    isElectrumDisabled: boolean;
    sleep: (ms: number) => Promise<void>;
    saveToDisk: () => Promise<unknown>;
    timeoutMs?: number;
  },
): Promise<string | undefined> => {
  if (!isElectrumDisabled) {
    try {
      const address = await Promise.race([wallet.getAddressAsync(), sleep(timeoutMs).then(() => undefined)]);
      if (isUsableAddress(address)) {
        try {
          await saveToDisk();
        } catch (error) {
          console.warn('Failed to persist buy-bitcoin receive address:', error);
        }
        return address;
      }
    } catch (error) {
      console.warn('Failed to fetch buy-bitcoin receive address:', error);
    }
  }

  if (wallet._getExternalAddressByIndex && wallet.getNextFreeAddressIndex) {
    try {
      const address = wallet._getExternalAddressByIndex(wallet.getNextFreeAddressIndex());
      if (isUsableAddress(address)) return address;
    } catch (error) {
      console.warn('Failed to derive buy-bitcoin receive address:', error);
    }
  }

  try {
    const address = wallet.getAddress();
    return isUsableAddress(address) ? address : undefined;
  } catch (error) {
    console.warn('Failed to read buy-bitcoin receive address:', error);
    return undefined;
  }
};

interface BuyBitcoinButtonProps {
  variant: BuyBitcoinButtonVariant;
  getReceiveAddress: () => Promise<string | false | undefined>;
}

export const BuyBitcoinButton: React.FC<BuyBitcoinButtonProps> = ({ variant, getReceiveAddress }) => (
  <MoonPayRampButton
    variant={variant}
    getReceiveAddress={getReceiveAddress}
    url={buyBitcoinUrl}
    label={loc.wallets.buy_bitcoin}
    testID="BuyBitcoinButton"
    activityTestID="BuyBitcoinButtonActivity"
    logName="buy-bitcoin"
  />
);
