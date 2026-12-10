import React from 'react';
import { StyleSheet, View } from 'react-native';

import { BuyBitcoinButton } from './BuyBitcoinButton';
import { BuyBitcoinButtonVariant } from './MoonPayRampButton';
import { SellBitcoinButton } from './SellBitcoinButton';

interface BitcoinRampButtonsProps {
  variant: BuyBitcoinButtonVariant;
  getReceiveAddress: () => Promise<string | false | undefined>;
  /** List placement only. Empty wallets, watch-only wallets, and zero balances stay buy-only. */
  showSell?: boolean;
}

/** Buy and sell share one row when the wallet can actually sell. Otherwise buy keeps the full width. */
export const BitcoinRampButtons: React.FC<BitcoinRampButtonsProps> = ({ variant, getReceiveAddress, showSell = false }) => {
  if (variant === 'empty' || !showSell) {
    if (variant === 'list') {
      return (
        <View testID="BitcoinRampButtons" style={styles.rampRowList}>
          <BuyBitcoinButton variant="list" getReceiveAddress={getReceiveAddress} />
        </View>
      );
    }
    return <BuyBitcoinButton variant="empty" getReceiveAddress={getReceiveAddress} />;
  }

  return (
    <View testID="BitcoinRampButtons" style={[styles.rampRow, styles.rampRowList]}>
      <View testID="BuyBitcoinButtonSlot" style={styles.rampSlot}>
        <BuyBitcoinButton variant="list" getReceiveAddress={getReceiveAddress} />
      </View>
      <View testID="SellBitcoinButtonSlot" style={styles.rampSlot}>
        <SellBitcoinButton variant="list" getReceiveAddress={getReceiveAddress} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  rampRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  rampRowList: {
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 8,
  },
  rampSlot: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minWidth: 0,
  },
});
