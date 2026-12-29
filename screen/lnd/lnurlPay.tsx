import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation, RouteProp, useLocale, useRoute } from '@react-navigation/native';
import React, { useEffect, useRef, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from '../../components/Icon';
import { btcToSatoshi, fiatToBTC, satoshiToBTC, satoshiToLocalCurrency } from '../../blue_modules/currency';
import triggerHapticFeedback, { HapticFeedbackTypes } from '../../blue_modules/hapticFeedback';
import BlueCard from '../../components/BlueCard';
import BlueText from '../../components/BlueText';
import Lnurl from '../../class/lnurl';
import type { LnurlPayServicePayload } from '../../class/lnurl';
import presentAlert from '../../components/Alert';
import * as AmountInput from '../../components/AmountInput';
import Button from '../../components/Button';
import SafeArea from '../../components/SafeArea';
import { useTheme } from '../../components/themes';
import prompt from '../../helpers/prompt';
import { unlockWithBiometrics, useBiometrics } from '../../hooks/useBiometrics';
import loc, { formatBalance, formatBalanceWithoutSuffix } from '../../loc';
import { BitcoinUnit, Chain } from '../../models/bitcoinUnits';
import { useStorage } from '../../hooks/context/useStorage';
import { DismissKeyboardInputAccessory, DismissKeyboardInputAccessoryViewID } from '../../components/DismissKeyboardInputAccessory';
import { LightningCustodianWallet } from '../../class/wallets/lightning-custodian-wallet';
import { ArkWalletError, LightningArkWallet, PaymentInProgressError } from '../../class/wallets/lightning-ark-wallet';
import { pop } from '../../NavigationService';
import { BlueSpacing20 } from '../../components/BlueSpacing';
import { BlueLoading } from '../../components/BlueLoading';
import { DetailViewStackParamList } from '../../navigation/DetailViewStackParamList';
import { errorMessage } from '../../helpers/errorMessage';
import { arkErrorMessage } from '../../helpers/arkErrorMessage';
import type { RouteQuote } from '@arkade-os/sdk';
import dayjs from 'dayjs';

const _cacheFiatToSat: Record<string, string> = {};

const LnurlPay: React.FC = () => {
  const { wallets, fetchAndSaveWalletTransactions } = useStorage();
  const { isBiometricUseCapableAndEnabled } = useBiometrics();
  const route = useRoute<RouteProp<DetailViewStackParamList, 'LnurlPay'>>();
  const { walletID, lnurl } = route.params;
  const wallet = wallets.find(w => w.getID() === walletID) as LightningCustodianWallet;
  const [unit, setUnit] = useState<BitcoinUnit>(wallet?.getPreferredBalanceUnit() ?? BitcoinUnit.BTC);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [_LN, setLN] = useState<Lnurl | undefined>();
  const [payButtonDisabled, setPayButtonDisabled] = useState<boolean>(true);
  const [payload, setPayload] = useState<LnurlPayServicePayload | undefined>();
  // What the chosen wallet can send to this payee, in sats.
  // `null`: nothing this wallet can send fits the payee's range.
  const [range, setRange] = useState<{ min: number; max: number } | null | undefined>();
  const { navigate } = useNavigation();
  const [amount, setAmount] = useState<string | undefined>();
  // Ark confirm step: the first tap quotes, the second sends that quote.
  const [held, setHeld] = useState<{ quote: RouteQuote; amountSats: number; pr?: string }>();
  // Bumped on every input change, so a quote or tap made for an older destination, wallet or amount is dropped.
  const quoteGeneration = useRef(0);
  useEffect(() => {
    quoteGeneration.current += 1;
    setHeld(undefined);
  }, [amount, unit, walletID, lnurl]);
  const { colors } = useTheme();
  const { direction } = useLocale();
  const stylesHook = StyleSheet.create({
    root: {
      backgroundColor: colors.background,
    },
    walletWrapLabel: {
      color: colors.buttonAlternativeTextColor,
    },
    walletWrapBalance: {
      color: colors.buttonAlternativeTextColor,
    },
    walletWrapSats: {
      color: colors.buttonAlternativeTextColor,
    },
  });

  useEffect(() => {
    if (lnurl) {
      const ln = new Lnurl(lnurl, AsyncStorage);
      ln.callLnurlPayService()
        .then(setPayload)
        .catch(error => {
          presentAlert({ message: error.message });
          pop();
        });
      setLN(ln);
      setIsLoading(false);
    }
  }, [lnurl]);

  useEffect(() => {
    setPayButtonDisabled(isLoading);
  }, [isLoading]);

  useEffect(() => {
    setRange(undefined);
    if (!payload) return;
    if (!(wallet instanceof LightningArkWallet)) return setRange({ min: payload.min, max: payload.max });
    let live = true;
    wallet
      .getLnurlPayRange({ minSendable: payload.min * 1000, maxSendable: payload.max * 1000, paymentOptions: payload.paymentOptions })
      .then(r => live && setRange(r));
    return () => {
      live = false;
    };
  }, [payload, wallet]);

  useEffect(() => {
    if (range) {
      let originalSatAmount: number | false;
      let newAmount: number | false | string = (originalSatAmount = range.min);
      if (!newAmount) {
        presentAlert({ message: 'Internal error: incorrect LNURL amount' });
        return;
      }
      switch (unit) {
        case BitcoinUnit.BTC:
          newAmount = satoshiToBTC(newAmount);
          break;
        case BitcoinUnit.LOCAL_CURRENCY:
          newAmount = satoshiToLocalCurrency(newAmount, false);
          _cacheFiatToSat[newAmount] = String(originalSatAmount);
          break;
      }
      setAmount(newAmount.toString());
    }
  }, [range, unit]);

  // The payee's Arkade rail on our operator, else the BOLT11 its service issues, whose success action the Lnurl keeps.
  const quoteOnArk = async (ark: LightningArkWallet, ln: Lnurl, amountSats: number, comment?: string) => {
    try {
      return { quote: await ark.quoteSend(Lnurl.findlnurl(lnurl) ?? lnurl.trim(), { amountSat: amountSats, comment }), amountSats };
    } catch (e) {
      console.log('[ARK] no Arkade rail for this LNURL:', errorMessage(e));
    }
    const { pr } = await ln.requestBolt11FromLnurlPayService(amountSats, comment);
    return { quote: await ark.quoteSend(pr), amountSats, pr };
  };

  const pay = async () => {
    if (!_LN || !amount) return;
    setPayButtonDisabled(true);
    const generation = quoteGeneration.current;

    const isBiometricsEnabled = await isBiometricUseCapableAndEnabled();
    if (isBiometricsEnabled) {
      if (!(await unlockWithBiometrics())) {
        setPayButtonDisabled(false);
        return;
      }
    }
    // The inputs changed during the prompt: this tap was for the old ones.
    if (generation !== quoteGeneration.current) {
      setPayButtonDisabled(false);
      return;
    }

    let amountSats: number;
    switch (unit) {
      case BitcoinUnit.SATS:
        amountSats = parseInt(amount, 10);
        break;
      case BitcoinUnit.BTC:
        amountSats = btcToSatoshi(amount);
        break;
      case BitcoinUnit.LOCAL_CURRENCY:
        if (_cacheFiatToSat[String(amount)]) {
          amountSats = parseInt(_cacheFiatToSat[amount], 10);
        } else {
          amountSats = btcToSatoshi(fiatToBTC(parseFloat(amount)));
        }
        break;
      default:
        throw new Error('Unknown unit type');
    }

    let mayHaveSent = false;
    try {
      let pr: string;
      if (wallet instanceof LightningArkWallet && held?.amountSats === amountSats) {
        try {
          await wallet.sendQuote(held.quote);
        } catch (e) {
          const expired = (e as { name?: string })?.name === 'QuoteExpired';
          // A failed Lightning quote is kept: a retry reuses its invoice, so a swap already paying it refuses the second send.
          // Not once that swap is over: every retry of the quote would only answer with it again.
          if (expired || !held.pr || (e instanceof ArkWalletError && e.final)) setHeld(undefined);
          if (expired) throw new Error(loc.lnd.quoteExpired);
          // The Arkade rail is a plain send with no dedupe: a lost response can hide a payment that went through.
          mayHaveSent = !held.pr && !(e instanceof ArkWalletError);
          throw e;
        }
        setHeld(undefined);
        if (!held.pr) {
          triggerHapticFeedback(HapticFeedbackTypes.NotificationSuccess);
          navigate('ScanLNDInvoiceRoot', {
            screen: 'Success',
            params: { amount: amountSats, amountUnit: BitcoinUnit.SATS, invoiceDescription: payload?.description },
          });
          fetchAndSaveWalletTransactions(walletID);
          setPayButtonDisabled(false);
          return;
        }
        pr = held.pr;
      } else {
        let comment: string | undefined;
        if (_LN.getCommentAllowed()) {
          comment = await prompt('Comment', '', { cancelable: false, type: 'plain-text' });
        }
        if (wallet instanceof LightningArkWallet) {
          const quoted = await quoteOnArk(wallet, _LN, amountSats, comment);
          if (generation === quoteGeneration.current) setHeld(quoted);
          setPayButtonDisabled(false);
          return;
        }
        pr = (await _LN.requestBolt11FromLnurlPayService(amountSats, comment)).pr;
        await wallet.payInvoice(pr);
      }
      const decoded = wallet.decodeInvoice(pr);
      setPayButtonDisabled(false);

      triggerHapticFeedback(HapticFeedbackTypes.NotificationSuccess);
      if (wallet.last_paid_invoice_result && wallet.last_paid_invoice_result.payment_preimage) {
        await _LN.storeSuccess(decoded.payment_hash, wallet.last_paid_invoice_result.payment_preimage);
      }

      navigate('ScanLNDInvoiceRoot', {
        screen: 'LnurlPaySuccess',
        params: {
          paymentHash: decoded.payment_hash,
          justPaid: true,
          fromWalletID: walletID,
        },
      });
      setIsLoading(false);
    } catch (err) {
      console.log((err as Error).message);
      if (err instanceof PaymentInProgressError) {
        // Saved now without its preimage so a restart keeps the success action; the history row completes it once settled.
        if (held?.pr) {
          const { payment_hash } = wallet.decodeInvoice(held.pr);
          await _LN.storeSuccess(payment_hash, '').catch(() => {});
          err.receipt.then(r => (r?.payment_preimage ? _LN.storeSuccess(payment_hash, r.payment_preimage) : undefined)).catch(() => {});
        }
        fetchAndSaveWalletTransactions(walletID);
        presentAlert({ message: loc.lnd.paymentInProgress });
        return pop();
      }
      const message = arkErrorMessage(err);
      setIsLoading(false);
      triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
      presentAlert({ message: mayHaveSent ? `${message}\n\n${loc.lnd.arkadeSendCheck}` : message });
      // The button comes back only after the refresh, so the history can show the payment by then.
      if (mayHaveSent) await fetchAndSaveWalletTransactions(walletID).catch(() => {});
      setPayButtonDisabled(false);
    }
  };

  const renderWalletSelectionButton = (
    <View style={styles.walletSelectRoot}>
      {!isLoading && (
        <TouchableOpacity
          accessibilityRole="button"
          style={styles.walletSelectTouch}
          onPress={() => navigate('SelectWallet', { chainType: Chain.OFFCHAIN })}
        >
          <Text style={styles.walletSelectText}>{loc.wallets.select_wallet}</Text>
          <Icon name={direction === 'rtl' ? 'angle-left' : 'angle-right'} size={18} type="font-awesome" color="#9aa0aa" />
        </TouchableOpacity>
      )}
      <View style={styles.walletWrap}>
        <TouchableOpacity
          accessibilityRole="button"
          style={styles.walletWrapTouch}
          onPress={() => navigate('SelectWallet', { chainType: Chain.OFFCHAIN })}
        >
          <Text style={[styles.walletWrapLabel, stylesHook.walletWrapLabel]}>{wallet.getLabel()}</Text>
          <Text style={[styles.walletWrapBalance, stylesHook.walletWrapBalance]}>
            {formatBalanceWithoutSuffix(wallet.getBalance(), BitcoinUnit.SATS, false)}
          </Text>
          <Text style={[styles.walletWrapSats, stylesHook.walletWrapSats]}>{BitcoinUnit.SATS}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const renderGotPayload = () => {
    return (
      <SafeArea>
        <ScrollView contentContainerStyle={styles.scrollviewContainer}>
          <BlueCard>
            <AmountInput.AmountInput
              isLoading={isLoading}
              amount={amount}
              onAmountUnitChange={setUnit}
              onChangeText={setAmount}
              disabled={range === null || range?.min === range?.max}
              unit={unit}
              inputAccessoryViewID={DismissKeyboardInputAccessoryViewID}
            />
            <DismissKeyboardInputAccessory />
            <BlueText style={styles.alignSelfCenter}>
              {range === null
                ? loc.lnd.lnurlNoRoute
                : loc.formatString(loc.lndViewInvoice.please_pay_between_and, {
                    min: formatBalance(range?.min ?? 0, unit),
                    max: formatBalance(range?.max ?? 0, unit),
                  })}
            </BlueText>
            <BlueSpacing20 />
            {payload?.image && (
              <>
                <Image style={styles.img} source={{ uri: payload?.image }} />
                <BlueSpacing20 />
              </>
            )}
            <BlueText style={styles.alignSelfCenter}>{payload?.description}</BlueText>
            <BlueText style={styles.alignSelfCenter}>{payload?.domain}</BlueText>
            <BlueSpacing20 />
            {held && (
              <>
                <BlueText style={styles.alignSelfCenter}>
                  {loc.formatString(loc.lnd.quoteFee, { fee: `${held.quote.fee} ${BitcoinUnit.SATS}` })}
                </BlueText>
                <BlueText style={styles.alignSelfCenter}>
                  {loc.formatString(loc.lnd.quoteTotal, { total: `${held.quote.total} ${BitcoinUnit.SATS}` })}
                </BlueText>
                {typeof held.quote.meta?.expiresAt === 'number' && (
                  <BlueText style={styles.alignSelfCenter}>
                    {loc.formatString(loc.lnd.quoteExpires, { time: dayjs(held.quote.meta.expiresAt * 1000).format('LLL') })}
                  </BlueText>
                )}
                <BlueSpacing20 />
              </>
            )}
            {range !== null &&
              (payButtonDisabled ? <BlueLoading /> : <Button title={held ? loc.lnd.confirmPayment : loc.lnd.payButton} onPress={pay} />)}
            {held && !payButtonDisabled && <Button title={loc._.cancel} onPress={() => setHeld(undefined)} />}
            <BlueSpacing20 />
          </BlueCard>
        </ScrollView>
        {renderWalletSelectionButton}
      </SafeArea>
    );
  };

  return isLoading || !wallet || (amount === undefined && range !== null) ? (
    <View style={[styles.root, stylesHook.root]}>
      <BlueLoading />
    </View>
  ) : (
    renderGotPayload()
  );
};

export default LnurlPay;

const styles = StyleSheet.create({
  scrollviewContainer: { justifyContent: 'space-around' },
  img: { width: 200, height: 200, alignSelf: 'center' },
  alignSelfCenter: {
    alignSelf: 'center',
  },
  root: {
    flex: 1,
    justifyContent: 'center',
  },
  walletSelectRoot: {
    alignItems: 'center',
    justifyContent: 'flex-end',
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
});
