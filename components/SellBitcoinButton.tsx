import React from 'react';

import loc from '../loc';
import { BuyBitcoinButtonVariant, MOONPAY_API_KEY, MoonPayRampButton } from './MoonPayRampButton';

/** MoonPay sell widget. The redirect defaults baseCurrencyCode to btc when only a refund address is sent. */
export const sellBitcoinUrl = (address: string): string =>
  `https://moonpay-redirect.herokuapp.com/sell?apiKey=${MOONPAY_API_KEY}&refundWalletAddress=${address}`;

/**
 * Off-ramp needs a spendable on-chain balance and a wallet that can send.
 * A plain watch-only wallet is excluded. One paired with a hardware wallet can send, so it is included.
 */
export const canOfferSellBitcoin = (canSend: boolean, isWatchOnly: boolean, balance: number, hardwareWallet = false): boolean =>
  canSend && balance > 0 && (!isWatchOnly || hardwareWallet);

interface SellBitcoinButtonProps {
  variant: BuyBitcoinButtonVariant;
  getReceiveAddress: () => Promise<string | false | undefined>;
}

export const SellBitcoinButton: React.FC<SellBitcoinButtonProps> = ({ variant, getReceiveAddress }) => (
  <MoonPayRampButton
    variant={variant}
    getReceiveAddress={getReceiveAddress}
    url={sellBitcoinUrl}
    label={loc.wallets.sell_bitcoin}
    testID="SellBitcoinButton"
    activityTestID="SellBitcoinButtonActivity"
    logName="sell-bitcoin"
  />
);
