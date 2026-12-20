import React, { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import BigNumber from 'bignumber.js';
import * as bitcoin from 'bitcoinjs-lib';
import BlueCard from '../../components/BlueCard';
import { formatTransactionOutput } from '../../helpers/formatTransactionOutput';
import BlueText from '../../components/BlueText';
import { BitcoinUnit } from '../../models/bitcoinUnits';
import loc, { formatBalance, formatBalanceWithoutSuffix } from '../../loc';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import presentAlert from '../../components/Alert';
import { useTheme } from '../../components/themes';
import Button from '../../components/Button';
import triggerHapticFeedback, { HapticFeedbackTypes } from '../../blue_modules/hapticFeedback';
import SafeArea from '../../components/SafeArea';
import { satoshiToBTC, satoshiToLocalCurrency } from '../../blue_modules/currency';
import * as BlueElectrum from '../../blue_modules/BlueElectrum';
import { unlockWithBiometrics, useBiometrics } from '../../hooks/useBiometrics';
import { TWallet, CreateTransactionTarget } from '../../class/wallets/types';
import PayjoinTransaction from '../../class/payjoin-transaction';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SendDetailsStackParamList } from '../../navigation/SendDetailsStackParamList';
import { ContactList } from '../../class/contact-list';
import { useStorage } from '../../hooks/context/useStorage';
import { HDSegwitBech32Wallet } from '../../class/wallets/hd-segwit-bech32-wallet';
import { useSettings } from '../../hooks/context/useSettings';
import { majorTomToGroundControl } from '../../blue_modules/notifications';
import { errorMessage } from '../../helpers/errorMessage';
import { isHandset, isIOS26OrHigher } from '../../blue_modules/environment';

enum ActionType {
  SET_LOADING = 'SET_LOADING',
  SET_PAYJOIN_ENABLED = 'SET_PAYJOIN_ENABLED',
  SET_BUTTON_DISABLED = 'SET_BUTTON_DISABLED',
}

type Action =
  | { type: ActionType.SET_LOADING; payload: boolean }
  | { type: ActionType.SET_PAYJOIN_ENABLED; payload: boolean }
  | { type: ActionType.SET_BUTTON_DISABLED; payload: boolean };

interface State {
  isLoading: boolean;
  isPayjoinEnabled: boolean;
  isButtonDisabled: boolean;
}

const initialState: State = {
  isLoading: false,
  isPayjoinEnabled: false,
  isButtonDisabled: false,
};

const reducer = (state: State, action: Action): State => {
  switch (action.type) {
    case ActionType.SET_LOADING:
      return { ...state, isLoading: action.payload };
    case ActionType.SET_PAYJOIN_ENABLED:
      return { ...state, isPayjoinEnabled: action.payload };
    case ActionType.SET_BUTTON_DISABLED:
      return { ...state, isButtonDisabled: action.payload };
    default:
      return state;
  }
};

type ConfirmRouteProp = RouteProp<SendDetailsStackParamList, 'Confirm'>;
type ConfirmNavigationProp = NativeStackNavigationProp<SendDetailsStackParamList, 'Confirm'>;

