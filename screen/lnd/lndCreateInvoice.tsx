import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigation, CommonActions, RouteProp, useFocusEffect, useLocale, useRoute } from '@react-navigation/native';
import { navigationRef, pop } from '../../NavigationService';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  useWindowDimensions,
  View,
} from 'react-native';
import Icon from '../../components/Icon';
import { btcToSatoshi, fiatToBTC, satoshiToBTC } from '../../blue_modules/currency';
import triggerHapticFeedback, { HapticFeedbackTypes } from '../../blue_modules/hapticFeedback';
import Lnurl from '../../class/lnurl';
import presentAlert from '../../components/Alert';
import * as AmountInput from '../../components/AmountInput';
import Button from '../../components/Button';
import CopyTextToClipboard from '../../components/CopyTextToClipboard';
import QRCode from '../../components/QRCode';
import Share from 'react-native-share';
import { useTheme } from '../../components/themes';
import { presentWalletExportReminder } from '../../helpers/presentWalletExportReminder';
import loc, { formatBalance, formatBalancePlain, formatBalanceWithoutSuffix } from '../../loc';
import { BitcoinUnit, Chain } from '../../models/bitcoinUnits';
import { useStorage } from '../../hooks/context/useStorage';
import { DismissKeyboardInputAccessory, DismissKeyboardInputAccessoryViewID } from '../../components/DismissKeyboardInputAccessory';
import { majorTomToGroundControl, tryToObtainPermissions } from '../../blue_modules/notifications';
import { BlueLoading } from '../../components/BlueLoading';
import { LightningArkWallet } from '../../class/wallets/lightning-ark-wallet';
import { LightningCustodianWallet } from '../../class/wallets/lightning-custodian-wallet';
import assert from 'assert';
import { scanQrHelper } from '../../helpers/scan-qr.ts';
import { LNDStackParamsList } from '../../navigation/LNDStackParamsList';
import type { TWallet } from '../../class/wallets/types';
import { errorMessage } from '../../helpers/errorMessage';

