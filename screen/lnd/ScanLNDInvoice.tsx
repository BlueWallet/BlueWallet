import { useScanQRCode } from '../../hooks/useScanQRCode';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigation, CommonActions, RouteProp, useRoute, useLocale } from '@react-navigation/native';
import { ActivityIndicator, Keyboard, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from '../../components/Icon';

import { btcToSatoshi, fiatToBTC } from '../../blue_modules/currency';
import triggerHapticFeedback, { HapticFeedbackTypes } from '../../blue_modules/hapticFeedback';
import BlueCard from '../../components/BlueCard';
import Lnurl from '../../class/lnurl';
import AddressInput from '../../components/AddressInput';
import presentAlert from '../../components/Alert';
import * as AmountInput from '../../components/AmountInput';
import Button from '../../components/Button';
import SafeArea from '../../components/SafeArea';
import { useTheme } from '../../components/themes';
import { useBiometrics, unlockWithBiometrics } from '../../hooks/useBiometrics';
import loc, { formatBalanceWithoutSuffix } from '../../loc';
import { BitcoinUnit, Chain } from '../../models/bitcoinUnits';
import { useStorage } from '../../hooks/context/useStorage';
import { DismissKeyboardInputAccessory, DismissKeyboardInputAccessoryViewID } from '../../components/DismissKeyboardInputAccessory';
import DeeplinkSchemaMatch from '../../class/deeplink-schema-match';
import { LNDStackParamsList } from '../../navigation/LNDStackParamsList';
import { RootParamList } from '../../navigation/RootParamList';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { LightningCustodianWallet } from '../../class/wallets/lightning-custodian-wallet';
import { DecodedInvoice } from '../../class/wallets/types';
import { useKeyboard } from '../../hooks/useKeyboard';
import { BlueLoading } from '../../components/BlueLoading';
import { ArkWalletError, LightningArkWallet, PaymentInProgressError } from '../../class/wallets/lightning-ark-wallet';
import { errorMessage } from '../../helpers/errorMessage';
import { arkErrorMessage } from '../../helpers/arkErrorMessage';
import { navigationRef } from '../../NavigationService';
import type { RouteQuote } from '@arkade-os/sdk';
import dayjs from 'dayjs';

type RouteProps = RouteProp<LNDStackParamsList, 'ScanLNDInvoice'>;
type NavigationProps = NativeStackNavigationProp<RootParamList, 'ScanLNDInvoice'>;

const ScanLNDInvoice = () => {
  const scanQRCode = useScanQRCode();
  const { wallets, fetchAndSaveWalletTransactions, addWallet, saveToDisk, setSharedCosigner } = useStorage();
  const { isBiometricUseCapableAndEnabled } = useBiometrics();
  const { colors } = useTheme();
  const { direction } = useLocale();
  const route = useRoute<RouteProps>();
  const { walletID, uri, openScanner } = route.params || {};
  const [wallet, setWallet] = useState<LightningCustodianWallet | undefined>(
    wallets.find(item => item.getID() === walletID) as LightningCustodianWallet,
  );
  const { navigate, setParams, goBack, pop } = useNavigation<NavigationProps>();
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [renderWalletSelectionButtonHidden, setRenderWalletSelectionButtonHidden] = useState<boolean>(false);
  const [destination, setDestination] = useState<string>('');
  const [unit, setUnit] = useState<BitcoinUnit>(BitcoinUnit.SATS);
  // {} is the Ark-address sentinel: no invoice, but the form must render
  const [decoded, setDecoded] = useState<Partial<DecodedInvoice> | undefined>();
  const [amount, setAmount] = useState<string | undefined>();
  const [isAmountInitiallyEmpty, setIsAmountInitiallyEmpty] = useState<boolean | undefined>();
  const [expiresIn, setExpiresIn] = useState<string | undefined>();
  // Confirm step (Ark only): the first Pay tap quotes, the second accepts
  // THAT object. A held Quote binds one invoice, one wallet and a deadline —
  // wallet switches and destination changes must drop it (see the walletID effect,
  // onChangeText, onBlur and the uri effect below).
  const [heldQuote, setHeldQuote] = useState<RouteQuote | null>(null);
  // Bumped on every drop, so a quote request still in flight cannot hold its answer afterwards.
  const quoteGeneration = useRef(0);
  const dropHeldQuote = () => {
    quoteGeneration.current += 1;
    setHeldQuote(null);
  };
  const stylesHook = StyleSheet.create({
    walletWrapLabel: {
      color: colors.buttonAlternativeTextColor,
    },
    walletWrapBalance: {
      color: colors.buttonAlternativeTextColor,
    },
    walletWrapSats: {
      color: colors.buttonAlternativeTextColor,
    },
    root: {
      backgroundColor: colors.elevated,
    },
    expiresIn: {
      writingDirection: direction,
      color: '#81868e',
      fontSize: 12,
      left: 20,
      top: 10,
    },
  });

  useEffect(() => {
    if (walletID && wallet?.getID() !== walletID) {
      const newWallet = wallets.find(w => w.getID() === walletID) as LightningCustodianWallet;
      if (newWallet) {
        setWallet(newWallet);
        dropHeldQuote();
      } else {
        goBack();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletID]);

  useEffect(() => {
    if (wallet && uri) {
      if (Lnurl.isLnurlAuth(uri)) return processLnurlAuth(uri);
      dropHeldQuote();
      if (Lnurl.isLnurl(uri)) return processLnurlPay(uri);
      if (Lnurl.isLightningAddress(uri)) return processLnurlPay(uri);

      let data = uri;
      // handling BIP21 w/BOLT11 support
      const ind = data.indexOf('lightning=');
      if (ind !== -1) {
        data = data.substring(ind + 10).split('&')[0];
      }

      data = data.replace('LIGHTNING:', '').replace('lightning:', '');
      console.log(data);

      if (data.toLowerCase().startsWith('ark1')) {
        const arkw = new LightningArkWallet();
        if (arkw.isAddressValid(data)) {
          setParams({ uri: undefined });
          setDecoded({});
          setIsAmountInitiallyEmpty(true);
          setDestination(data);
          setIsLoading(false);
          return;
        }
      }

      let newDecoded: DecodedInvoice;
      try {
        newDecoded = wallet.decodeInvoice(data);

        const expiryTimeMs = (newDecoded.timestamp * 1 + newDecoded.expiry * 1) * 1000; // ms
        let newExpiresIn: string;

        if (+new Date() > expiryTimeMs) {
          newExpiresIn = loc.lnd.expired;
        } else {
          const time = Math.round((expiryTimeMs - +new Date()) / (60 * 1000));
          newExpiresIn = loc.formatString(loc.lnd.expiresIn, { time });
        }

        Keyboard.dismiss();
        setParams({ uri: undefined });
        setIsAmountInitiallyEmpty(newDecoded.num_satoshis === 0);
        setDestination(data);
        setIsLoading(false);
        setAmount(newDecoded.num_satoshis.toString());
        setExpiresIn(newExpiresIn);
        setDecoded(newDecoded);
      } catch (Err) {
        triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
        Keyboard.dismiss();
        setParams({ uri: undefined });
        setTimeout(() => presentAlert({ message: errorMessage(Err), hapticFeedback: HapticFeedbackTypes.NotificationError }), 10);
        setIsLoading(false);
        setAmount(undefined);
        setDestination('');
        setExpiresIn(undefined);
        setDecoded(undefined);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri]);

  // Arkade pays only invoices that name an amount: say so on scan, and again on switching to it.
  const arkadeCannotPay = wallet instanceof LightningArkWallet && decoded?.num_satoshis === 0;
  useEffect(() => {
    if (arkadeCannotPay) presentAlert({ message: loc.lnd.amountRequired, hapticFeedback: HapticFeedbackTypes.NotificationError });
  }, [arkadeCannotPay, wallet, decoded]);

  const _keyboardDidShow = (): void => {
    setRenderWalletSelectionButtonHidden(true);
  };

  const _keyboardDidHide = (): void => {
    setRenderWalletSelectionButtonHidden(false);
  };

  useKeyboard({ onKeyboardDidShow: _keyboardDidShow, onKeyboardDidHide: _keyboardDidHide });

  const processInvoice = (data: string): void => {
    if (Lnurl.isLnurlAuth(data)) return processLnurlAuth(data);
    if (Lnurl.isLnurl(data)) return processLnurlPay(data);
    if (Lnurl.isLightningAddress(data)) return processLnurlPay(data);
    setParams({ uri: data });
  };

  const processLnurlAuth = useCallback(
    (data: string): void => {
      // Close the modal first, then navigate to LnurlAuth in the drawer
      goBack();
      setTimeout(() => {
        navigationRef.dispatch(
          CommonActions.navigate('LnurlAuth', {
            lnurl: data,
            walletID: walletID || wallet?.getID(),
          }),
        );
      }, 100);
    },
    [goBack, walletID, wallet],
  );

  const processLnurlPay = (data: string): void => {
    navigate('LnurlPay', {
      lnurl: data,
      walletID,
    });
  };

  const pay = async () => {
    if (!decoded || !wallet || !amount || !destination) {
      return null;
    }
    const generation = quoteGeneration.current;

    const isBiometricsEnabled = await isBiometricUseCapableAndEnabled();

    if (isBiometricsEnabled) {
      if (!(await unlockWithBiometrics())) {
        return;
      }
    }
    // The invoice or wallet changed during the prompt: this tap was for the old one.
    if (generation !== quoteGeneration.current) return;

    let amountSats: number = parseInt(amount, 10);
    switch (unit) {
      case BitcoinUnit.SATS:
        // amount is already in sats
        break;
      case BitcoinUnit.BTC:
        amountSats = btcToSatoshi(amount);
        break;
      case BitcoinUnit.LOCAL_CURRENCY:
        amountSats = btcToSatoshi(fiatToBTC(Number(amount)));
        break;
    }

    if (wallet instanceof LightningArkWallet && wallet.isInvoiceGeneratedByWallet(destination)) {
      triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
      return presentAlert({ message: loc.lnd.sameWalletAsInvoiceError });
    }

    // Ark confirm step: quote first, send the held quote on the second tap.
    if (wallet instanceof LightningArkWallet && !heldQuote && !wallet.isAddressValid(destination)) {
      setIsLoading(true);
      try {
        const quote = await wallet.quoteSend(destination);
        if (generation === quoteGeneration.current) setHeldQuote(quote);
      } catch (Err) {
        console.log(errorMessage(Err));
        triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
        presentAlert({ message: arkErrorMessage(Err) });
      } finally {
        setIsLoading(false);
      }
      return;
    }

    setIsLoading(true);

    // an Ark address sets decoded = {} with no invoice to expire
    const expiryTimeMs = decoded.timestamp !== undefined ? (decoded.timestamp + (decoded.expiry ?? 0)) * 1000 : Infinity;
    if (+new Date() > expiryTimeMs) {
      setIsLoading(false);
      triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
      return presentAlert({ message: loc.lnd.errorInvoiceExpired });
    }

    const currentUserInvoices = wallet.user_invoices_raw; // not fetching invoices, as we assume they were loaded previously
    if (currentUserInvoices.some(i => i.payment_hash === decoded.payment_hash)) {
      setIsLoading(false);
      triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
      return presentAlert({ message: loc.lnd.sameWalletAsInvoiceError });
    }

    try {
      if (wallet instanceof LightningArkWallet && heldQuote && !wallet.isAddressValid(destination)) {
        // Accept exactly the confirmed object — never a re-quote. Past
        // `quote.meta.expiresAt` the client throws `QuoteExpired`: expiry is a UI
        // state (drop and re-quote), not an error to alert on as failure.
        try {
          await wallet.sendQuote(heldQuote);
        } catch (Err) {
          if ((Err as { name?: string })?.name === 'QuoteExpired') {
            setIsLoading(false);
            triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
            return presentAlert({ message: loc.lnd.quoteExpired });
          }
          throw Err;
        } finally {
          // Sent or not, this quote is spent: paying again takes a new one.
          dropHeldQuote();
        }
      } else {
        await wallet.payInvoice(destination, amountSats);
      }
    } catch (Err) {
      console.log(errorMessage(Err));
      if (Err instanceof PaymentInProgressError) {
        fetchAndSaveWalletTransactions(wallet.getID());
        presentAlert({ message: loc.lnd.paymentInProgress });
        return pop();
      }
      const message = arkErrorMessage(Err);
      // An Arkade address is paid by a plain send with no dedupe: a lost response can hide a payment that went through.
      const mayHaveSent = wallet instanceof LightningArkWallet && wallet.isAddressValid(destination) && !(Err instanceof ArkWalletError);
      triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
      presentAlert({ message: mayHaveSent ? `${message}\n\n${loc.lnd.arkadeSendCheck}` : message });
      // The button comes back only after the refresh, so the history can show the payment by then.
      if (mayHaveSent) await fetchAndSaveWalletTransactions(wallet.getID()).catch(() => {});
      setIsLoading(false);
      return;
    }

    navigate('Success', {
      amount: amountSats,
      amountUnit: BitcoinUnit.SATS,
      invoiceDescription: decoded.description,
    });
    fetchAndSaveWalletTransactions(wallet.getID());
  };

  const processTextForInvoice = (text: string): void => {
    if (
      (text && text.toLowerCase().startsWith('lnb')) ||
      text.toLowerCase().startsWith('lightning:lnb') ||
      text.toLowerCase().startsWith('ark1') ||
      Lnurl.isLnurl(text) ||
      Lnurl.isLightningAddress(text)
    ) {
      processInvoice(text);
    } else {
      setDecoded(undefined);
      setExpiresIn(undefined);
      setDestination(text);
    }
  };

  const shouldDisablePayButton = (): boolean => {
    if (arkadeCannotPay) return true;
    if (!decoded) {
      return true;
    } else {
      if (!amount) {
        return true;
      }
    }
    return !(parseInt(amount, 10) > 0);
  };

  const naviageToSelectWallet = (): void => {
    navigate('SelectWallet', { chainType: Chain.OFFCHAIN });
  };

  const renderWalletSelectionButton = (): React.ReactElement | undefined => {
    if (renderWalletSelectionButtonHidden || !wallet) return;
    const walletLabel = wallet.getLabel();
    return (
      <View style={styles.walletSelectRoot}>
        {!isLoading && (
          <TouchableOpacity accessibilityRole="button" style={styles.walletSelectTouch} onPress={naviageToSelectWallet}>
            <Text style={styles.walletSelectText}>{loc.wallets.select_wallet}</Text>
            <Icon name={direction === 'rtl' ? 'angle-left' : 'angle-right'} size={18} type="font-awesome" color="#9aa0aa" />
          </TouchableOpacity>
        )}
        <View style={styles.walletWrap}>
          <TouchableOpacity accessibilityRole="button" disabled={isLoading} style={styles.walletWrapTouch} onPress={naviageToSelectWallet}>
            <Text style={[styles.walletWrapLabel, stylesHook.walletWrapLabel]}>{walletLabel}</Text>
            <Text style={[styles.walletWrapBalance, stylesHook.walletWrapBalance]}>
              {formatBalanceWithoutSuffix(wallet.getBalance(), BitcoinUnit.SATS, false)}
            </Text>
            <Text style={[styles.walletWrapSats, stylesHook.walletWrapSats]}>{BitcoinUnit.SATS}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const getFees = (): string => {
    // Guard the amount, not just `decoded`: the Ark-address path sets
    // `decoded = {}` (truthy) and amountless invoices leave num_satoshis
    // 0/absent. The old `if (!decoded)` was safe only because getFees() used to
    // be called solely inside the `num_satoshis > 0` JSX guard; the fee value is
    // now hoisted unconditionally, so it must short-circuit here or
    // `undefined.toString()` throws.
    if (!decoded?.num_satoshis) return '';
    const num_satoshis = parseInt(decoded.num_satoshis.toString(), 10);

    // Arkade shows the quoted fee at the confirm step instead.
    if (wallet instanceof LightningArkWallet) return '';

    // LightningCustodianWallet (LndHub): keep the legacy hardcoded estimate.
    const min = Math.floor(num_satoshis * 0.003);
    const max = Math.floor(num_satoshis * 0.01) + 1;
    return `${min} ${BitcoinUnit.SATS} - ${max} ${BitcoinUnit.SATS}`;
  };

  const onBlur = (): void => {
    dropHeldQuote();
    processTextForInvoice(destination);
  };

  const onBarScanned = useCallback(
    (value: string): void => {
      if (!value) return;
      if (Lnurl.isLnurlAuth(value)) return processLnurlAuth(value);
      DeeplinkSchemaMatch.navigationRouteFor(
        { url: value },
        completionValue => {
          triggerHapticFeedback(HapticFeedbackTypes.NotificationSuccess);
          navigate(...completionValue);
        },
        { wallets, addWallet, saveToDisk, setSharedCosigner, preferredWalletID: wallet?.getID() },
      );
    },
    [navigate, processLnurlAuth, wallets, addWallet, saveToDisk, setSharedCosigner, wallet],
  );

  useEffect(() => {
    if (!openScanner) return;
    setParams({ openScanner: undefined });
    scanQRCode({ showFileImportButton: true }).then(result => {
      if (result.status === 'scanned') onBarScanned(result.data);
    });
  }, [openScanner, onBarScanned, scanQRCode, setParams]);

  const onChangeText = (text: string): void => {
    const trimmedText = text.trim();
    setDestination(trimmedText);
    dropHeldQuote();
    processTextForInvoice(trimmedText);
  };

  if (wallet === undefined || !wallet) {
    return (
      <View style={[styles.loadingIndicator, stylesHook.root]}>
        <BlueLoading />
      </View>
    );
  }

  const feeText = getFees();

  const showConfirm = wallet instanceof LightningArkWallet && heldQuote !== null;
  const quoteExpiresAt = heldQuote?.meta?.expiresAt;
  const quoteExpiry = typeof quoteExpiresAt === 'number' ? dayjs(quoteExpiresAt * 1000).format('LLL') : '';

  return (
    <SafeArea style={stylesHook.root}>
      <View style={[styles.root, stylesHook.root]}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustContentInsets
          automaticallyAdjustKeyboardInsets
          contentInsetAdjustmentBehavior="automatic"
          scrollToOverflowEnabled
        >
          <View style={styles.scrollMargin}>
            <AmountInput.AmountInput
              isLoading={isLoading}
              amount={amount}
              onAmountUnitChange={setUnit}
              onChangeText={setAmount}
              disabled={!isAmountInitiallyEmpty || !decoded || isLoading || (decoded.num_satoshis ?? 0) > 0 || arkadeCannotPay}
              unit={unit}
              inputAccessoryViewID={DismissKeyboardInputAccessoryViewID}
            />
          </View>

          <BlueCard>
            <AddressInput
              onChangeText={onChangeText}
              address={destination}
              isLoading={isLoading}
              placeholder={loc.lnd.placeholder}
              inputAccessoryViewID={DismissKeyboardInputAccessoryViewID}
              onBlur={onBlur}
              keyboardType="email-address"
              style={styles.addressInput}
            />
            <View style={styles.description}>
              <Text numberOfLines={0} style={styles.descriptionText}>
                {decoded !== undefined ? decoded.description : ''}
              </Text>
            </View>
            {expiresIn !== undefined && (
              <View>
                <Text style={stylesHook.expiresIn}>{expiresIn}</Text>
                {decoded && (decoded.num_satoshis ?? 0) > 0 && feeText !== '' && (
                  <Text style={stylesHook.expiresIn}>{loc.formatString(loc.lnd.potentialFee, { fee: feeText })}</Text>
                )}
              </View>
            )}
            <BlueCard>
              {isLoading ? (
                <View>
                  <ActivityIndicator />
                </View>
              ) : (
                <View>
                  {showConfirm && (
                    <View>
                      <Text style={stylesHook.expiresIn}>
                        {loc.formatString(loc.lnd.quoteFee, { fee: `${heldQuote?.fee} ${BitcoinUnit.SATS}` })}
                      </Text>
                      <Text style={stylesHook.expiresIn}>
                        {loc.formatString(loc.lnd.quoteTotal, { total: `${heldQuote?.total} ${BitcoinUnit.SATS}` })}
                      </Text>
                      {quoteExpiry !== '' && (
                        <Text style={stylesHook.expiresIn}>{loc.formatString(loc.lnd.quoteExpires, { time: quoteExpiry })}</Text>
                      )}
                    </View>
                  )}
                  <Button
                    title={showConfirm ? loc.lnd.confirmPayment : loc.lnd.payButton}
                    onPress={pay}
                    disabled={shouldDisablePayButton()}
                  />
                  {showConfirm && <Button title={loc._.cancel} onPress={() => dropHeldQuote()} disabled={shouldDisablePayButton()} />}
                </View>
              )}
            </BlueCard>
          </BlueCard>

          {renderWalletSelectionButton()}
        </ScrollView>
      </View>
      <DismissKeyboardInputAccessory />
    </SafeArea>
  );
};

export default ScanLNDInvoice;

const styles = StyleSheet.create({
  walletSelectRoot: {
    marginBottom: 16,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  loadingIndicator: {
    flex: 1,
    justifyContent: 'center',
  },
  walletSelectTouch: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  walletSelectText: {
    color: '#9aa0aa',
    fontSize: 14,
    marginRight: 8,
  },
  walletWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 4,
  },
  walletWrapTouch: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  walletWrapLabel: {
    fontSize: 14,
  },
  walletWrapBalance: {
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 4,
    marginRight: 4,
  },
  walletWrapSats: {
    fontSize: 11,
    fontWeight: '600',
    textAlignVertical: 'bottom',
    marginTop: 2,
  },
  root: {
    flex: 1,
  },
  scroll: {
    flex: 1,
    justifyContent: 'space-between',
  },
  scrollMargin: {
    marginTop: 60,
  },
  description: {
    flexDirection: 'row',
    marginHorizontal: 16,
    alignItems: 'center',
    marginVertical: 0,
    borderRadius: 4,
  },
  descriptionText: {
    color: '#81868e',
    fontWeight: '500',
    fontSize: 14,
  },
  addressInput: {
    marginHorizontal: 16,
  },
});