const Confirm: React.FC = () => {
  const { wallets, fetchAndSaveWalletTransactions, counterpartyMetadata } = useStorage();
  const { isElectrumDisabled } = useSettings();
  const { isBiometricUseCapableAndEnabled } = useBiometrics();
  const navigation = useNavigation<ConfirmNavigationProp>();
  const route = useRoute<ConfirmRouteProp>(); // Get the route and its params
  const {
    recipients,
    targets,
    walletID,
    fee,
    memo,
    tx,
    satoshiPerByte,
    psbt,
    payjoinUrl,
    payjoinAddress,
    payjoinDisableOutputSubstitution,
  } = route.params; // Destructure params
  // only the recipient the BIP21 `pj=` came with may be payjoined; gone (edited address, batch without it) → no payjoin
  const paymentScript = useMemo(() => PayjoinTransaction.paymentScriptFor(recipients, payjoinAddress), [recipients, payjoinAddress]);

  const [state, dispatch] = useReducer(reducer, initialState);
  const { navigate, setOptions, goBack } = navigation;
  const wallet = wallets.find((w: TWallet) => w.getID() === walletID) as TWallet;
  const feeSatoshi = new BigNumber(fee).multipliedBy(100000000).toNumber();
  const { colors } = useTheme();

  useEffect(() => {
    if (!wallet) {
      goBack();
    }
  }, [wallet, goBack]);

  const stylesHook = useMemo(
    () => ({
      transactionDetailsTitle: {
        color: colors.foregroundColor,
      },
      transactionDetailsSubtitle: {
        color: colors.feeText,
      },
      transactionAmountFiat: {
        color: colors.feeText,
      },
      txDetails: {
        backgroundColor: colors.lightButton,
      },
      valueValue: {
        color: colors.alternativeTextColor2,
      },
      valueUnit: {
        color: colors.buttonTextColor,
      },
      root: {
        backgroundColor: colors.elevated,
      },
      payjoinWrapper: {
        backgroundColor: colors.buttonDisabledBackgroundColor,
      },
      addressSection: {
        color: colors.alternativeTextColor2,
      },
    }),
    [
      colors.foregroundColor,
      colors.feeText,
      colors.lightButton,
      colors.alternativeTextColor2,
      colors.buttonTextColor,
      colors.elevated,
      colors.buttonDisabledBackgroundColor,
    ],
  );

  const biometricCapabilityRef = useRef(isBiometricUseCapableAndEnabled);

  useEffect(() => {
    biometricCapabilityRef.current = isBiometricUseCapableAndEnabled;
  }, [isBiometricUseCapableAndEnabled]);

  const handleOpenCreateTransaction = useCallback(async () => {
    if (await biometricCapabilityRef.current()) {
      if (!(await unlockWithBiometrics())) {
        return;
      }
    }
    navigate('CreateTransaction', {
      fee,
      recipients,
      memo,
      tx,
      satoshiPerByte,
      feeSatoshi,
    });
  }, [navigate, fee, recipients, memo, tx, satoshiPerByte, feeSatoshi]);

  const HeaderRightButton = useMemo(
    () => (
      <Pressable
        accessibilityRole="button"
        testID="TransactionDetailsButton"
        style={({ pressed }) => [styles.txDetails, stylesHook.txDetails, pressed && styles.txDetailsPressed]}
        onPress={handleOpenCreateTransaction}
      >
        <Text style={[styles.txText, stylesHook.valueUnit]}>{loc.send.create_details}</Text>
      </Pressable>
    ),
    [stylesHook.txDetails, stylesHook.valueUnit, handleOpenCreateTransaction],
  );

  const renderHeaderRight = useCallback(() => HeaderRightButton, [HeaderRightButton]);

  useEffect(() => {
    console.log('send/confirm - useEffect');
    console.log('address = ', recipients);
  }, [recipients]);

  useEffect(() => {
    setOptions({
      headerRight: renderHeaderRight,
      ...(isIOS26OrHigher && isHandset
        ? {
            unstable_headerRightItems: () => [
              {
                type: 'button',
                label: loc.send.create_details,
                identifier: 'TransactionDetailsButton',
                onPress: handleOpenCreateTransaction,
              },
            ],
          }
        : {}),
    });
  }, [handleOpenCreateTransaction, renderHeaderRight, setOptions]);

  const handleSendTransaction = async () => {
    dispatch({ type: ActionType.SET_BUTTON_DISABLED, payload: true });
    dispatch({ type: ActionType.SET_LOADING, payload: true });
    try {
      // Perform biometric authentication first
      if (await isBiometricUseCapableAndEnabled()) {
        if (!(await unlockWithBiometrics())) {
          // Stop execution if biometric unlock fails
          dispatch({ type: ActionType.SET_LOADING, payload: false });
          dispatch({ type: ActionType.SET_BUTTON_DISABLED, payload: false });
          return;
        }
      }

      const txidsToWatch = [];
      let txid = bitcoin.Transaction.fromHex(tx).getId();
      let feeBtc = Number(fee);
      let payjoinNotUsed = false;
      if (!state.isPayjoinEnabled) {
        // Only broadcast the transaction after biometrics pass
        const result = await broadcastTransaction(tx);
        if (!result) {
          dispatch({ type: ActionType.SET_LOADING, payload: false });
          dispatch({ type: ActionType.SET_BUTTON_DISABLED, payload: false });
          return;
        }
      } else {
        const payJoinWallet = new PayjoinTransaction(psbt, (txHex: string) => broadcastTransaction(txHex), wallet as HDSegwitBech32Wallet);
        if (!paymentScript) {
          throw new Error('Invalid payment script');
        }
        const payjoinClient = payJoinWallet.createClient(paymentScript, payjoinUrl as string, {
          ...payJoinWallet.payjoinParameters(satoshiPerByte),
          ...(payjoinDisableOutputSubstitution ? { disableOutputSubstitution: true } : {}),
        });
        try {
          await payjoinClient.run();
        } catch (error) {
          // the client already broadcast the plain (non-payjoin) tx: payment went through, just not as payjoin
          if (!payJoinWallet.wasOriginalBroadcast()) throw error;
          console.warn('payjoin failed, original transaction broadcast instead:', errorMessage(error));
          payjoinNotUsed = true;
        }
        const payjoinPsbt = payJoinWallet.getPayjoinPsbt();
        if (payjoinPsbt) {
          // the payjoin tx is the one that went out; Success and the block explorer link must point at it
          const sent = payJoinWallet.getSentTransaction();
          txid = sent.txid;
          feeBtc = Number(sent.fee) / 100000000;
          txidsToWatch.push(txid);
        }
      }

      txidsToWatch.push(bitcoin.Transaction.fromHex(tx).getId());
      majorTomToGroundControl([], [], txidsToWatch);
      let amount = 0;
      for (const recipient of recipients) {
        if (recipient.value) {
          amount += Number(recipient.value);
        }
      }

      amount = Number(formatBalanceWithoutSuffix(amount, BitcoinUnit.BTC, false));
      triggerHapticFeedback(HapticFeedbackTypes.NotificationSuccess);
      navigate('Success', {
        fee: feeBtc,
        amount,
        txid,
      });
      if (payjoinNotUsed) {
        presentAlert({ message: loc.send.payjoin_not_used });
      }

      dispatch({ type: ActionType.SET_LOADING, payload: false });

      await new Promise(resolve => setTimeout(resolve, 3000)); // sleep to make sure network propagates
      fetchAndSaveWalletTransactions(walletID);
    } catch (error) {
      triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
      dispatch({ type: ActionType.SET_LOADING, payload: false });
      dispatch({ type: ActionType.SET_BUTTON_DISABLED, payload: false });
      presentAlert({ message: errorMessage(error) });
    }
  };

  const broadcastTransaction = async (transaction: string) => {
    if (!(await BlueElectrum.ensureConnected())) {
      throw new Error(loc.errors.network);
    }

    const result = await wallet.broadcastTx(transaction);
    if (!result) {
      throw new Error(loc.errors.broadcast);
    }

    return result;
  };

  const shortenContactName = (name: string): string => {
    if (name.length < 20) return name;
    return name.substr(0, 10) + '...' + name.substr(name.length - 10, 10);
  };

  const renderItem = ({ index, item }: { index: number; item: CreateTransactionTarget }) => {
    // first, trying to find if this destination is to a PaymentCode, and if it is - get its local alias
    let contact: string = '';
    try {
      const cl = new ContactList();
      if (targets?.[index]?.address && cl.isPaymentCodeValid(targets[index].address!)) {
        // this is why we need `targets` in this screen.
        // in case address was a payment code, and it got turned into a regular address, we need to display the PC as well
        contact = targets[index].address!;
        if (counterpartyMetadata?.[contact].label) {
          contact = counterpartyMetadata?.[contact].label;
        }

        contact = shortenContactName(contact);
      }
    } catch (_) {}

    return (
      <>
        <View style={styles.valueWrap}>
          <Text testID="TransactionValue" style={[styles.valueValue, stylesHook.valueValue]}>
            {item.value != null ? satoshiToBTC(item.value) : null}
          </Text>
          <Text style={[styles.valueUnit, stylesHook.valueValue]}>{' ' + loc.units[BitcoinUnit.BTC]}</Text>
        </View>
        <Text style={[styles.transactionAmountFiat, stylesHook.transactionAmountFiat]}>
          {item.value != null ? satoshiToLocalCurrency(item.value) : null}
        </Text>
        <BlueCard>
          <Text style={[styles.transactionDetailsTitle, stylesHook.transactionDetailsTitle]}>{loc.send.create_to}</Text>
          <Text selectable testID="TransactionAddress" style={[styles.transactionDetailsSubtitle, stylesHook.transactionDetailsSubtitle]}>
            {item.address ? (
              <>
                <Text style={stylesHook.addressSection}>{item.address.slice(0, 6)}</Text>
                <Text>{item.address.slice(6, -6)}</Text>
                <Text style={stylesHook.addressSection}>{item.address.slice(-6)}</Text>
              </>
            ) : (
              formatTransactionOutput(item)
            )}
          </Text>
          {contact ? <Text style={[styles.transactionDetailsSubtitle, stylesHook.transactionDetailsSubtitle]}>[{contact}]</Text> : null}
        </BlueCard>
        {recipients.length > 1 && (
          <BlueText style={styles.valueOf}>{loc.formatString(loc._.of, { number: index + 1, total: recipients.length })}</BlueText>
        )}
      </>
    );
  };

  const renderSeparator = () => {
    return <View style={styles.separator} />;
  };

  return (
    <SafeArea style={[styles.root, stylesHook.root]}>
      <View style={styles.cardTop}>
        <FlatList<CreateTransactionTarget>
          style={styles.outputList}
          extraData={recipients}
          data={recipients}
          renderItem={renderItem}
          keyExtractor={(_item, index) => `${index}`}
          ItemSeparatorComponent={renderSeparator}
        />
        {!!payjoinUrl && !!paymentScript && (
          <View style={styles.cardContainer}>
            <BlueCard>
              <View style={[styles.payjoinWrapper, stylesHook.payjoinWrapper]}>
                <Text style={styles.payjoinText}>Payjoin</Text>
                <Switch
                  testID="PayjoinSwitch"
                  value={state.isPayjoinEnabled}
                  onValueChange={value => dispatch({ type: ActionType.SET_PAYJOIN_ENABLED, payload: value })}
                />
              </View>
            </BlueCard>
          </View>
        )}
      </View>
      <View style={styles.cardBottom}>
        <BlueCard>
          <Text style={styles.cardText} testID="TransactionFee">
            {loc.send.create_fee}: {formatBalance(feeSatoshi, BitcoinUnit.BTC)} ({satoshiToLocalCurrency(feeSatoshi)})
          </Text>
          {state.isLoading ? (
            <ActivityIndicator />
          ) : (
            <Button
              disabled={isElectrumDisabled || state.isButtonDisabled}
              onPress={handleSendTransaction}
              title={loc.send.confirm_sendNow}
            />
          )}
        </BlueCard>
      </View>
    </SafeArea>
  );
};