const LNDCreateInvoice = () => {
  const { wallets, saveToDisk, fetchAndSaveWalletTransactions } = useStorage();
  const { uri, walletID } = useRoute<RouteProp<LNDStackParamsList, 'LNDCreateInvoice'>>().params;
  const wallet = useRef(wallets.find(item => item.getID() === walletID));
  const { colors } = useTheme();
  const { navigate, goBack, setParams, isFocused } = useNavigation();
  const [unit, setUnit] = useState(wallet.current?.getPreferredBalanceUnit() || BitcoinUnit.BTC);
  const [amount, setAmount] = useState<string>();
  const { direction } = useLocale();
  const [renderWalletSelectionButtonHidden, setRenderWalletSelectionButtonHidden] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [description, setDescription] = useState('');
  const [lnurlParams, setLNURLParams] = useState<{ k1: string; callback: string; fixed: boolean; min: number; max: number }>();
  // Receive bounds from the discovered card (never from a constant). A
  // disabled side (null) means the flow is unavailable — hide it and say
  // why, not "amount out of range".
  const [receiveLimits, setReceiveLimits] = useState<{ min: number; max: number } | null | undefined>(undefined);
  const [unifiedAddress, setUnifiedAddress] = useState<{ lightningAddress?: string; lnurl: string }>();
  const { height } = useWindowDimensions();
  const isArk = wallet.current instanceof LightningArkWallet;

  const styleHooks = StyleSheet.create({
    scanRoot: {
      backgroundColor: colors.scanLabel,
    },
    scanClick: {
      color: colors.inverseForegroundColor,
    },
    walletNameText: {
      color: colors.buttonAlternativeTextColor,
    },
    walletNameBalance: {
      color: colors.buttonAlternativeTextColor,
    },
    walletNameSats: {
      color: colors.buttonAlternativeTextColor,
    },
    root: {
      backgroundColor: colors.elevated,
    },
    amount: {
      backgroundColor: colors.elevated,
    },
    fiat: {
      borderColor: colors.formBorder,
      borderBottomColor: colors.formBorder,
      backgroundColor: colors.inputBackgroundColor,
    },
  });

  const processLnurl = useCallback(
    async (data: string) => {
      setIsLoading(true);

      // lnurl-auth works with any wallet that can sign, so it is checked before the lightning wallet requirement
      if (Lnurl.isLnurlAuth(data)) {
        // Close the modal first, then navigate to LnurlAuth in the drawer
        goBack();
        setTimeout(() => {
          navigationRef.dispatch(
            CommonActions.navigate({
              name: 'LnurlAuth',
              params: {
                lnurl: data,
                walletID,
              },
            }),
          );
        }, 100);
        return;
      }

      if (!wallet.current) {
        triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
        presentAlert({ message: loc.wallets.no_ln_wallet_error });
        return goBack();
      }

      // decoding the lnurl
      const url = Lnurl.getUrlFromLnurl(data);

      // calling the url
      try {
        const resp = await fetch(String(url), { method: 'GET' });
        if (resp.status >= 300) {
          throw new Error('Bad response from server');
        }
        const reply = await resp.json();
        if (reply.status === 'ERROR') {
          throw new Error('Reply from server: ' + reply.reason);
        }

        if (reply.tag === Lnurl.TAG_PAY_REQUEST) {
          // we are here by mistake. user wants to SEND to lnurl-pay, but he is on a screen that creates
          // invoices (including through lnurl-withdraw)
          navigate('ScanLNDInvoiceRoot', {
            screen: 'LnurlPay',
            params: {
              lnurl: data,
              walletID,
            },
          });
          return;
        }

        if (reply.tag !== Lnurl.TAG_WITHDRAW_REQUEST) {
          throw new Error('Unsupported lnurl');
        }

        // amount that comes from lnurl is always in sats
        let newAmount = (reply.maxWithdrawable / 1000).toString();
        const sats = newAmount;
        switch (unit) {
          case BitcoinUnit.SATS:
            // nop
            break;
          case BitcoinUnit.BTC:
            newAmount = satoshiToBTC(+newAmount);
            break;
          case BitcoinUnit.LOCAL_CURRENCY:
            newAmount = formatBalancePlain(+newAmount, BitcoinUnit.LOCAL_CURRENCY);
            AmountInput.setCachedSatoshis(newAmount, sats);
            break;
        }

        // setting the invoice creating screen with the parameters
        setLNURLParams({
          k1: reply.k1,
          callback: reply.callback,
          fixed: reply.minWithdrawable === reply.maxWithdrawable,
          min: (reply.minWithdrawable || 0) / 1000,
          max: reply.maxWithdrawable / 1000,
        });
        setAmount(newAmount);
        setDescription(reply.defaultDescription);
        setIsLoading(false);
      } catch (Err) {
        Keyboard.dismiss();
        setIsLoading(false);
        triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
        presentAlert({ message: errorMessage(Err) });
      }
    },
    [goBack, navigate, unit, walletID],
  );

  useEffect(() => {
    const showSubscription = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', _keyboardDidShow);
    const hideSubscription = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', _keyboardDidHide);
    let cancelled = false;
    let stopWatching: (() => void) | undefined;
    if (wallet.current instanceof LightningArkWallet) {
      wallet.current.getReceiveLimits().then(limits => !cancelled && setReceiveLimits(limits));
      wallet.current.getUnifiedAddress().then(address => !cancelled && setUnifiedAddress(address));
      // A payment to the Unified address creates no invoice to poll, so watch the wallet itself
      wallet.current
        .subscribeToIncomingFunds(() => {
          // once an invoice is created this screen sits under its view, which watches its own payment
          if (!isFocused()) return;
          triggerHapticFeedback(HapticFeedbackTypes.NotificationSuccess);
          fetchAndSaveWalletTransactions(walletID);
          goBack();
        })
        .then(stop => (cancelled ? stop() : (stopWatching = stop)))
        .catch(error => console.log('[ARK] incoming funds watch failed:', errorMessage(error)));
    }
    return () => {
      cancelled = true;
      stopWatching?.();
      showSubscription.remove();
      hideSubscription.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renderReceiveDetails = async () => {
    try {
      wallet.current?.setUserHasSavedExport(true);
      await saveToDisk();
      if (uri) {
        processLnurl(uri);
      }
    } catch (e) {
      console.log(e);
    }
    setIsLoading(false);
  };

  useFocusEffect(
    useCallback(() => {
      const currentWallet = wallet.current;
      if (currentWallet) {
        if (currentWallet.getUserHasSavedExport()) {
          renderReceiveDetails();
        } else {
          presentWalletExportReminder()
            .then(() => {
              renderReceiveDetails();
            })
            .catch(() => {
              pop();
              navigate('WalletExport', {
                walletID: currentWallet.getID(),
              });
            });
        }
      } else {
        triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
        presentAlert({ message: loc.wallets.add_ln_wallet_first });
        goBack();
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wallet]),
  );

  const _keyboardDidShow = () => {
    setRenderWalletSelectionButtonHidden(true);
  };

  const _keyboardDidHide = () => {
    setRenderWalletSelectionButtonHidden(false);
  };

  const createInvoice = async () => {
    setIsLoading(true);
    try {
      let invoiceAmount: string | number = amount ?? 0;
      switch (unit) {
        case BitcoinUnit.SATS:
          invoiceAmount = parseInt(String(invoiceAmount), 10); // basically nop
          break;
        case BitcoinUnit.BTC:
          invoiceAmount = btcToSatoshi(invoiceAmount);
          break;
        case BitcoinUnit.LOCAL_CURRENCY:
          // trying to fetch cached sat equivalent for this fiat amount
          invoiceAmount = AmountInput.getCachedSatoshis(String(invoiceAmount)) || btcToSatoshi(fiatToBTC(+invoiceAmount));
          break;
      }

      if (lnurlParams) {
        invoiceAmount = +invoiceAmount;
        const { min, max } = lnurlParams;
        if (invoiceAmount < min || invoiceAmount > max) {
          let text;
          if (invoiceAmount < min) {
            text =
              unit === BitcoinUnit.SATS
                ? loc.formatString(loc.receive.minSats, { min })
                : loc.formatString(loc.receive.minSatsFull, { min, currency: formatBalance(min, unit) });
          } else {
            text =
              unit === BitcoinUnit.SATS
                ? loc.formatString(loc.receive.maxSats, { max })
                : loc.formatString(loc.receive.maxSatsFull, { max, currency: formatBalance(max, unit) });
          }
          triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
          presentAlert({ message: text });
          setIsLoading(false);
          return;
        }
      }

      assert(wallet.current instanceof LightningArkWallet || wallet.current instanceof LightningCustodianWallet);

      // LNURL server bounds pre-check (Ark only): addInvoice() enforces the same,
      // but the screen owes a disabled-side message rather than a range error.
      if (wallet.current instanceof LightningArkWallet && !lnurlParams) {
        const limits = await wallet.current.getReceiveLimits();
        if (!limits) {
          triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
          presentAlert({ message: loc.lnd.receiveUnavailable });
          setIsLoading(false);
          return;
        }
        if (+invoiceAmount < limits.min || +invoiceAmount > limits.max) {
          const text =
            +invoiceAmount < limits.min
              ? loc.formatString(loc.receive.minSats, { min: limits.min })
              : loc.formatString(loc.receive.maxSats, { max: limits.max });
          triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
          presentAlert({ message: text });
          setIsLoading(false);
          return;
        }
      }

      const invoiceRequest = await wallet.current.addInvoice(+invoiceAmount, description);
      triggerHapticFeedback(HapticFeedbackTypes.NotificationSuccess);

      // lets decode payreq and subscribe groundcontrol so we can receive push notification when our invoice is paid
      const decoded = await wallet.current.decodeInvoice(invoiceRequest);
      tryToObtainPermissions()
        .then(res => majorTomToGroundControl([], [decoded.payment_hash], []))
        .catch(err => console.error(err.message));

      // send to lnurl-withdraw callback url if that exists
      if (lnurlParams) {
        const { callback, k1 } = lnurlParams;
        const callbackUrl = callback + (callback.indexOf('?') !== -1 ? '&' : '?') + 'k1=' + k1 + '&pr=' + invoiceRequest;

        const resp = await fetch(callbackUrl, { method: 'GET' });
        if (resp.status >= 300) {
          const text = await resp.text();
          throw new Error(text);
        }
        const reply = await resp.json();

        if (reply.status === 'ERROR') {
          throw new Error('Reply from server: ' + reply.reason);
        }
      }

      setTimeout(async () => {
        assert(wallet.current instanceof LightningArkWallet || wallet.current instanceof LightningCustodianWallet);
        // wallet object doesnt have this fresh invoice in its internals, so we refetch it and only then save
        await wallet.current.fetchUserInvoices();
        await saveToDisk();
      }, 1000);

      navigate('LNDViewInvoice', {
        invoice: invoiceRequest,
        walletID: wallet.current.getID(),
      });
    } catch (Err) {
      triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
      setIsLoading(false);
      presentAlert({ message: errorMessage(Err) });
    }
  };

  const renderCreateButton = () => {
    return (
      <View style={styles.createButton}>
        {isLoading ? (
          <ActivityIndicator />
        ) : (
          <Button disabled={!(amount && +amount > 0)} onPress={createInvoice} title={loc.send.details_create} />
        )}
      </View>
    );
  };

  const renderReceiveLimitsHint = () => {
    if (!(wallet.current instanceof LightningArkWallet) || lnurlParams) return null;
    if (receiveLimits === undefined) return null;
    if (receiveLimits === null) return <Text style={styles.limitsHint}>{loc.lnd.receiveUnavailable}</Text>;
    return (
      <Text style={styles.limitsHint}>{loc.formatString(loc.lnd.receiveLimits, { min: receiveLimits.min, max: receiveLimits.max })}</Text>
    );
  };

  const renderUnifiedAddress = () => {
    if (!unifiedAddress || lnurlParams) return null;
    // Without a name, the LNURL itself is what can be copied and shared
    const address = unifiedAddress.lightningAddress ?? unifiedAddress.lnurl;
    const qrSize = Math.round(height / 4);
    return (
      <>
        {/* The screen does not scroll: the QR gives way to the keyboard so the amount and the Create button stay visible */}
        {renderWalletSelectionButtonHidden ? null : (
          <View style={styles.unifiedAddressQR}>
            <QRCode value={`LIGHTNING:${unifiedAddress.lnurl}`} size={qrSize} logoSize={qrSize / 4} />
          </View>
        )}
        <Text style={styles.limitsHint}>{loc.lnd.unifiedAddress}</Text>
        <View style={styles.unifiedAddressRow}>
          <View style={styles.unifiedAddressText}>
            <CopyTextToClipboard text={address} truncated={!unifiedAddress.lightningAddress} style={styles.unifiedAddress} selectable />
          </View>
          <TouchableOpacity
            onPress={() => Share.open({ message: address }).catch(error => console.log(error))}
            accessibilityRole="button"
            accessibilityLabel={loc.receive.details_share}
          >
            <Icon name="share-alternative" type="entypo" size={18} color="#81868e" />
          </TouchableOpacity>
        </View>
      </>
    );
  };

  const navigateToScanQRCode = async () => {
    const data = await scanQrHelper();
    if (data) {
      await processLnurl(data);
    }
  };

  const renderScanClickable = () => {
    return (
      <TouchableOpacity
        disabled={isLoading}
        onPress={navigateToScanQRCode}
        style={[styles.scanRoot, styleHooks.scanRoot]}
        accessibilityRole="button"
        accessibilityLabel={loc.send.details_scan}
        accessibilityHint={loc.send.details_scan_hint}
      >
        <Image style={{}} source={require('../../img/scan-white.png')} />
        <Text style={[styles.scanClick, styleHooks.scanClick]}>{loc.send.details_scan}</Text>
      </TouchableOpacity>
    );
  };

  const navigateToSelectWallet = () => {
    navigate('SelectWallet', { onWalletSelect, chainType: Chain.OFFCHAIN });
  };

  const renderWalletSelectionButton = () => {
    if (renderWalletSelectionButtonHidden) return;
    return (
      <View style={styles.walletRoot}>
        {!isLoading && (
          <TouchableOpacity accessibilityRole="button" style={styles.walletChooseWrap} onPress={navigateToSelectWallet}>
            <Text style={styles.walletChooseText}>{loc.wallets.select_wallet}</Text>
            <Icon name={direction === 'rtl' ? 'angle-left' : 'angle-right'} size={18} type="font-awesome" color="#9aa0aa" />
          </TouchableOpacity>
        )}
        <View style={styles.walletNameWrap}>
          <TouchableOpacity accessibilityRole="button" style={styles.walletNameTouch} onPress={navigateToSelectWallet}>
            <Text style={[styles.walletNameText, styleHooks.walletNameText]}>{wallet.current?.getLabel()}</Text>
            <Text style={[styles.walletNameBalance, styleHooks.walletNameBalance]}>
              {formatBalanceWithoutSuffix(wallet.current?.getBalance(), BitcoinUnit.SATS, false)}
            </Text>
            <Text style={[styles.walletNameSats, styleHooks.walletNameSats]}>{BitcoinUnit.SATS}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const onWalletSelect = (selectedWallet: TWallet) => {
    setParams({ walletID: selectedWallet.getID() });
    pop();
  };

  if (!wallet.current) {
    return (
      <View style={[styles.root, styleHooks.root]}>
        <BlueLoading />
      </View>
    );
  }

  return (
    <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
      <View style={[styles.root, styleHooks.root]}>
        <View style={[styles.amount, styleHooks.amount]}>
          <AmountInput.AmountInput
            isLoading={isLoading}
            amount={amount}
            onAmountUnitChange={setUnit}
            onChangeText={setAmount}
            disabled={isLoading || (lnurlParams && lnurlParams.fixed)}
            unit={unit}
            inputAccessoryViewID={DismissKeyboardInputAccessoryViewID}
          />
          {/* The Arkade invoice comes from the LNURL server with its own description */}
          {isArk ? (
            lnurlParams ? null : (
              <View style={styles.scanAlone}>{renderScanClickable()}</View>
            )
          ) : (
            <View style={[styles.fiat, styleHooks.fiat]}>
              <TextInput
                onChangeText={setDescription}
                placeholder={loc.receive.details_label}
                value={description}
                numberOfLines={1}
                placeholderTextColor="#81868e"
                style={styles.fiat2}
                editable={!isLoading}
                onSubmitEditing={Keyboard.dismiss}
                inputAccessoryViewID={DismissKeyboardInputAccessoryViewID}
              />
              {lnurlParams ? null : renderScanClickable()}
            </View>
          )}
          <DismissKeyboardInputAccessory />
          {renderReceiveLimitsHint()}
          {renderUnifiedAddress()}
          {renderCreateButton()}
        </View>
        {renderWalletSelectionButton()}
      </View>
    </TouchableWithoutFeedback>
  );
};

const styles = StyleSheet.create({
  createButton: {
    marginHorizontal: 16,
    marginVertical: 16,
    minHeight: 45,
  },
  scanRoot: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
    marginHorizontal: 4,
  },
  scanClick: {
    marginLeft: 4,
  },
  walletRoot: {
    marginBottom: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  walletChooseWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  walletChooseText: {
    color: '#9aa0aa',
    fontSize: 14,
    marginRight: 8,
  },
  walletNameWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 4,
  },
  walletNameTouch: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  walletNameText: {
    fontSize: 14,
  },
  walletNameBalance: {
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 8,
    marginRight: 4,
  },
  walletNameSats: {
    fontSize: 11,
    fontWeight: '600',
    textAlignVertical: 'bottom',
    marginTop: 2,
  },
  root: {
    flex: 1,
    justifyContent: 'space-between',
  },
  amount: {
    flex: 1,
  },
  fiat: {
    flexDirection: 'row',
    borderWidth: 1.0,
    borderBottomWidth: 0.5,
    minHeight: 44,
    height: 44,
    marginHorizontal: 20,
    alignItems: 'center',
    marginVertical: 8,
    borderRadius: 4,
  },
  fiat2: {
    flex: 1,
    marginHorizontal: 8,
    minHeight: 33,
    fontSize: 15,
    lineHeight: 19,
    color: '#81868e',
  },
  scanAlone: {
    alignItems: 'center',
    marginVertical: 8,
  },
  limitsHint: {
    marginHorizontal: 20,
    marginTop: 8,
    fontSize: 13,
    color: '#81868e',
    textAlign: 'center',
  },
  unifiedAddressQR: {
    alignItems: 'center',
    marginTop: 16,
  },
  unifiedAddressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 20,
    marginTop: 4,
  },
  unifiedAddressText: {
    flexShrink: 1,
  },
  unifiedAddress: {
    marginRight: 8,
    fontSize: 15,
    color: '#81868e',
    textAlign: 'center',
  },
});

export default LNDCreateInvoice;
LNDCreateInvoice.routeName = 'LNDCreateInvoice';
