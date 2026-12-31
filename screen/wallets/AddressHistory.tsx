import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { RouteProp, useRoute } from '@react-navigation/native';
import * as bitcoin from 'bitcoinjs-lib';
import * as BlueElectrum from '../../blue_modules/BlueElectrum';
import type { ElectrumHistory } from '../../blue_modules/BlueElectrum';
import HandOffComponent from '../../components/HandOffComponent';
import { HandOffActivityType } from '../../components/types';
import CopyTextToClipboard from '../../components/CopyTextToClipboard';
import SafeAreaScrollView from '../../components/SafeAreaScrollView';
import BlueButtonLink from '../../components/BlueButtonLink';
import presentAlert from '../../components/Alert';
import ElectrumRequiredNotice from '../../components/ElectrumRequiredNotice';
import { useTheme } from '../../components/themes';
import { useSettings } from '../../hooks/context/useSettings';
import useImportViewedWallet from '../../hooks/useImportViewedWallet';
import loc from '../../loc';
import { DetailViewStackParamList } from '../../navigation/DetailViewStackParamList';

const isValidAddress = (value: string): boolean => {
  try {
    bitcoin.address.toOutputScript(value);
    return true;
  } catch (_) {
    return false;
  }
};

const AddressHistory = () => {
  const { address } = useRoute<RouteProp<DetailViewStackParamList, 'AddressHistory'>>().params;
  const { isElectrumDisabled, selectedBlockExplorer } = useSettings();
  const { colors } = useTheme();
  const [history, setHistory] = useState<ElectrumHistory[]>([]);
  const [state, setState] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const valid = typeof address === 'string' && isValidAddress(address);
  useImportViewedWallet('address', valid ? address : undefined);

  useEffect(() => {
    let cancelled = false;
    setHistory([]);
    if (!valid || isElectrumDisabled) {
      setState('error');
      return () => {
        cancelled = true;
      };
    }
    setState('loading');
    (async () => {
      try {
        if (!(await BlueElectrum.ensureConnected())) throw new Error('Electrum unavailable');
        const result = await BlueElectrum.getTransactionsByAddress(address);
        if (!cancelled) {
          setHistory(result.filter(item => /^[a-fA-F0-9]{64}$/.test(item.tx_hash)).reverse());
          setState('loaded');
        }
      } catch (_) {
        if (!cancelled) setState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [address, attempt, isElectrumDisabled, valid]);

  const openTransaction = useCallback(
    (hash: string) => {
      if (!selectedBlockExplorer || !/^[a-fA-F0-9]{64}$/.test(hash)) return;
      Linking.openURL(`${selectedBlockExplorer.url}/tx/${hash}`).catch(() => presentAlert({ message: loc.transactions.open_url_error }));
    },
    [selectedBlockExplorer],
  );

  return (
    <SafeAreaScrollView testID="AddressHistoryScreen" contentContainerStyle={styles.content}>
      {valid && (
        <HandOffComponent
          title={loc.addresses.history_title}
          type={HandOffActivityType.ReceiveOnchain}
          userInfo={{ address, view: 'addressHistory' }}
        />
      )}
      {valid && <CopyTextToClipboard text={address} />}
      <Text style={[styles.heading, { color: colors.foregroundColor }]}>{loc.addresses.transactions}</Text>
      {state === 'loading' && <ActivityIndicator />}
      {state === 'error' && (
        <View>
          {isElectrumDisabled ? (
            <ElectrumRequiredNotice message={loc.addresses.history_disabled} />
          ) : (
            <Text style={{ color: colors.foregroundColor }}>{loc.addresses.history_error}</Text>
          )}
          {!isElectrumDisabled && valid && <BlueButtonLink title={loc._.refresh} onPress={() => setAttempt(value => value + 1)} />}
        </View>
      )}
      {state === 'loaded' && history.length === 0 && <Text style={{ color: colors.foregroundColor }}>{loc.addresses.history_empty}</Text>}
      {state === 'loaded' &&
        history.map(item => (
          <Pressable
            key={item.tx_hash}
            accessibilityRole="button"
            accessibilityLabel={`${loc.addresses.history_open_transaction}: ${item.tx_hash}`}
            disabled={!selectedBlockExplorer}
            onPress={() => openTransaction(item.tx_hash)}
            style={[styles.row, { borderColor: colors.lightBorder }]}
          >
            <Text selectable style={{ color: colors.foregroundColor }}>
              {item.tx_hash}
            </Text>
            <Text style={{ color: colors.alternativeTextColor }}>
              {item.height > 0 ? `${loc.addresses.history_block} ${item.height}` : loc.addresses.history_unconfirmed}
            </Text>
            {selectedBlockExplorer && <Text style={{ color: colors.foregroundColor }}>{loc.addresses.history_open_transaction}</Text>}
          </Pressable>
        ))}
    </SafeAreaScrollView>
  );
};

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingVertical: 20, gap: 16 },
  heading: { fontSize: 18, fontWeight: '600' },
  row: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 12, gap: 6 },
});

export default AddressHistory;