export default Confirm;

const styles = StyleSheet.create({
  outputList: { width: '100%' },
  transactionDetailsTitle: {
    fontWeight: '500',
    fontSize: 17,
    marginBottom: 2,
  },
  transactionDetailsSubtitle: {
    fontWeight: '500',
    fontSize: 15,
    marginBottom: 20,
  },
  transactionAmountFiat: {
    fontWeight: '500',
    fontSize: 15,
    marginVertical: 8,
    textAlign: 'center',
  },
  valueWrap: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  valueValue: {
    fontSize: 36,
    fontWeight: '700',
  },
  valueUnit: {
    fontSize: 16,
    marginHorizontal: 4,
    paddingBottom: 6,
    fontWeight: '600',
    alignSelf: 'flex-end',
  },
  valueOf: {
    alignSelf: 'flex-end',
    marginRight: 18,
    marginVertical: 8,
  },
  separator: {
    height: 0.5,
    margin: 16,
  },
  root: {
    paddingTop: 19,
    justifyContent: 'space-between',
  },
  cardTop: {
    flexGrow: 8,
    marginTop: 16,
    alignItems: 'center',
    maxHeight: '70%',
  },
  cardBottom: {
    flexGrow: 2,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  cardContainer: {
    flexGrow: 1,
    width: '100%',
  },
  cardText: {
    flexDirection: 'row',
    color: '#37c0a1',
    fontSize: 14,
    marginVertical: 8,
    marginHorizontal: 24,
    paddingBottom: 6,
    fontWeight: '500',
    alignSelf: 'center',
  },
  txDetails: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 80,
    borderRadius: 8,
    height: 38,
  },
  txDetailsPressed: {
    opacity: 0.7,
  },
  txText: {
    fontSize: 15,
    fontWeight: '600',
  },
  payjoinWrapper: {
    flexDirection: 'row',
    padding: 8,
    borderRadius: 6,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  payjoinText: {
    color: '#81868e',
    fontSize: 15,
    fontWeight: 'bold',
  },
});
