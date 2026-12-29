import React, { useCallback, useEffect, useLayoutEffect, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import dayjs from 'dayjs';

import * as BlueElectrum from '../../blue_modules/BlueElectrum';
import { saveServerIdentity } from '../../blue_modules/electrumServerIdentity';
import Button from '../../components/Button';
import SafeAreaScrollView from '../../components/SafeAreaScrollView';
import { SecondButton } from '../../components/SecondButton';
import { useTheme } from '../../components/themes';
import loc from '../../loc';
import { DetailViewStackParamList } from '../../navigation/DetailViewStackParamList';

/**
 * Tells user what is wrong with Electrum server they are about to use: its certificate is self-signed, key of
 * that certificate changed, or connection is not encrypted at all.
 */
const ElectrumServerWarning = () => {
  const navigation = useNavigation();
  const { host, port, savedPubkey, newPubkey, fingerprint, validTo, confirm } =
    useRoute<RouteProp<DetailViewStackParamList, 'ElectrumServerWarning'>>().params;
  const { colors } = useTheme();
  const server = `${host}:${port}`;

  const stylesHook = useMemo(
    () => ({
      root: { backgroundColor: colors.elevated }, // same as the header of a modal
      text: { color: colors.foregroundColor },
      label: { color: colors.alternativeTextColor },
      card: { backgroundColor: colors.lightButton },
      expired: { color: colors.redText },
    }),
    [colors.alternativeTextColor, colors.elevated, colors.foregroundColor, colors.lightButton, colors.redText],
  );

  let title = loc.settings.electrum_plaintext_title;
  let message = loc.settings.electrum_plaintext;
  let proceed = loc.settings.electrum_plaintext_continue;
  if (newPubkey) {
    title = savedPubkey ? loc.settings.electrum_cert_changed_title : loc.settings.electrum_cert_new_title;
    message = savedPubkey ? loc.settings.electrum_cert_changed : loc.settings.electrum_cert_new;
    proceed = savedPubkey ? loc.settings.electrum_cert_trust : loc.settings.electrum_cert_trust_first;
  }

  useLayoutEffect(() => {
    navigation.setOptions({ title });
  }, [navigation, title]);

  // closed in any other way than with the button: user did not agree
  useEffect(() => {
    if (confirm) return () => BlueElectrum.answerServerConfirmation(confirm, false);
  }, [confirm]);

  const reconnect = useCallback(() => {
    navigation.goBack();
    BlueElectrum.forceDisconnect();
    setTimeout(() => {
      BlueElectrum.ensureConnected({ showAlertOnFailure: true }).catch(() => {});
    }, 500);
  }, [navigation]);

  const onProceed = useCallback(async () => {
    if (confirm) {
      BlueElectrum.answerServerConfirmation(confirm, true);
      return navigation.goBack();
    }
    if (newPubkey) await saveServerIdentity(host, port, newPubkey);
    reconnect();
  }, [confirm, host, port, newPubkey, navigation, reconnect]);

  const useDefaultServers = useCallback(async () => {
    await BlueElectrum.removePreferredServer();
    reconnect();
  }, [reconnect]);

  return (
    <SafeAreaScrollView style={stylesHook.root} contentContainerStyle={styles.root} testID="ElectrumServerWarning">
      <Text style={[styles.server, stylesHook.text]} selectable>
        {server}
      </Text>
      <Text style={[styles.message, stylesHook.text]}>{loc.formatString(message, { server })}</Text>
      {newPubkey && (
        <View style={[styles.card, stylesHook.card]}>
          {savedPubkey && (
            <View>
              <Text style={[styles.label, stylesHook.label]}>{loc.settings.electrum_cert_saved_key}</Text>
              <Text style={[styles.value, stylesHook.text]} selectable>
                {savedPubkey}
              </Text>
            </View>
          )}
          {(savedPubkey || !fingerprint) && (
            <View>
              <Text style={[styles.label, stylesHook.label]}>
                {savedPubkey ? loc.settings.electrum_cert_new_key : loc.settings.electrum_cert_key}
              </Text>
              <Text style={[styles.value, stylesHook.text]} selectable testID="ElectrumServerWarningNewKey">
                {newPubkey}
              </Text>
            </View>
          )}
          {fingerprint && (
            <View>
              <Text style={[styles.label, stylesHook.label]}>{loc.settings.electrum_cert_fingerprint}</Text>
              <Text style={[styles.value, stylesHook.text]} selectable testID="ElectrumServerWarningFingerprint">
                {fingerprint.toUpperCase().match(/../g)?.join(':')}
              </Text>
            </View>
          )}
          {validTo !== undefined && (
            <View>
              <Text style={[styles.label, stylesHook.label]}>{loc.settings.electrum_cert_valid_to}</Text>
              <Text style={[styles.value, validTo * 1000 < Date.now() ? stylesHook.expired : stylesHook.text]}>
                {dayjs(validTo * 1000).format('LLL')}
              </Text>
            </View>
          )}
        </View>
      )}
      <View style={styles.buttons}>
        <SecondButton title={proceed} onPress={onProceed} testID="ElectrumServerWarningProceed" />
        {!confirm && (
          <SecondButton
            title={loc.settings.electrum_cert_use_default}
            onPress={useDefaultServers}
            testID="ElectrumServerWarningUseDefault"
          />
        )}
        <Button title={loc._.cancel} onPress={navigation.goBack} testID="ElectrumServerWarningCancel" />
      </View>
    </SafeAreaScrollView>
  );
};

const styles = StyleSheet.create({
  root: {
    flexGrow: 1, // buttons stay at the bottom when everything fits, otherwise screen scrolls
    paddingHorizontal: 22,
    paddingTop: 22,
    gap: 18,
  },
  server: {
    fontSize: 20,
    fontWeight: '700',
  },
  message: {
    fontSize: 16,
    lineHeight: 22,
  },
  card: {
    borderRadius: 12,
    padding: 16,
    gap: 14,
  },
  label: {
    fontSize: 13,
    marginBottom: 4,
  },
  value: {
    fontSize: 14,
  },
  buttons: {
    gap: 14,
    marginTop: 'auto',
    paddingTop: 8,
    paddingBottom: 22,
  },
});

export default ElectrumServerWarning;
