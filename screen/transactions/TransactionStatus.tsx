import Clipboard from '@react-native-clipboard/clipboard';
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { sha256 } from '@noble/hashes/sha256';
import { useNavigation, RouteProp, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Icon from '../../components/Icon';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import * as BlueElectrum from '../../blue_modules/BlueElectrum';
import MenuActionsEmitter from '../../blue_modules/NativeMenuActionsEmitter';
import type { ElectrumTransaction } from '../../blue_modules/BlueElectrum';
import { satoshiToLocalCurrency } from '../../blue_modules/currency';
import triggerHapticFeedback, { HapticFeedbackTypes } from '../../blue_modules/hapticFeedback';
import { uint8ArrayToHex } from '../../blue_modules/uint8array-extras';
import AddressLabelBadge from '../../components/AddressLabelBadge';
import BlueText from '../../components/BlueText';
import ElectrumRequiredNotice from '../../components/ElectrumRequiredNotice';
import HandOffComponent from '../../components/HandOffComponent';
import { HandOffActivityType } from '../../components/types';
import { HDSegwitBech32Transaction } from '../../class/hd-segwit-bech32-transaction';
import { HDSegwitBech32Wallet } from '../../class/wallets/hd-segwit-bech32-wallet';
import { Transaction, TWallet } from '../../class/wallets/types';
import presentAlert from '../../components/Alert';
import { BlueLoading } from '../../components/BlueLoading';
import CopyTextToClipboard, { CopyTextToClipboardHandle } from '../../components/CopyTextToClipboard';
import useScreenMenuActions from '../../hooks/useScreenMenuActions';
import TransactionPendingIcon from '../../components/icons/TransactionPendingIcon';
import BlocksAccordion from '../../components/BlocksAccordion';
import TransactionStateHeader from '../../components/TransactionStateHeader';
import { SettingsSection } from '../../components/SettingsSection';
import SafeAreaScrollView from '../../components/SafeAreaScrollView';
import { useTheme } from '../../components/themes';
import prompt from '../../helpers/prompt';
import { useSettings } from '../../hooks/context/useSettings';
import { useStorage } from '../../hooks/context/useStorage';
import useWalletSubscribe from '../../hooks/useWalletSubscribe';
import loc, { formatBalance, formatBalanceWithoutSuffix } from '../../loc';
import { BitcoinUnit } from '../../models/bitcoinUnits';
import { DetailViewStackParamList } from '../../navigation/DetailViewStackParamList';
import getTransactionStatusOptions from '../../navigation/helpers/getTransactionStatusOptions';
import { isOnChainTransaction, resolveTxDisplayState } from '../../blue_modules/transactionDisplayState';
import { isWatchOnlySegwitBech32 } from '../../util/isWatchOnlySegwitBech32';
import { AbstractHDElectrumWallet } from '../../class/wallets/abstract-hd-electrum-wallet';

/** Mutates Electrum `vin` entries with `value` and `addresses` from previous outputs so fee = sum(inputs) − sum(outputs) works. */
async function populateVinValuesFromPrevTxs(fetchedTx: ElectrumTransaction): Promise<void> {
  if (!fetchedTx?.vin?.length) return;
  const vinTxids = fetchedTx.vin.map(vin => vin.txid).filter((tid): tid is string => !!tid);
  if (vinTxids.length === 0) return;
  try {
    const prevTransactions = await BlueElectrum.multiGetTransactionByTxid(vinTxids, true, 10);
    for (let i = 0; i < fetchedTx.vin.length; i++) {
      const vin = fetchedTx.vin[i];
      if (vin.txid === undefined || vin.vout === undefined) continue;
      const prevOut = prevTransactions[vin.txid]?.vout?.[vin.vout];
      if (prevOut) {
        vin.value = prevOut.value;
        if (prevOut.scriptPubKey?.addresses) vin.addresses = prevOut.scriptPubKey.addresses;
      }
    }
  } catch (err) {
    console.error('Error fetching previous transactions for fee calculation:', err);
  }
}

enum ButtonStatus {
  Possible,
  Unknown,
  NotPossible,
}

type RouteProps = RouteProp<DetailViewStackParamList, 'TransactionStatus'>;
type NavigationProps = NativeStackNavigationProp<DetailViewStackParamList, 'TransactionStatus'>;

enum ActionType {
  SetCPFPPossible,
  SetRBFBumpFeePossible,
  SetRBFCancelPossible,
  SetTransaction,
  SetLoading,
  SetEta,
  SetIntervalMs,
  SetAllButtonStatus,
  SetWallet,
  SetLoadingError,
}

interface State {
  isCPFPPossible: ButtonStatus;
  isRBFBumpFeePossible: ButtonStatus;
  isRBFCancelPossible: ButtonStatus;
  tx: Transaction | undefined;
  isLoading: boolean;
  eta: string;
  intervalMs: number;
  wallet: TWallet | null;
  loadingError: boolean;
}

const initialState: State = {
  isCPFPPossible: ButtonStatus.Unknown,
  isRBFBumpFeePossible: ButtonStatus.Unknown,
  isRBFCancelPossible: ButtonStatus.Unknown,
  tx: undefined,
  isLoading: true,
  eta: '',
  intervalMs: 1000,
  wallet: null,
  loadingError: false,
};

type Action =
  | {
      type: ActionType.SetCPFPPossible | ActionType.SetRBFBumpFeePossible | ActionType.SetRBFCancelPossible | ActionType.SetAllButtonStatus;
      payload: ButtonStatus;
    }
  | { type: ActionType.SetTransaction; payload: Transaction }
  | {
      type: ActionType.SetLoading | ActionType.SetLoadingError;
      payload: boolean;
    }
  | { type: ActionType.SetEta; payload: string }
  | { type: ActionType.SetIntervalMs; payload: number }
  | { type: ActionType.SetWallet; payload: TWallet | null };

const reducer = (state: State, action: Action): State => {
  switch (action.type) {
    case ActionType.SetCPFPPossible:
      return { ...state, isCPFPPossible: action.payload };
    case ActionType.SetRBFBumpFeePossible:
      return { ...state, isRBFBumpFeePossible: action.payload };
    case ActionType.SetRBFCancelPossible:
      return { ...state, isRBFCancelPossible: action.payload };
    case ActionType.SetTransaction:
      return { ...state, tx: action.payload };
    case ActionType.SetLoading:
      return { ...state, isLoading: action.payload };
    case ActionType.SetEta:
      return { ...state, eta: action.payload };
    case ActionType.SetIntervalMs:
      return { ...state, intervalMs: action.payload };
    case ActionType.SetAllButtonStatus:
      return {
        ...state,
        isCPFPPossible: action.payload,
        isRBFBumpFeePossible: action.payload,
        isRBFCancelPossible: action.payload,
      };
    case ActionType.SetWallet:
      return { ...state, wallet: action.payload };
    case ActionType.SetLoadingError:
      return { ...state, loadingError: action.payload };
    default:
      return state;
  }
};

const TransactionStatus: React.FC = () => {
  const { hash, walletID, tx: routeTx, openExplorer, fromContinuity } = useRoute<RouteProps>().params;
  const [continueInExplorer, setContinueInExplorer] = useState(false);
  const openedExplorer = useRef(false);
  // Navigation may merge a previous transaction into params when opening a new hash.
  const initialTx = routeTx && (routeTx.hash || routeTx.txid) === hash ? routeTx : undefined;
  const [state, dispatch] = useReducer(reducer, {
    ...initialState,
    tx: initialTx,
    isLoading: !initialTx,
  });
  const { isCPFPPossible, isRBFBumpFeePossible, isRBFCancelPossible, tx, isLoading, eta, intervalMs, wallet, loadingError } = state;
  // a tx that is already in state wins over a stale loading error (watchdog or a failed enrichment)
  const showLoadingError = loadingError && !tx;
  const transactionId = tx?.hash || tx?.txid;
  const transactionIdCopyRef = useRef<CopyTextToClipboardHandle>(null);
  const transactionHexCopyRef = useRef<CopyTextToClipboardHandle>(null);
  const { wallets, txMetadata, counterpartyMetadata, addressMetadata, fetchAndSaveWalletTransactions, saveToDisk } = useStorage();
  const subscribedWallet = useWalletSubscribe(walletID, { allowMissing: true });
  const recentOwningWallet = wallet ?? subscribedWallet ?? wallets.find(candidate => candidate.getID() === walletID);
  const hideBalanceInRecentMenu = recentOwningWallet?.hideBalance;
  const hideFromRecentMenu = recentOwningWallet?.getHideTransactionsInWalletsList?.() ?? false;
  const recentBalanceUnit = recentOwningWallet ? (recentOwningWallet.preferredBalanceUnit ?? BitcoinUnit.BTC) : undefined;
  const recentWalletLabel = recentOwningWallet?.getLabel?.();
  const recentTransaction = useMemo(() => {
    const id = transactionId ?? hash;
    const value = Number(tx?.value);
    const formattedValue =
      !hideBalanceInRecentMenu && recentBalanceUnit && Number.isFinite(value) ? formatBalance(value, recentBalanceUnit, true) : '';
    const label = txMetadata?.[id]?.memo || `Transaction ${id.slice(0, 12)}…`;
    return {
      id: `transaction:${walletID}:${id}`,
      kind: 'transaction' as const,
      title: [label, formattedValue, recentWalletLabel].filter(Boolean).join(' — '),
      walletID,
      transactionID: id,
    };
  }, [hash, hideBalanceInRecentMenu, recentBalanceUnit, recentWalletLabel, transactionId, tx?.value, txMetadata, walletID]);
  const showMempoolSpeedUp =
    Boolean(tx?.hash) &&
    resolveTxDisplayState(tx) === 'pending' &&
    isRBFBumpFeePossible === ButtonStatus.NotPossible &&
    isCPFPPossible === ButtonStatus.NotPossible;
  const currentTxHash = tx?.hash || (openExplorer && /^[a-fA-F0-9]{64}$/.test(hash) ? hash : undefined);
  const handleOpenMempoolAccelerator = useCallback(() => {
    if (!currentTxHash) return;
    Linking.openURL(`https://mempool.space/tx/${currentTxHash}#accelerate&partnerCode=bluewallet`).catch(e => {
      triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
      presentAlert({ message: e.message });
    });
  }, [currentTxHash]);
  const { navigate, goBack, setOptions } = useNavigation<NavigationProps>();
  const { colors } = useTheme();
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const { selectedBlockExplorer, language, isElectrumDisabled } = useSettings();
  const fetchTxInterval = useRef<NodeJS.Timeout | undefined>(undefined);

  const scaledStyles = useMemo(() => {
    const valueLineHeight = Math.round(48 * fontScale);
    const valuePaddingTop = Math.round(8 * fontScale);

    return {
      value: {
        lineHeight: valueLineHeight,
        paddingTop: valuePaddingTop,
        minHeight: valueLineHeight + valuePaddingTop,
      },
      localCurrency: {
        lineHeight: Math.round(20 * fontScale),
        marginTop: Math.round(6 * fontScale),
      },
      stateLabel: {
        lineHeight: Math.round(22 * fontScale),
      },
      stateValue: {
        lineHeight: Math.round(18 * fontScale),
      },
      explorerButton: {
        paddingVertical: Math.round(6 * fontScale),
        paddingHorizontal: Math.round(12 * fontScale),
      },
      addButton: {
        paddingVertical: Math.round(4 * fontScale),
        paddingHorizontal: Math.round(12 * fontScale),
      },
      detailRow: {
        minHeight: Math.round(24 * fontScale),
        paddingVertical: Math.round(12 * fontScale),
      },
    };
  }, [fontScale]);

  // Explicit width for To/ID text so Android StaticLayout can apply ellipsis (flex alone often fails on Android)
  const detailValueMaxWidth = useMemo(() => Math.max(0, Math.floor((windowWidth - 48) / 2)), [windowWidth]);
  const detailValueWidthStyle = useMemo(() => ({ width: detailValueMaxWidth }), [detailValueMaxWidth]);

  // Blocks accordion state
  const [isBlocksExpanded, setIsBlocksExpanded] = useState(false);
  const stateCardScale = useSharedValue(1);
  const stateCardAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: stateCardScale.value }],
  }));
  const toggleBlocksExpanded = useCallback(() => {
    setIsBlocksExpanded(prev => !prev);
    stateCardScale.value = withSequence(withTiming(0.98, { duration: 100 }), withTiming(1, { duration: 150 }));
  }, [stateCardScale]);

  useEffect(() => {
    setIsBlocksExpanded(false);
  }, [hash]);

  // Advanced section state
  const [isAdvancedExpanded, setIsAdvancedExpanded] = useState(false);
  const toggleAdvancedDetails = useCallback(() => {
    triggerHapticFeedback(HapticFeedbackTypes.ImpactLight);
    setIsAdvancedExpanded(expanded => !expanded);
  }, []);
  const [txHex, setTxHex] = useState<string | null>(null);
  const [isLoadingHex, setIsLoadingHex] = useState(false);
  const [from, setFrom] = useState<string[]>([]);
  const [to, setTo] = useState<string[]>([]);
  const [txFromElectrum, setTxFromElectrum] = useState<ElectrumTransaction | null>(null);
  const [mempoolFee, setMempoolFee] = useState<number | null>(null);
  const [counterpartyLabel, setCounterpartyLabel] = useState<string | null>(null);
  const [paymentCode, setPaymentCode] = useState<string | null>(null);
  const stylesHook = StyleSheet.create({
    value: { color: colors.foregroundColor },
    valueUnit: { color: colors.foregroundColor },
    localCurrency: { color: colors.alternativeTextColor },
    counterpartyContainer: {
      backgroundColor: colors.cardSectionHeaderBackground,
    },
    counterpartyAvatar: { backgroundColor: colors.lightButton },
    counterpartyAvatarText: { color: colors.foregroundColor },
    counterpartyName: { color: colors.foregroundColor },
    stateLabelPending: { color: colors.transactionPendingColor },
    stateLabelSent: { color: colors.transactionSentColor },
    stateLabelReceived: { color: colors.transactionReceivedColor },
    stateValuePending: { color: colors.transactionPendingColor },
    stateValueSent: { color: colors.transactionSentColor },
    stateValueReceived: { color: colors.transactionReceivedColor },
    detailLabel: { color: colors.alternativeTextColor },
    detailValue: { color: colors.foregroundColor },
    memoText: { color: colors.foregroundColor },
    addButton: { backgroundColor: colors.lightButton },
    addButtonText: { color: colors.buttonTextColor },
    explorerButton: { backgroundColor: colors.lightButton },
    explorerButtonText: { color: colors.buttonTextColor },
    stateCardPending: {
      backgroundColor: colors.transactionPendingBackgroundColor,
    },
    stateCardSent: { backgroundColor: colors.outgoingBackgroundColor },
    stateCardReceived: { backgroundColor: colors.incomingBackgroundColor },
    card: { backgroundColor: colors.elevated || colors.background },
    detailRow: {
      backgroundColor: colors.cardSectionBackground,
      borderBottomColor: colors.cardBorderColor,
    },
    detailRowFullWidth: {
      backgroundColor: colors.cardSectionBackground,
      borderBottomColor: colors.cardBorderColor,
    },
    speedUpButton: {
      backgroundColor: colors.transactionStateBumpButtonBackground,
    },
    speedUpButtonText: { color: colors.transactionPendingColor },
    cancelButton: {
      backgroundColor: colors.transactionStateCancelButtonBackground,
    },
    cancelButtonText: { color: colors.transactionPendingColor },
    advancedContent: { borderTopColor: colors.cardBorderColor },
    rowValue: { color: colors.alternativeTextColor },
  });

  // mirrors tx state synchronously: the watchdog timeout and the fetch catch may run before the dispatch commits
  const txRef = useRef<Transaction | undefined>(undefined);
  const setTX = (value: Transaction) => {
    txRef.current = value;
    dispatch({ type: ActionType.SetTransaction, payload: value });
  };

  useEffect(() => {
    setOptions(
      getTransactionStatusOptions({
        route: {
          key: '',
          name: 'TransactionStatus',
          params: { hash, walletID, tx },
        },
        screenWidth: windowWidth,
        fontScale,
        foregroundColor: colors.foregroundColor,
        secondaryTextColor: colors.alternativeTextColor,
      }),
    );
  }, [
    setOptions,
    hash,
    walletID,
    tx,
    tx?.value,
    tx?.timestamp,
    language,
    windowWidth,
    fontScale,
    colors.foregroundColor,
    colors.alternativeTextColor,
  ]);

  const setIntervalMs = (ms: number) => {
    dispatch({ type: ActionType.SetIntervalMs, payload: ms });
  };

  const setEta = (value: string) => {
    dispatch({ type: ActionType.SetEta, payload: value });
  };

  const setAllButtonStatus = (status: ButtonStatus) => {
    dispatch({ type: ActionType.SetAllButtonStatus, payload: status });
  };

  const setIsLoading = (value: boolean) => {
    dispatch({ type: ActionType.SetLoading, payload: value });
  };

  const setIsCPFPPossible = (status: ButtonStatus) => {
    dispatch({ type: ActionType.SetCPFPPossible, payload: status });
  };

  const setIsRBFBumpFeePossible = (status: ButtonStatus) => {
    dispatch({ type: ActionType.SetRBFBumpFeePossible, payload: status });
  };

  const setIsRBFCancelPossible = (status: ButtonStatus) => {
    dispatch({ type: ActionType.SetRBFCancelPossible, payload: status });
  };

  // Seed transaction data from navigation param if available (offline / fallback)
  useEffect(() => {
    if (initialTx && !tx) {
      setTX(initialTx);
      setIsLoading(false);
      // Extract from/to addresses from the initial transaction snapshot
      let newFrom: string[] = [];
      let newTo: string[] = [];
      for (const input of initialTx.inputs || []) {
        newFrom = newFrom.concat(input?.addresses ?? []);
      }
      for (const output of initialTx.outputs || []) {
        if (output?.scriptPubKey?.addresses) {
          newTo = newTo.concat(output.scriptPubKey.addresses);
        }
      }
      setFrom(newFrom);
      setTo(newTo);
    }
  }, [initialTx, tx]);

  // Load transaction data from subscribed wallet and Electrum
  useEffect(() => {
    if (subscribedWallet && hash) {
      const transactions = subscribedWallet.getTransactions();
      const newTx = transactions.find((t: Transaction) => t.hash === hash);
      if (newTx) {
        setTX(newTx);
        // Extract from/to addresses
        let newFrom: string[] = [];
        let newTo: string[] = [];
        for (const input of newTx.inputs || []) {
          newFrom = newFrom.concat(input?.addresses ?? []);
        }
        for (const output of newTx.outputs || []) {
          if (output?.scriptPubKey?.addresses) {
            newTo = newTo.concat(output.scriptPubKey.addresses);
          }
        }
        setFrom(newFrom);
        setTo(newTo);

        // Also fetch from Electrum to get complete transaction data including fee
        // For received transactions, we need to populate vin.value by fetching previous transactions
        if (!isElectrumDisabled)
          BlueElectrum.multiGetTransactionByTxid([hash], true, 10)
            .then(async txMap => {
              const fetchedTx = txMap[hash];
              if (fetchedTx && fetchedTx.vin) {
                await populateVinValuesFromPrevTxs(fetchedTx);
                setTxFromElectrum(fetchedTx);
              }
            })
            .catch(err => {
              console.error('Error fetching transaction from Electrum:', err);
            });
      }
    }
  }, [hash, subscribedWallet, isElectrumDisabled]);

  useEffect(() => {
    dispatch({ type: ActionType.SetWallet, payload: subscribedWallet ?? null });
  }, [subscribedWallet]);

  // Fetch transaction hex when advanced section is expanded
  useEffect(() => {
    if (!isElectrumDisabled && isAdvancedExpanded && tx?.hash && !txHex && !isLoadingHex) {
      setIsLoadingHex(true);
      BlueElectrum.multiGetTransactionByTxid([tx.hash], false, 10)
        .then(hexes => {
          const hex = hexes[tx.hash];
          if (hex && typeof hex === 'string') {
            setTxHex(hex);
          }
          setIsLoadingHex(false);
        })
        .catch(err => {
          console.error('Error fetching transaction hex:', err);
          setIsLoadingHex(false);
        });
    }
  }, [isAdvancedExpanded, tx?.hash, txHex, isLoadingHex, isElectrumDisabled]);

  // re-fetching tx status periodically
  useEffect(() => {
    console.debug('transactionDetail - useEffect');

    if (isElectrumDisabled || !tx || tx?.confirmations) return;
    // Ark/Lightning rows carry a synthetic id (ark-/swap-/boarding-), not an on-chain
    // txid. Never poll Electrum for them — the old `if (!hash) return;` let the
    // synthetic id through and logged "… with hash ark-… not found" every interval.
    if (!isOnChainTransaction(tx)) return;

    if (fetchTxInterval.current) {
      clearInterval(fetchTxInterval.current);
      fetchTxInterval.current = undefined;
    }

    console.debug('setting up interval to check tx...');
    fetchTxInterval.current = setInterval(async () => {
      try {
        setIntervalMs(31000);

        console.debug('checking tx', hash, 'for confirmations...');
        const fetchedTxMap = await BlueElectrum.multiGetTransactionByTxid([hash], true, 10);
        const fetchedTx = fetchedTxMap[hash];
        if (!fetchedTx) {
          console.error(`Transaction from Electrum with hash ${hash} not found.`);
          return;
        }

        console.debug('got txFromElectrum=', fetchedTx);

        // Same as initial load: populate vin.value before committing state, otherwise calculatedFee
        // briefly (or permanently if mempool lookup fails) loses inputs−outputs fee vs the first fetch.
        await populateVinValuesFromPrevTxs(fetchedTx);
        setTxFromElectrum(fetchedTx);

        const address = fetchedTx.vout?.[0]?.scriptPubKey?.addresses?.pop();
        if (!address) {
          console.error('Address not found in txFromElectrum.');
          return;
        }

        if (!fetchedTx.confirmations && fetchedTx.vsize) {
          const txsM = await BlueElectrum.getMempoolTransactionsByAddress(address);
          let txFromMempool;
          for (const tempTxM of txsM) {
            if (tempTxM?.tx_hash === hash) {
              txFromMempool = tempTxM;
              break;
            }
          }
          if (!txFromMempool) {
            console.error(`Transaction from mempool with hash ${hash} not found.`);
            return;
          }

          console.debug('txFromMempool=', txFromMempool);

          // Store mempool fee for fee calculation
          if (txFromMempool.fee) {
            setMempoolFee(txFromMempool.fee);
          }

          const satPerVbyte = txFromMempool.fee && fetchedTx.vsize ? txFromMempool.fee / fetchedTx.vsize : 0;
          const fees = await BlueElectrum.estimateFees();

          // Only set ETA if we have valid fee data
          // Validate that fees exist, are numbers, and are positive
          if (
            fees &&
            typeof fees.fast === 'number' &&
            typeof fees.medium === 'number' &&
            fees.fast > 0 &&
            fees.medium > 0 &&
            satPerVbyte > 0
          ) {
            // Fast should be >= medium, but handle edge cases
            if (fees.fast >= fees.medium) {
              // Normal case: fast >= medium
              // If transaction fee is at least 50% of fast fee, consider it reasonable (not 1 day)
              // This handles cases where fees are low and transaction is reasonably close to next block fee
              const reasonableThreshold = fees.fast * 0.5; // 50% of fast fee

              if (satPerVbyte >= fees.fast) {
                setEta(loc.formatString(loc.transactions.eta_10m));
              } else if (satPerVbyte >= fees.medium || satPerVbyte >= reasonableThreshold) {
                // Use 3h if at least medium fee OR at least 50% of fast fee
                setEta(loc.formatString(loc.transactions.eta_3h));
              } else {
                setEta(loc.formatString(loc.transactions.eta_1d));
              }
            } else {
              // Edge case: fast < medium (shouldn't happen, but handle it)
              // Use medium as the threshold since it's higher
              if (satPerVbyte >= fees.medium) {
                setEta(loc.formatString(loc.transactions.eta_10m));
              } else if (satPerVbyte >= fees.fast) {
                setEta(loc.formatString(loc.transactions.eta_3h));
              } else {
                setEta(loc.formatString(loc.transactions.eta_1d));
              }
            }
          }
          // If we don't have valid data, keep showing "Analyzing..." (don't set ETA)
        } else if (fetchedTx.confirmations && fetchedTx.confirmations > 0) {
          triggerHapticFeedback(HapticFeedbackTypes.NotificationSuccess);
          setEta('');
          // Clear mempool fee when transaction is confirmed (will use calculated fee from vin/vout)
          setMempoolFee(null);

          // Populate vin.value for fee calculation when transaction becomes confirmed
          if (fetchedTx.vin && fetchedTx.vin.length > 0) {
            const vinTxids = fetchedTx.vin.map(vin => vin.txid).filter((tid): tid is string => !!tid);
            if (vinTxids.length > 0) {
              try {
                const prevTxs = await BlueElectrum.multiGetTransactionByTxid(vinTxids, true, 10);
                // Populate vin.value from previous transaction outputs
                for (let i = 0; i < fetchedTx.vin.length; i++) {
                  const vin = fetchedTx.vin[i];
                  if (vin.txid === undefined || vin.vout === undefined) continue;
                  if (prevTxs[vin.txid]?.vout?.[vin.vout]) {
                    vin.value = prevTxs[vin.txid].vout[vin.vout].value;
                  }
                }
              } catch (err) {
                console.error('Error fetching previous transactions when transaction became confirmed:', err);
              }
            }
          }

          // Update txFromElectrum with populated vin values
          setTxFromElectrum(fetchedTx);

          if (tx) {
            setTX({
              ...tx,
              confirmations: fetchedTx.confirmations,
            } as Transaction);
          } else {
            console.error('Cannot set confirmations: tx is undefined.');
          }
          if (fetchTxInterval.current) {
            clearInterval(fetchTxInterval.current);
            fetchTxInterval.current = undefined;
          }
          if (wallet?.getID()) {
            // Fetch and save wallet transactions, then refresh the transaction data
            fetchAndSaveWalletTransactions(wallet.getID()).then(() => {
              // After wallet transactions are updated, refresh the transaction data from the wallet
              if (subscribedWallet && hash) {
                const walletTxs = subscribedWallet.getTransactions();
                const updatedTx = walletTxs.find((t: Transaction) => t.hash === hash);
                if (updatedTx) {
                  setTX(updatedTx);
                  // Update from/to addresses if needed
                  let newFrom: string[] = [];
                  let newTo: string[] = [];
                  for (const input of updatedTx.inputs || []) {
                    newFrom = newFrom.concat(input?.addresses ?? []);
                  }
                  for (const output of updatedTx.outputs || []) {
                    if (output?.scriptPubKey?.addresses) {
                      newTo = newTo.concat(output.scriptPubKey.addresses);
                    }
                  }
                  setFrom(newFrom);
                  setTo(newTo);
                }
              }
            });
          } else {
            console.error('Cannot fetch and save wallet transactions: wallet ID is undefined.');
          }
        }
      } catch (error) {
        console.error('Error in fetchTxInterval:', error);
      }
    }, intervalMs);

    return () => {
      if (fetchTxInterval.current) {
        clearInterval(fetchTxInterval.current);
        fetchTxInterval.current = undefined;
      }
    };
  }, [hash, intervalMs, tx, fetchAndSaveWalletTransactions, wallet, subscribedWallet, isElectrumDisabled]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      goBack();
      return true;
    });

    return () => {
      subscription.remove();
      if (fetchTxInterval.current) {
        clearInterval(fetchTxInterval.current);
        fetchTxInterval.current = undefined;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const initialButtonsState = async () => {
    try {
      await checkPossibilityOfCPFP();
      await checkPossibilityOfRBFBumpFee();
      await checkPossibilityOfRBFCancel();
    } catch (e) {
      console.error('Error in initialButtonsState:', e);
      setAllButtonStatus(ButtonStatus.NotPossible);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    if (!tx?.hash || !wallet) return;
    initialButtonsState().catch(error => console.error('Unhandled error in initialButtonsState:', error));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tx?.hash, wallet]);

  useEffect(() => {
    if (!tx && hash && !isElectrumDisabled) {
      if (fromContinuity) {
        dispatch({ type: ActionType.SetLoadingError, payload: false });
        dispatch({ type: ActionType.SetLoading, payload: true });
      }
      const fetchTransaction = async () => {
        try {
          if (fromContinuity && !(await BlueElectrum.ensureConnected())) throw new Error('Electrum unavailable');
          const transactions = await BlueElectrum.multiGetTransactionByTxid([hash], true, 10);
          const fetchedTx = transactions[hash];
          if (fetchedTx) {
            const asTransaction = () => ({
              ...fetchedTx,
              inputs: fetchedTx.vin,
              outputs: fetchedTx.vout,
              timestamp: fetchedTx.time ?? fetchedTx.blocktime ?? 0,
            });
            // store before the prev-output round trip: the 10 s watchdog only disarms once a tx is on screen, and it may
            // already have fired during a slow fetch, so its error flag is cleared here too
            setTX(asTransaction());
            setIsLoading(false);
            dispatch({ type: ActionType.SetLoadingError, payload: false });
            // same normalization BlueElectrum applies to wallet transactions: input values and addresses from prev outputs
            await populateVinValuesFromPrevTxs(fetchedTx);
            setFrom((fetchedTx.vin ?? []).flatMap(vin => vin.addresses ?? []));
            setTo((fetchedTx.vout ?? []).flatMap(vout => vout.scriptPubKey?.addresses ?? []));
            setTX(asTransaction());
            dispatch({ type: ActionType.SetLoadingError, payload: false });
            // Raw Electrum tx has no top-level .value; refetch wallet so it computes value and we can show balance
            if (subscribedWallet) {
              fetchAndSaveWalletTransactions(subscribedWallet.getID()).then(() => {
                const walletTxs = subscribedWallet.getTransactions();
                const txWithValue = walletTxs.find((t: Transaction) => t.hash === hash);
                if (txWithValue && txWithValue.value !== undefined) {
                  setTX(txWithValue);
                }
              });
            }
          } else {
            console.error(`Transaction with hash ${hash} not found.`);
            dispatch({ type: ActionType.SetLoadingError, payload: true });
            dispatch({ type: ActionType.SetLoading, payload: false });
          }
        } catch (error) {
          console.error('Error fetching transaction:', error);
          if (!txRef.current) dispatch({ type: ActionType.SetLoadingError, payload: true });
          dispatch({ type: ActionType.SetLoading, payload: false });
        }
      };
      fetchTransaction().catch(error => console.error('Unhandled error in fetchTransaction:', error));
    }
  }, [tx, hash, subscribedWallet, fetchAndSaveWalletTransactions, isElectrumDisabled, openExplorer, fromContinuity]);

  useEffect(() => {
    if (isLoading && !tx) {
      let isComponentMounted = true;
      const loadingTimeout = setTimeout(() => {
        if (isComponentMounted && !txRef.current) {
          dispatch({ type: ActionType.SetLoadingError, payload: true });
          dispatch({ type: ActionType.SetLoading, payload: false });
          console.error('Loading timed out. There was an issue fetching the transaction.');
        }
      }, 10000);

      return () => {
        isComponentMounted = false;
        clearTimeout(loadingTimeout);
      };
    }
  }, [isLoading, tx]);

  const checkPossibilityOfCPFP = async () => {
    if (!wallet || !tx?.hash) {
      return setIsCPFPPossible(ButtonStatus.Unknown);
    }
    if (!wallet.allowRBF() || isWatchOnlySegwitBech32(wallet)) {
      return setIsCPFPPossible(ButtonStatus.NotPossible);
    }

    const cpfbTx = new HDSegwitBech32Transaction(null, tx.hash, wallet as HDSegwitBech32Wallet);

    if ((await cpfbTx.isToUsTransaction()) && (await cpfbTx.getRemoteConfirmationsNum()) === 0) {
      return setIsCPFPPossible(ButtonStatus.Possible);
    } else {
      return setIsCPFPPossible(ButtonStatus.NotPossible);
    }
  };

  const checkPossibilityOfRBFBumpFee = async () => {
    if (!wallet || !tx?.hash) {
      return setIsRBFBumpFeePossible(ButtonStatus.Unknown);
    }
    if (!wallet.allowRBF()) {
      return setIsRBFBumpFeePossible(ButtonStatus.NotPossible);
    }

    let rbfTx: HDSegwitBech32Transaction;
    if (isWatchOnlySegwitBech32(wallet)) {
      rbfTx = new HDSegwitBech32Transaction(null, tx.hash, wallet._hdWalletInstance);
    } else {
      rbfTx = new HDSegwitBech32Transaction(null, tx.hash, wallet as HDSegwitBech32Wallet);
    }
    if (
      (await rbfTx.isOurTransaction()) &&
      (await rbfTx.getRemoteConfirmationsNum()) === 0 &&
      (await rbfTx.isSequenceReplaceable()) &&
      (await rbfTx.canBumpTx())
    ) {
      return setIsRBFBumpFeePossible(ButtonStatus.Possible);
    } else {
      return setIsRBFBumpFeePossible(ButtonStatus.NotPossible);
    }
  };

  const checkPossibilityOfRBFCancel = async () => {
    if (!wallet || !tx?.hash) {
      return setIsRBFCancelPossible(ButtonStatus.Unknown);
    }
    if (!wallet.allowRBF()) {
      return setIsRBFCancelPossible(ButtonStatus.NotPossible);
    }

    let rbfTx: HDSegwitBech32Transaction;
    if (isWatchOnlySegwitBech32(wallet)) {
      rbfTx = new HDSegwitBech32Transaction(null, tx.hash, wallet._hdWalletInstance);
    } else {
      rbfTx = new HDSegwitBech32Transaction(null, tx.hash, wallet as HDSegwitBech32Wallet);
    }
    if (
      (await rbfTx.isOurTransaction()) &&
      (await rbfTx.getRemoteConfirmationsNum()) === 0 &&
      (await rbfTx.isSequenceReplaceable()) &&
      (await rbfTx.canCancelTx())
    ) {
      return setIsRBFCancelPossible(ButtonStatus.Possible);
    } else {
      return setIsRBFCancelPossible(ButtonStatus.NotPossible);
    }
  };

  const navigateToRBF = (route: 'RBFBumpFee' | 'RBFCancel', transaction: Transaction, w: TWallet) => {
    if (isWatchOnlySegwitBech32(w) && !w.useWithHardwareWalletEnabled()) {
      return Alert.alert(
        loc.wallets.details_title,
        loc.transactions.enable_offline_signing,
        [
          {
            text: loc._.ok,
            onPress: async () => {
              w.setUseWithHardwareWalletEnabled(true);
              await saveToDisk();
              navigate(route, {
                txid: transaction.hash,
                walletID: w.getID(),
              });
            },
            style: 'default',
          },
          {
            text: loc._.cancel,
            style: 'cancel',
          },
        ],
        { cancelable: false },
      );
    } else {
      navigate(route, {
        txid: transaction.hash,
        walletID: w.getID(),
      });
    }
  };

  const navigateToCPFP = (transaction: Transaction, w: TWallet) => {
    navigate('CPFP', {
      txid: transaction.hash,
      walletID: w.getID(),
    });
  };

  const handleNotePress = useCallback(async () => {
    if (!tx) return;
    // Ark rows have no on-chain hash; use their synthetic txid as fallback key.
    const metadataKey = tx.hash ?? (tx as { txid?: string }).txid;
    const currentMemo = (metadataKey && txMetadata?.[metadataKey]?.memo) || '';
    try {
      const newMemo = await prompt(loc.send.details_note_placeholder, '', {
        type: 'plain-text',
        defaultValue: currentMemo,
      });
      if (newMemo !== undefined && metadataKey && txMetadata) {
        txMetadata[metadataKey] = { memo: newMemo };
        await saveToDisk();
        triggerHapticFeedback(HapticFeedbackTypes.NotificationSuccess);
      }
    } catch (error) {
      // User cancelled
    }
  }, [tx, txMetadata, saveToDisk]);

  const handleAddressLabelPress = useCallback(
    (address: string) => {
      navigate('ReceiveAddressLabel', { address });
    },
    [navigate],
  );

  const handleOpenBlockExplorer = useCallback(() => {
    if (!currentTxHash || !selectedBlockExplorer) return;
    const url = `${selectedBlockExplorer.url}/tx/${currentTxHash}`;
    Linking.canOpenURL(url)
      .then(supported => {
        if (supported) {
          Linking.openURL(url).catch(e => {
            console.log('openURL failed in handleOpenBlockExplorer');
            console.log(e.message);
            triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
            presentAlert({ message: e.message });
          });
        } else {
          console.log('canOpenURL supported is false in handleOpenBlockExplorer');
          triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
          presentAlert({ message: loc.transactions.open_url_error });
        }
      })
      .catch(e => {
        console.log('canOpenURL failed in handleOpenBlockExplorer');
        console.log(e.message);
        triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
        presentAlert({ message: e.message });
      });
  }, [currentTxHash, selectedBlockExplorer]);

  const handleShareTransaction = useCallback(() => {
    if (!currentTxHash || !selectedBlockExplorer) return;
    if (!MenuActionsEmitter) {
      presentAlert({ message: loc.transactions.share_error });
      return;
    }
    MenuActionsEmitter.presentShare(
      `${selectedBlockExplorer.url}/tx/${currentTxHash}`,
      `${loc.transactions.details_copy_txid}: ${currentTxHash}`,
      loc.transactions.details_share,
    ).catch(() => presentAlert({ message: loc.transactions.share_error }));
  }, [currentTxHash, selectedBlockExplorer]);

  const shortenCounterpartyName = (addr: string): string => {
    if (addr.length < 20) return addr;
    return addr.substr(0, 10) + '...' + addr.substr(addr.length - 10, 10);
  };

  const weOwnAddress = (address: string): TWallet | null => {
    for (const w of wallets) {
      if (w.weOwnAddress(address)) {
        return w;
      }
    }
    return null;
  };

  const onlyUnique = <T,>(value: T, index: number, self: T[]) => {
    return self.indexOf(value) === index;
  };

  const arrDiff = (a1: string[], a2: string[]) => {
    const ret: string[] = [];
    for (const v of a2) {
      if (a1.indexOf(v) === -1) {
        ret.push(v);
      }
    }
    return ret;
  };

  const renderSection = (array: string[]) => {
    const fromArray = [];

    for (const address of array) {
      const isWeOwnAddress = weOwnAddress(address);
      const addressStyle = isWeOwnAddress ? [styles.weOwnAddress, stylesHook.rowValue] : [stylesHook.rowValue];
      const label = addressMetadata[address]?.label;

      fromArray.push(
        <View key={address} style={styles.addressRow}>
          <CopyTextToClipboard text={address} style={StyleSheet.flatten(addressStyle)} interactive={false} selectable />
          {label ? (
            <AddressLabelBadge
              label={label}
              style={styles.addressLabelPill}
              onPress={() => handleAddressLabelPress(address)}
              accessibilityLabel={`${loc.receive.option_label}: ${label}`}
            />
          ) : null}
        </View>,
      );
    }

    return fromArray;
  };

  // Fee: use tx.fee when set (e.g. Lightning), else mempool for pending, else compute inputs - outputs
  const calculatedFee = useMemo(() => {
    if (!tx) return null;

    if (tx.fee !== undefined && tx.fee !== null) {
      const txFee = Number(tx.fee);
      if (Number.isFinite(txFee)) return txFee;
    }
    if (txFromElectrum?.fee !== undefined && txFromElectrum?.fee !== null) {
      const electrumFee = Number(txFromElectrum.fee);
      if (Number.isFinite(electrumFee)) return electrumFee;
    }
    if (!tx.confirmations && mempoolFee != null) {
      return mempoolFee;
    }

    // Fee = sum(inputs) - sum(outputs). Prefer txFromElectrum (vin.value populated) when available.
    const inputs = txFromElectrum?.vin ?? tx.inputs;
    const outputs = txFromElectrum?.vout ?? tx.outputs;
    if (!inputs?.length || !outputs?.length) return null;

    const toSats = (raw: unknown): number | null => {
      const parsed = Number(raw);
      if (!Number.isFinite(parsed)) return null;
      // Electrum tx vin/vout values are BTC-denominated (can still be whole numbers like "1"),
      // so always convert BTC -> sats to avoid under/over-counting fees.
      return Math.round(parsed * 100000000);
    };
    let totalInputs = 0;
    let totalOutputs = 0;
    for (const vin of inputs) {
      const vinValue = toSats(vin.value);
      if (vinValue !== null) totalInputs += vinValue;
    }
    for (const vout of outputs) {
      const voutValue = toSats(vout.value);
      if (voutValue !== null) totalOutputs += voutValue;
    }
    if (totalInputs > 0 && totalOutputs > 0) {
      const fee = totalInputs - totalOutputs;
      if (fee >= 0) return fee;
    }
    return null;
  }, [tx, txFromElectrum, mempoolFee]);

  // Calculate fee rate (sat/vB), rounded to one decimal place for display
  const feeRate = calculatedFee && tx?.vsize ? Math.round((calculatedFee / tx.vsize) * 10) / 10 : null;
  useEffect(() => {
    if (openExplorer && currentTxHash && selectedBlockExplorer && !openedExplorer.current) {
      openedExplorer.current = true;
      handleOpenBlockExplorer();
    }
  }, [openExplorer, currentTxHash, selectedBlockExplorer, handleOpenBlockExplorer]);

  const parsedTxValue = Number(tx?.value);
  const txValue = Number.isFinite(parsedTxValue) ? parsedTxValue : null;
  const parsedConfirmations = Number(tx?.confirmations);
  const isOnChainTx = isOnChainTransaction(tx);
  const isPending = resolveTxDisplayState(tx) === 'pending';
  const preferredBalanceUnit = wallet?.preferredBalanceUnit ?? BitcoinUnit.BTC;
  const showBlocksAccordion = isOnChainTx && !isPending && parsedConfirmations > 0;

  const onBlocksHeaderPress = useCallback(() => {
    if (!showBlocksAccordion) return;
    triggerHapticFeedback(HapticFeedbackTypes.ImpactLight);
    toggleBlocksExpanded();
  }, [showBlocksAccordion, toggleBlocksExpanded]);

  useScreenMenuActions(
    {
      copyTransactionId: transactionId && !showLoadingError ? () => transactionIdCopyRef.current?.copy() : undefined,
      copyTransactionHex: txHex
        ? () => {
            if (isAdvancedExpanded && transactionHexCopyRef.current) {
              transactionHexCopyRef.current.copy();
            } else {
              Clipboard.setString(txHex);
              presentAlert({
                message: loc._.copied,
                hapticFeedback: HapticFeedbackTypes.Selection,
              });
            }
          }
        : undefined,
      bumpFeeRbf:
        isPending && tx && wallet && isRBFBumpFeePossible === ButtonStatus.Possible
          ? () => navigateToRBF('RBFBumpFee', tx, wallet)
          : undefined,
      bumpFeeCpfp: isPending && tx && wallet && isCPFPPossible === ButtonStatus.Possible ? () => navigateToCPFP(tx, wallet) : undefined,
      accelerateTransaction: showMempoolSpeedUp ? handleOpenMempoolAccelerator : undefined,
      cancelTransaction:
        isPending && tx && wallet && isRBFCancelPossible === ButtonStatus.Possible
          ? () => navigateToRBF('RBFCancel', tx, wallet)
          : undefined,
      openTransactionInExplorer: tx?.hash && selectedBlockExplorer ? handleOpenBlockExplorer : undefined,
      continueInExplorer: tx?.hash && selectedBlockExplorer ? () => setContinueInExplorer(value => !value) : undefined,
      shareTransaction: tx?.hash && selectedBlockExplorer ? handleShareTransaction : undefined,
      editTransactionNote: tx ? handleNotePress : undefined,
      toggleBlockDetails: showBlocksAccordion ? onBlocksHeaderPress : undefined,
      toggleAdvancedDetails: tx ? toggleAdvancedDetails : undefined,
    },
    hideFromRecentMenu ? undefined : recentTransaction,
    {
      continueInExplorer: { checked: continueInExplorer },
      toggleBlockDetails: { checked: isBlocksExpanded },
      toggleAdvancedDetails: { checked: isAdvancedExpanded },
    },
  );

  // Get memo
  const memo = tx?.hash ? txMetadata?.[tx.hash]?.memo || '' : '';

  const shortenContactName = (name: string): string => {
    if (name.length < 20) return name;
    return name.substr(0, 10) + '...' + name.substr(name.length - 10, 10);
  };

  // Shorten tx hash for display so it fits on one line on Android (native ellipsis is unreliable for long IDs)
  const shortenTxHash = (txHash: string): string => {
    if (txHash.length <= 24) return txHash;
    return txHash.slice(0, 10) + '...' + txHash.slice(-10);
  };

  // Derive read-only counterparty info (if any) for BIP47 counterparties
  useEffect(() => {
    if (!tx?.hash || !wallet || !counterpartyMetadata) {
      setCounterpartyLabel(null);
      setPaymentCode(null);
      return;
    }

    try {
      if (wallet instanceof AbstractHDElectrumWallet) {
        if (!wallet.allowBIP47() || !wallet.isBIP47Enabled()) {
          setCounterpartyLabel(null);
          setPaymentCode(null);
          return;
        }
        const foundPaymentCode = wallet.getBip47CounterpartyByTxid(tx.hash);
        if (foundPaymentCode) {
          const meta = counterpartyMetadata[foundPaymentCode];
          setPaymentCode(foundPaymentCode);
          setCounterpartyLabel(meta?.label ?? null);
        } else {
          setCounterpartyLabel(null);
          setPaymentCode(null);
        }
      } else {
        setCounterpartyLabel(null);
        setPaymentCode(null);
      }
    } catch (error) {
      // If anything goes wrong, we silently ignore and do not show a counterparty badge
      setCounterpartyLabel(null);
      setPaymentCode(null);
    }
  }, [tx?.hash, wallet, counterpartyMetadata]);

  const counterpartyDisplayName = useMemo(() => {
    const base = counterpartyLabel || paymentCode;
    if (!base) return null;
    return shortenContactName(base);
  }, [counterpartyLabel, paymentCode]);

  const counterpartyColor = useMemo(() => {
    if (!paymentCode) return null;
    try {
      const digest = sha256(paymentCode);
      return '#' + uint8ArrayToHex(digest).substring(0, 6);
    } catch {
      return null;
    }
  }, [paymentCode]);

  if (fromContinuity && isElectrumDisabled && !openExplorer && !tx) {
    return (
      <SafeAreaScrollView>
        <ElectrumRequiredNotice />
      </SafeAreaScrollView>
    );
  }

  if (showLoadingError) {
    return (
      <SafeAreaScrollView>
        <View style={[styles.card, stylesHook.card]}>
          <BlueText>{loc.transactions.transaction_loading_error}</BlueText>
        </View>
      </SafeAreaScrollView>
    );
  }

  if (isLoading && !tx) {
    return (
      <SafeAreaScrollView>
        <BlueLoading />
      </SafeAreaScrollView>
    );
  }

  if (!tx) {
    return (
      <SafeAreaScrollView>
        <BlueText>{loc.transactions.transaction_not_available}</BlueText>
      </SafeAreaScrollView>
    );
  }

  return (
    <SafeAreaScrollView contentContainerStyle={styles.scrollContent}>
      {fromContinuity && isElectrumDisabled && !openExplorer && <ElectrumRequiredNotice />}
      <HandOffComponent
        title={loc.transactions.details_title}
        type={continueInExplorer ? HandOffActivityType.ViewInBlockExplorer : HandOffActivityType.Transaction}
        userInfo={{ hash, walletID }}
      />
      {/* Value Section */}
      <View style={styles.valueCard}>
        <View style={styles.valueContent}>
          <Text
            style={[styles.value, stylesHook.value, scaledStyles.value, styles.valueFullWidth]}
            selectable
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.55}
          >
            {txValue !== null ? formatBalanceWithoutSuffix(txValue, preferredBalanceUnit, true) : '-'}
            {preferredBalanceUnit !== BitcoinUnit.LOCAL_CURRENCY && (
              <Text style={[styles.valueUnit, stylesHook.valueUnit]}>{` ${preferredBalanceUnit}`}</Text>
            )}
          </Text>
          {txValue !== null && (
            <Text style={[styles.localCurrency, stylesHook.localCurrency, scaledStyles.localCurrency]}>
              {preferredBalanceUnit === BitcoinUnit.LOCAL_CURRENCY
                ? `${formatBalanceWithoutSuffix(Math.abs(txValue), BitcoinUnit.BTC, true)} ${BitcoinUnit.BTC}`
                : satoshiToLocalCurrency(Math.abs(txValue))}
            </Text>
          )}
        </View>
      </View>

      {/* State Section */}
      <Animated.View
        style={[
          styles.stateCard,
          isPending
            ? stylesHook.stateCardPending
            : txValue !== null && txValue < 0
              ? stylesHook.stateCardSent
              : stylesHook.stateCardReceived,
          stateCardAnimatedStyle,
        ]}
      >
        <View style={styles.stateSection}>
          {isPending ? (
            <>
              <View style={styles.stateIndicator}>
                <TransactionPendingIcon />
                <View style={styles.stateLabelContainer}>
                  <BlueText style={[styles.stateLabel, stylesHook.stateLabelPending, scaledStyles.stateLabel]}>
                    {loc.transactions.pending}
                  </BlueText>
                  <BlueText style={[styles.stateValue, stylesHook.stateValuePending, styles.stateValueInline, scaledStyles.stateValue]}>
                    {eta || loc.transactions.details_eta_analyzing}
                  </BlueText>
                </View>
              </View>
              {wallet &&
                (isRBFBumpFeePossible === ButtonStatus.Possible ||
                  isRBFCancelPossible === ButtonStatus.Possible ||
                  isCPFPPossible === ButtonStatus.Possible ||
                  showMempoolSpeedUp) && (
                  <View style={styles.stateButtons}>
                    {isRBFBumpFeePossible === ButtonStatus.Possible && (
                      <TouchableOpacity
                        onPress={() => navigateToRBF('RBFBumpFee', tx, wallet)}
                        style={[styles.speedUpButton, stylesHook.speedUpButton]}
                        accessibilityRole="button"
                      >
                        <BlueText style={[styles.speedUpButtonText, stylesHook.speedUpButtonText]}>{loc.transactions.status_bump}</BlueText>
                      </TouchableOpacity>
                    )}
                    {isCPFPPossible === ButtonStatus.Possible && (
                      <TouchableOpacity
                        onPress={() => navigateToCPFP(tx, wallet)}
                        style={[styles.speedUpButton, stylesHook.speedUpButton]}
                        accessibilityRole="button"
                      >
                        <BlueText style={[styles.speedUpButtonText, stylesHook.speedUpButtonText]}>{loc.transactions.status_bump}</BlueText>
                      </TouchableOpacity>
                    )}
                    {showMempoolSpeedUp && (
                      <Pressable
                        onPress={handleOpenMempoolAccelerator}
                        style={[styles.speedUpButton, stylesHook.speedUpButton]}
                        accessibilityRole="button"
                      >
                        <BlueText style={[styles.speedUpButtonText, stylesHook.speedUpButtonText]}>{loc.transactions.status_bump}</BlueText>
                      </Pressable>
                    )}
                    {isRBFCancelPossible === ButtonStatus.Possible && (
                      <TouchableOpacity
                        onPress={() => navigateToRBF('RBFCancel', tx, wallet)}
                        style={[styles.cancelButton, stylesHook.cancelButton]}
                        accessibilityRole="button"
                      >
                        <BlueText style={[styles.cancelButtonText, stylesHook.cancelButtonText]}>{loc.transactions.status_cancel}</BlueText>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
            </>
          ) : txValue !== null && txValue < 0 ? (
            <TransactionStateHeader
              direction="sent"
              confirmations={parsedConfirmations}
              isOnChainTx={isOnChainTx}
              isExpanded={isBlocksExpanded}
              onPress={showBlocksAccordion ? onBlocksHeaderPress : undefined}
              labelStyle={[stylesHook.stateLabelSent, scaledStyles.stateLabel]}
              valueStyle={[stylesHook.stateValueSent, scaledStyles.stateValue]}
              accentColor={colors.transactionSentColor}
            />
          ) : (
            <TransactionStateHeader
              direction="received"
              confirmations={parsedConfirmations}
              isOnChainTx={isOnChainTx}
              isExpanded={isBlocksExpanded}
              onPress={showBlocksAccordion ? onBlocksHeaderPress : undefined}
              labelStyle={[stylesHook.stateLabelReceived, scaledStyles.stateLabel]}
              valueStyle={[stylesHook.stateValueReceived, scaledStyles.stateValue]}
              accentColor={colors.transactionReceivedColor}
            />
          )}
        </View>
        {showBlocksAccordion && tx?.hash && (
          <BlocksAccordion
            txHash={tx.hash}
            isSent={txValue !== null && txValue < 0}
            isExpanded={isBlocksExpanded}
            vsize={tx.vsize}
            feeSats={calculatedFee}
            feeRate={feeRate}
            onPress={onBlocksHeaderPress}
          />
        )}
      </Animated.View>

      {/* Counterparty badge (read-only, matches contact list style) */}
      {counterpartyDisplayName && (
        <View style={[styles.counterpartyContainer, stylesHook.counterpartyContainer]}>
          <View
            style={[
              styles.counterpartyAvatar,
              stylesHook.counterpartyAvatar,
              counterpartyColor ? { backgroundColor: counterpartyColor } : null,
            ]}
          >
            <Text style={[styles.counterpartyAvatarText, stylesHook.counterpartyAvatarText]}>
              {(counterpartyLabel || paymentCode || '').charAt(0).toUpperCase()}
            </Text>
          </View>
          <Text style={[styles.counterpartyName, stylesHook.counterpartyName]} numberOfLines={1}>
            {counterpartyDisplayName}
          </Text>
        </View>
      )}

      {/* Details Section */}
      <SettingsSection
        title={loc.transactions.details_section}
        containerStyle={styles.sectionMargins}
        headerRight={
          tx?.hash ? (
            <TouchableOpacity
              onPress={handleOpenBlockExplorer}
              style={[styles.explorerButton, stylesHook.explorerButton, scaledStyles.explorerButton]}
              activeOpacity={0.7}
            >
              <BlueText
                style={[styles.explorerButtonText, stylesHook.explorerButtonText]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
              >
                {loc.transactions.details_explorer}
              </BlueText>
            </TouchableOpacity>
          ) : undefined
        }
      >
        {/* Network Fee */}
        <View style={[styles.detailRow, stylesHook.detailRow, scaledStyles.detailRow]}>
          <BlueText style={[styles.detailLabel, stylesHook.detailLabel]}>{loc.transactions.details_network_fee}</BlueText>
          <View style={styles.detailValueContainer}>
            <CopyTextToClipboard
              text={
                calculatedFee !== null && calculatedFee !== undefined
                  ? `${formatBalanceWithoutSuffix(calculatedFee, BitcoinUnit.SATS, true)} sats / ${satoshiToLocalCurrency(calculatedFee)}`
                  : '-'
              }
              style={StyleSheet.flatten([styles.detailValue, stylesHook.detailValue])}
              textAlign="right"
              interactive={false}
              selectable
            />
          </View>
        </View>

        {/* To address - sent transactions only, when exactly one external output (single recipient or rest is change) */}
        {txValue !== null &&
          txValue < 0 &&
          (() => {
            const externalAddresses = arrDiff(from, to.filter(onlyUnique));
            if (externalAddresses.length !== 1) return null;
            const displayText = externalAddresses.map(shortenCounterpartyName).join(', ');
            const copyText = externalAddresses.join(', ');
            return (
              <View style={[styles.detailRow, stylesHook.detailRow, scaledStyles.detailRow]}>
                <BlueText style={[styles.detailLabel, stylesHook.detailLabel]}>{loc.transactions.details_to_address}</BlueText>
                <View style={styles.detailValueContainer}>
                  <View style={styles.detailValueCopyContainer}>
                    <CopyTextToClipboard
                      containerStyle={StyleSheet.flatten([styles.detailValueEllipsisContainer, detailValueWidthStyle])}
                      text={copyText}
                      displayText={displayText}
                      style={StyleSheet.flatten([
                        styles.detailValue,
                        stylesHook.detailValue,
                        styles.detailValueEllipsisText,
                        detailValueWidthStyle,
                      ])}
                      numberOfLines={1}
                      ellipsizeMode="middle"
                      textAlign="right"
                      interactive={false}
                      selectable
                    />
                  </View>
                </View>
              </View>
            );
          })()}

        {/* Transaction ID - display shortened so it stays on one line on Android; copy still gets full hash */}
        {transactionId && (
          <View style={[styles.detailRow, stylesHook.detailRow, scaledStyles.detailRow]}>
            <BlueText style={[styles.detailLabel, stylesHook.detailLabel]}>{loc.transactions.details_id}</BlueText>
            <View style={styles.detailValueContainer}>
              <View style={styles.detailValueCopyContainer}>
                <CopyTextToClipboard
                  containerStyle={StyleSheet.flatten([styles.detailValueEllipsisContainer, detailValueWidthStyle])}
                  ref={transactionIdCopyRef}
                  text={transactionId}
                  displayText={shortenTxHash(transactionId)}
                  accessibilityLabel={transactionId}
                  buttonTestID="TransactionIdCopyButton"
                  textTestID="TransactionIdDisplayText"
                  style={StyleSheet.flatten([
                    styles.detailValue,
                    stylesHook.detailValue,
                    styles.detailValueEllipsisText,
                    detailValueWidthStyle,
                  ])}
                  numberOfLines={1}
                  ellipsizeMode="middle"
                  textAlign="right"
                  selectable
                />
              </View>
            </View>
          </View>
        )}

        {/* Note/Memo */}
        <View style={[styles.detailRow, styles.detailRowLast, stylesHook.detailRow, scaledStyles.detailRow]}>
          <BlueText style={[styles.detailLabel, stylesHook.detailLabel]}>{loc.transactions.details_note}</BlueText>
          <View style={styles.detailValueContainer}>
            {memo ? (
              <TouchableOpacity onPress={handleNotePress} activeOpacity={0.7} style={styles.memoContainer}>
                <BlueText style={[styles.memoText, stylesHook.memoText]} numberOfLines={0}>
                  {memo}
                </BlueText>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={handleNotePress}
                style={[styles.addButton, stylesHook.addButton, scaledStyles.addButton]}
                activeOpacity={0.7}
              >
                <BlueText
                  style={[styles.addButtonText, stylesHook.addButtonText]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {loc.transactions.details_add_note}
                </BlueText>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </SettingsSection>

      {/* Advanced Section */}
      <SettingsSection
        title={loc.transactions.details_advanced}
        containerStyle={styles.sectionMargins}
        onHeaderPress={toggleAdvancedDetails}
        headerRight={
          <Icon
            name={isAdvancedExpanded ? 'chevron-up' : 'chevron-down'}
            type="font-awesome"
            size={16}
            color={colors.alternativeTextColor}
          />
        }
      >
        {isAdvancedExpanded && (
          <View style={[styles.advancedContent, stylesHook.advancedContent]}>
            {/* Fee Rate */}
            <View style={[styles.detailRow, stylesHook.detailRow, scaledStyles.detailRow]}>
              <BlueText style={[styles.detailLabel, stylesHook.detailLabel]}>{loc.transactions.details_fee_rate}</BlueText>
              <View style={styles.detailValueContainer}>
                <CopyTextToClipboard
                  text={feeRate != null ? `${Number(feeRate.toFixed(1))} sats/vb` : '-'}
                  style={StyleSheet.flatten([styles.detailValue, stylesHook.detailValue])}
                  textAlign="right"
                  interactive={false}
                  selectable
                />
              </View>
            </View>

            {/* Size */}
            <View style={[styles.detailRow, stylesHook.detailRow, scaledStyles.detailRow]}>
              <BlueText style={[styles.detailLabel, stylesHook.detailLabel]}>{loc.transactions.details_size}</BlueText>
              <View style={styles.detailValueContainer}>
                <CopyTextToClipboard
                  text={tx.size ? `${tx.size} B` : '-'}
                  style={StyleSheet.flatten([styles.detailValue, stylesHook.detailValue])}
                  textAlign="right"
                  interactive={false}
                  selectable
                />
              </View>
            </View>

            {/* Virtual Size */}
            <View style={[styles.detailRow, stylesHook.detailRow, scaledStyles.detailRow]}>
              <BlueText style={[styles.detailLabel, stylesHook.detailLabel]}>{loc.transactions.details_virtual_size}</BlueText>
              <View style={styles.detailValueContainer}>
                <CopyTextToClipboard
                  text={tx.vsize ? `${tx.vsize} vB` : '-'}
                  style={StyleSheet.flatten([styles.detailValue, stylesHook.detailValue])}
                  textAlign="right"
                  interactive={false}
                  selectable
                />
              </View>
            </View>

            {/* Transaction Hex */}
            <View style={[styles.detailRow, stylesHook.detailRow, scaledStyles.detailRow]}>
              <BlueText style={[styles.detailLabel, stylesHook.detailLabel]}>{loc.transactions.details_tx_hex}</BlueText>
              <View style={styles.detailValueContainer}>
                {txHex ? (
                  <CopyTextToClipboard
                    ref={transactionHexCopyRef}
                    text={txHex}
                    displayText={loc.transactions.details_copy}
                    style={StyleSheet.flatten([styles.detailValue, stylesHook.detailValue])}
                    textAlign="right"
                  />
                ) : isLoadingHex ? (
                  <ActivityIndicator size="small" />
                ) : (
                  <CopyTextToClipboard
                    text="-"
                    style={StyleSheet.flatten([styles.detailValue, stylesHook.detailValue])}
                    textAlign="right"
                  />
                )}
              </View>
            </View>

            {/* Inputs */}
            {tx.inputs && tx.inputs.length > 0 && (
              <View style={[styles.detailRowFullWidth, stylesHook.detailRowFullWidth]}>
                <BlueText style={[styles.detailLabelFullWidth, stylesHook.detailLabel]}>
                  {loc.formatString(loc.transactions.details_inputs_count, {
                    count: tx.inputs.length,
                  })}
                </BlueText>
                <View style={styles.detailValueFullWidth}>
                  {from.filter(onlyUnique).length > 0 && renderSection(from.filter(onlyUnique))}
                </View>
              </View>
            )}

            {/* Outputs */}
            {tx.outputs && tx.outputs.length > 0 && (
              <View style={[styles.detailRowFullWidth, styles.detailRowLast, stylesHook.detailRowFullWidth]}>
                <BlueText style={[styles.detailLabelFullWidth, stylesHook.detailLabel]}>
                  {loc.formatString(loc.transactions.details_outputs_count, {
                    count: tx.outputs.length,
                  })}
                </BlueText>
                <View style={styles.detailValueFullWidth}>{to.filter(onlyUnique).length > 0 && renderSection(to.filter(onlyUnique))}</View>
              </View>
            )}
          </View>
        )}
      </SettingsSection>
    </SafeAreaScrollView>
  );
};

export default TransactionStatus;

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 0,
    paddingTop: 42,
    paddingBottom: 42,
  },
  valueCard: {
    marginTop: 0,
    backgroundColor: 'transparent',
    marginHorizontal: 24,
    marginBottom: 42,
    padding: 0,
  },
  counterpartyContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 24,
    marginBottom: 32,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  counterpartyAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterpartyAvatarText: {
    fontSize: 16,
    fontWeight: '600',
  },
  counterpartyName: {
    marginLeft: 12,
    fontSize: 16,
    fontWeight: '500',
  },
  valueContent: {
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
    overflow: 'visible',
    width: '100%',
  },
  value: {
    fontSize: 40,
    fontWeight: '700',
    letterSpacing: -0.5,
    lineHeight: 48,
    paddingTop: 8,
    minHeight: 38,
  },
  valueFullWidth: {
    width: '100%',
    flexShrink: 1,
  },
  valueUnit: {
    fontSize: 18,
    fontWeight: '600',
    lineHeight: 24,
  },
  localCurrency: {
    fontSize: 16,
    fontWeight: '600',

    marginTop: 6,
    lineHeight: 20,
  },
  stateCard: {
    marginTop: 0,
    borderRadius: 12,
    marginHorizontal: 24,
    marginBottom: 42,
  },
  stateSection: {
    alignItems: 'flex-start',
    paddingTop: 16,
    paddingBottom: 16,
    paddingHorizontal: 20,
  },
  stateIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
    flex: 1,
  },
  stateLabelContainer: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    marginLeft: 8,
    flex: 1,
    minWidth: 0,
  },
  stateLabel: {
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 22,
    marginBottom: 0,
  },
  stateValue: {
    fontSize: 13,
    marginBottom: 0,
    marginTop: 0,
  },
  stateValueInline: {
    marginBottom: 0,
  },
  stateButtons: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 12,
    width: '100%',
    paddingHorizontal: 0,
  },
  speedUpButton: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  speedUpButtonText: {
    fontSize: 15,
    fontWeight: '500',
    textAlign: 'center',
  },
  cancelButton: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  cancelButtonText: {
    fontSize: 15,
    fontWeight: '500',
    textAlign: 'center',
  },
  card: {
    borderRadius: 12,
    marginHorizontal: 24,
    marginBottom: 42,
    padding: 20,
  },
  memoContainer: {
    flex: 1,
    alignItems: 'flex-end',
    maxWidth: '100%',
    flexShrink: 1,
  },
  sectionMargins: {
    marginHorizontal: 24,
    marginBottom: 42,
  },
  explorerButton: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
    alignSelf: 'flex-end',
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  explorerButtonText: {
    fontSize: 15,
    fontWeight: '500',
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 0,
    minHeight: 24,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  detailRowLast: {
    borderBottomWidth: 0,
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
  },
  detailRowFullWidth: {
    flexDirection: 'column',
    marginBottom: 0,
    minHeight: 24,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
  },
  detailLabel: {
    fontSize: 16,
    fontWeight: '500',
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
    lineHeight: 22,
    paddingRight: 12,
  },
  detailLabelFullWidth: {
    fontSize: 16,
    fontWeight: '500',
    lineHeight: 22,
    marginBottom: 8,
  },
  detailValueContainer: {
    flex: 1,
    minWidth: 0,
    maxWidth: '100%',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    flexShrink: 0,
  },
  detailValueCopyContainer: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  // Ellipsis container: bounded width so Text with numberOfLines + ellipsizeMode works (Repeato guide)
  detailValueEllipsisContainer: {
    flex: 1,
    minWidth: 0,
  },
  // Text style for single-line ellipsis in row layout (flex: 1 so text adjusts to container)
  detailValueEllipsisText: {
    flex: 1,
    minWidth: 0,
  },
  detailValueFullWidth: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  addressRow: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  addressLabelPill: {
    maxWidth: '86%',
    marginTop: 4,
  },
  detailValue: {
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 22,
    textAlign: 'right',
    flexShrink: 1,
    minWidth: 0,
  },
  memoText: {
    fontSize: 15,
    lineHeight: 20,
    textAlign: 'right',
    flexShrink: 1,
  },
  addButton: {
    paddingVertical: 4,
    paddingHorizontal: 12,
    borderRadius: 6,
    alignSelf: 'flex-end',
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addButtonText: {
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 20,
  },
  advancedContent: {
    marginTop: 0,
    paddingTop: 0,
    paddingBottom: 0,
    borderTopWidth: 1,
  },
  weOwnAddress: {
    fontWeight: '700',
  },
});
