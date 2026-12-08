import React from 'react';

import loc from '../loc';
import { BuyBitcoinButtonVariant, MOONPAY_API_KEY, MoonPayRampButton } from './MoonPayRampButton';

/** MoonPay sell widget. The redirect defaults baseCurrencyCode to btc when only a refund address is sent. */
export const sellBitcoinUrl = (address: string): string =>
  `https://moonpay-redirect.herokuapp.com/sell?apiKey=${MOONPAY_API_KEY}&refundWalletAddress=${address}`;

/**
 * Off-ramp needs a spendable on-chain balance. Watch-only wallets cannot sign a send, even when
 * hardware-wallet mode reports allowSend, so they never get the button.
 */
export const canOfferSellBitcoin = (canSend: boolean, isWatchOnly: boolean, balance: number): boolean =>
  canSend && !isWatchOnly && balance > 0;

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
