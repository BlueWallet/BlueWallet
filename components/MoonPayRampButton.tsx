import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, StyleSheet, Text } from 'react-native';

import loc from '../loc';
import { useTheme } from './themes';

/** MoonPay publishable key. Safe to ship in the client. */
export const MOONPAY_API_KEY = 'pk_live_IkhSI2lIXSiolwakfd95QFD4p3908cZa';

export type BuyBitcoinButtonVariant = 'empty' | 'list';

interface MoonPayRampButtonProps {
  variant: BuyBitcoinButtonVariant;
  getReceiveAddress: () => Promise<string | false | undefined>;
  url: (address: string) => string;
  label: string;
  testID: string;
  activityTestID: string;
  logName: string;
}

/** Shared MoonPay button. Buy and sell differ by label, test id, and the URL they open. */
export const MoonPayRampButton: React.FC<MoonPayRampButtonProps> = ({
  variant,
  getReceiveAddress,
  url,
  label,
  testID,
  activityTestID,
  logName,
}) => {
  const { colors } = useTheme();
  const isEmpty = variant === 'empty';
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const stylesHook = StyleSheet.create({
    empty: {
      backgroundColor: colors.mainColor,
    },
    list: {
      backgroundColor: colors.lightButton,
    },
    label: {
      color: colors.buttonTextColor,
    },
  });

  const onPress = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      let address: string | false | undefined;
      try {
        address = await getReceiveAddress();
      } catch (error) {
        console.warn(`Failed to fetch ${logName} receive address:`, error);
      }
      if (!address) {
        Alert.alert(loc.errors.error, loc.receive.address_not_found);
        return;
      }
      try {
        await Linking.openURL(url(address));
      } catch {
        Alert.alert(loc.errors.error, loc.transactions.open_url_error);
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy, busy }}
      testID={testID}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [
        isEmpty ? styles.empty : styles.list,
        isEmpty ? stylesHook.empty : stylesHook.list,
        pressed && styles.pressed,
      ]}
    >
      {busy ? (
        <ActivityIndicator testID={activityTestID} color={colors.buttonTextColor} />
      ) : (
        <Text style={[styles.label, stylesHook.label]}>{label}</Text>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  empty: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    borderRadius: 9,
    paddingHorizontal: 32,
    paddingVertical: 12,
  },
  list: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 49,
    borderRadius: 9,
    paddingHorizontal: 8,
    paddingVertical: 12,
  },
  label: {
    alignSelf: 'stretch',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.75,
  },
});
