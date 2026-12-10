import React, { useCallback, useState } from 'react';
import * as bitcoin from 'bitcoinjs-lib';
import { ActivityIndicator, Keyboard, Linking, StyleSheet, TextInput, View, Text } from 'react-native';

import * as BlueElectrum from '../../blue_modules/BlueElectrum';
import triggerHapticFeedback, { HapticFeedbackTypes } from '../../blue_modules/hapticFeedback';
import { HDSegwitBech32Wallet } from '../../class/wallets/hd-segwit-bech32-wallet';
import presentAlert from '../../components/Alert';
import Button from '../../components/Button';
import { useTheme } from '../../components/themes';
import { SettingsSection, SettingsScrollView, settingsCardContent } from '../../components/SettingsSection';
import loc from '../../loc';
import { useSettings } from '../../hooks/context/useSettings';
import { majorTomToGroundControl } from '../../blue_modules/notifications';
import { useScanQRCode } from '../../hooks/useScanQRCode';
import { BlueSpacing10, BlueSpacing20 } from '../../components/BlueSpacing';
import { BlueBigCheckmark } from '../../components/BlueBigCheckmark';
import { errorMessage } from '../../helpers/errorMessage';

const BROADCAST_RESULT = Object.freeze({
  none: 'Input transaction hex',
  pending: 'pending',
  success: 'success',
  error: 'error',
});

const Broadcast: React.FC = () => {
  const scanQRCode = useScanQRCode();
  const [tx, setTx] = useState<string | undefined>();
  const [txHex, setTxHex] = useState<string | undefined>();
  const { colors } = useTheme();
  const [broadcastResult, setBroadcastResult] = useState<(typeof BROADCAST_RESULT)[keyof typeof BROADCAST_RESULT]>(BROADCAST_RESULT.none);
  const { selectedBlockExplorer } = useSettings();

  const handleScannedData = useCallback((scannedData: string) => {
    if (scannedData.indexOf('+') === -1 && scannedData.indexOf('=') === -1 && scannedData.indexOf('=') === -1) {
      // this looks like NOT base64, so maybe its transaction's hex
      return handleUpdateTxHex(scannedData);
    }

    try {
      // should be base64 encoded PSBT
      const validTx = bitcoin.Psbt.fromBase64(scannedData).extractTransaction();
      return handleUpdateTxHex(validTx.toHex());
    } catch (e) {}
  }, []);

  const handleUpdateTxHex = (nextValue: string) => setTxHex(nextValue.trim());

  const handleBroadcast = async () => {
    Keyboard.dismiss();
    setBroadcastResult(BROADCAST_RESULT.pending);
    try {
      if (!(await BlueElectrum.ensureConnected())) {
        throw new Error(loc.errors.network);
      }
      const walletObj = new HDSegwitBech32Wallet();
      if (txHex) {
        const result = await walletObj.broadcastTx(txHex);
        if (result) {
          const newTx = bitcoin.Transaction.fromHex(txHex);
          const txid = newTx.getId();
          setTx(txid);

          setBroadcastResult(BROADCAST_RESULT.success);
          triggerHapticFeedback(HapticFeedbackTypes.NotificationSuccess);
          majorTomToGroundControl([], [], [txid]);
        } else {
          setBroadcastResult(BROADCAST_RESULT.error);
        }
      }
    } catch (error) {
      presentAlert({ title: loc.errors.error, message: errorMessage(error) });
      triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
      setBroadcastResult(BROADCAST_RESULT.error);
    }
  };

  const handleQRScan = async () => {
    const result = await scanQRCode({ showFileImportButton: true });
    if (result.status === 'scanned') {
      handleScannedData(result.data);
    }
  };

  let status;
  switch (broadcastResult) {
    case BROADCAST_RESULT.none:
      status = loc.send.broadcastNone;
      break;
    case BROADCAST_RESULT.pending:
      status = loc.send.broadcastPending;
      break;
    case BROADCAST_RESULT.success:
      status = loc.send.broadcastSuccess;
      break;
    case BROADCAST_RESULT.error:
      status = loc.send.broadcastError;
      break;
    default:
      status = broadcastResult;
  }

  return (
    <SettingsScrollView testID="BroadcastView" automaticallyAdjustKeyboardInsets>
      <SettingsSection>
        <View style={settingsCardContent}>
          {BROADCAST_RESULT.success !== broadcastResult && (
            <>
              <View style={styles.topFormRow}>
                <Text style={[styles.labelText, { color: colors.foregroundColor }]}>{status}</Text>
                {BROADCAST_RESULT.pending === broadcastResult && <ActivityIndicator size="small" />}
              </View>

              <View
                style={[
                  styles.input,
                  { borderColor: colors.formBorder, borderBottomColor: colors.formBorder, backgroundColor: colors.inputBackgroundColor },
                ]}
              >
                <TextInput
                  style={[styles.text, { color: colors.foregroundColor }]}
                  multiline
                  editable
                  placeholderTextColor={colors.placeholderTextColor}
                  value={txHex}
                  onChangeText={handleUpdateTxHex}
                  onSubmitEditing={Keyboard.dismiss}
                  testID="TxHex"
                />
              </View>

              <BlueSpacing20 />

              <Button
                title={loc.send.broadcastButton}
                onPress={handleBroadcast}
                disabled={broadcastResult === BROADCAST_RESULT.pending || txHex?.length === 0 || txHex === undefined}
                testID="BroadcastButton"
              />

              <BlueSpacing10 />

              <Button title={loc.multisig.scan_or_open_file} onPress={handleQRScan} />

              <BlueSpacing20 />
            </>
          )}
          {BROADCAST_RESULT.success === broadcastResult && tx && <SuccessScreen tx={tx} url={`${selectedBlockExplorer.url}/tx/${tx}`} />}
        </View>
      </SettingsSection>
    </SettingsScrollView>
  );
};

const SuccessScreen: React.FC<{ tx: string; url: string }> = ({ tx, url }) => {
  const { colors } = useTheme();

  if (!tx) {
    return null;
  }

  return (
    <View style={styles.successWrapper}>
      <BlueBigCheckmark />
      <BlueSpacing20 />
      <Text style={[styles.successText, { color: colors.foregroundColor }]}>{loc.settings.success_transaction_broadcasted}</Text>
      <BlueSpacing10 />
      <Button title={loc.settings.open_link_in_explorer} onPress={() => Linking.openURL(url)} />
    </View>
  );
};

export default Broadcast;

const styles = StyleSheet.create({
  topFormRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    paddingTop: 0,
    marginBottom: 10,
  },
  labelText: {
    fontSize: 14,
    fontWeight: '500',
  },
  input: {
    flexDirection: 'row',
    borderWidth: 1,
    borderBottomWidth: 0.5,
    alignItems: 'center',
    borderRadius: 4,
  },
  text: {
    flex: 1,
    padding: 8,
    maxHeight: 100,
    minHeight: 100,
  },
  successWrapper: {
    flexDirection: 'column',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 16,
  },
  successText: {
    fontSize: 15,
    textAlign: 'center',
  },
});
