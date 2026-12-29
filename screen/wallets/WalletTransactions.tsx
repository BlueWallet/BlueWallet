import { useScanQRCode } from '../../hooks/useScanQRCode';
import { useNavigation, RouteProp, useFocusEffect, useRoute, useLocale } from '@react-navigation/native';
import * as RNLocalize from 'react-native-localize';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  findNodeHandle,
  FlatList,
  Platform,
  PixelRatio,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  RefreshControl,
  NativeScrollEvent,
  NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from '../../components/Icon';
import * as BlueElectrum from '../../blue_modules/BlueElectrum';
import { isDesktop } from '../../blue_modules/environment';
import * as fs from '../../blue_modules/fs';
import triggerHapticFeedback, { HapticFeedbackTypes } from '../../blue_modules/hapticFeedback';
import { LightningArkWallet } from '../../class/wallets/lightning-ark-wallet';
import { LightningCustodianWallet } from '../../class/wallets/lightning-custodian-wallet';
import { MultisigHDWallet } from '../../class/wallets/multisig-hd-wallet';
import { WatchOnlyWallet } from '../../class/wallets/watch-only-wallet';
import presentAlert, { AlertType } from '../../components/Alert';
import { BitcoinRampButtons } from '../../components/BitcoinRampButtons';
import { buyBitcoinButtonVariant, resolveBuyBitcoinReceiveAddress } from '../../components/BuyBitcoinButton';
import { canOfferSellBitcoin } from '../../components/SellBitcoinButton';
import { FButton, FContainer, FloatButtonsBottomFade, getFloatingButtonReservedHeight } from '../../components/FloatButtons';
import { useTheme } from '../../components/themes';
import { TransactionListItem } from '../../components/TransactionListItem';
import { TX_ROW_BASE_HEIGHT } from '../../components/ListItem';
import TransactionsNavigationHeader, { actionKeys } from '../../components/TransactionsNavigationHeader';
import { unlockWithBiometrics, useBiometrics } from '../../hooks/useBiometrics';
import loc, { formatBalance } from '../../loc';
import { Chain } from '../../models/bitcoinUnits';
import ActionSheet from '../ActionSheet';
import { useStorage } from '../../hooks/context/useStorage';
import WatchOnlyWarning from '../../components/WatchOnlyWarning';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { DetailViewStackParamList } from '../../navigation/DetailViewStackParamList';
import { Transaction, TWallet } from '../../class/wallets/types';
import type { WalletTransactionsRouteProps } from '../../navigation/helpers/getWalletTransactionsOptions';
import { presentWalletExportReminder } from '../../helpers/presentWalletExportReminder';
import assert from 'assert';
import useScreenMenuActions from '../../hooks/useScreenMenuActions';
import { useSettings } from '../../hooks/context/useSettings';
import useWalletSubscribe from '../../hooks/useWalletSubscribe';
import { getClipboardContent } from '../../blue_modules/clipboard';
import HandOffComponent from '../../components/HandOffComponent';
import { HandOffActivityType } from '../../components/types';
import WalletGradient from '../../class/wallet-gradient';
import { errorMessage } from '../../helpers/errorMessage';

const buttonFontSize =
  PixelRatio.roundToNearestPixel(Dimensions.get('window').width / 26) > 22
    ? 22
    : PixelRatio.roundToNearestPixel(Dimensions.get('window').width / 26);

type RouteProps = RouteProp<DetailViewStackParamList, 'WalletTransactions'>;

type WalletTransactionsProps = NativeStackScreenProps<DetailViewStackParamList, 'WalletTransactions'>;

/** Scroll offset after which the compact wallet name + balance header is shown. */
const SCROLLED_HEADER_SHOW_OFFSET = 180;

const WalletTransactions: React.FC<WalletTransactionsProps> = ({ route }: { route: WalletTransactionsRouteProps }) => {
  const scanQRCode = useScanQRCode();
  const { wallets, saveToDisk, sleep } = useStorage();
  const { isBiometricUseCapableAndEnabled } = useBiometrics();
  const { direction } = useLocale();
  const [isLoading, setIsLoading] = useState(false);
  const { params } = useRoute<RouteProps>();
  const { walletID, refillWalletID } = params;
  const wallet = useWalletSubscribe(walletID);
  const [limit, setLimit] = useState(15);
  const [pageSize] = useState(20);
  const navigation = useNavigation();
  const { navigate, setParams } = navigation;
  const { colors } = useTheme();
  const { isElectrumDisabled } = useSettings();
  const insets = useSafeAreaInsets();
  const { fontScale, height: windowHeight } = useWindowDimensions();
  const [listHeaderHeight, setListHeaderHeight] = useState(0);
  const navBarHeight = Platform.select({ ios: 44, android: 56, default: 44 }) ?? 44;
  const headerOverlayHeight = insets.top + navBarHeight;
  const walletActionButtonsRef = useRef<View>(null);
  const [lastFetchTimestamp, setLastFetchTimestamp] = useState(() => wallet._lastTxFetch || 0);
  const [fetchFailures, setFetchFailures] = useState(0);
  const [balance, setBalance] = useState(wallet.getBalance());
  const [displayUnit, setDisplayUnit] = useState(wallet.preferredBalanceUnit);
  const [isUnitSwitching, setIsUnitSwitching] = useState(false);
  const [isWatchOnlyWarningVisible, setIsWatchOnlyWarningVisible] = useState<boolean>(() => {
    return wallet.type === WatchOnlyWallet.type && wallet.isWatchOnlyWarningVisible;
  });
  const MAX_FAILURES = 3;
  const flatListRef = useRef<FlatList<Transaction>>(null);
  const headerRef = useRef<View>(null);
  const headerScrolledRef = useRef(false);

  const stylesHook = StyleSheet.create({
    listHeaderText: {
      color: colors.foregroundColor,
    },
    listFooterStyle: {
      height: '100%',
      backgroundColor: colors.background,
    },
    backgroundContainer: {
      backgroundColor: colors.background,
    },
    contentBottomInset: {
      paddingBottom: insets.bottom + getFloatingButtonReservedHeight(fontScale, insets.bottom),
    },
    contentHorizontalInsets: {
      paddingLeft: insets.left,
      paddingRight: insets.right,
    },
    activityIndicatorStyle: {
      backgroundColor: colors.background,
    },
    sendIcon: {
      transform: [{ rotate: direction === 'rtl' ? '-225deg' : '225deg' }],
    },
    receiveIcon: {
      transform: [{ rotate: direction === 'rtl' ? '-45deg' : '45deg' }],
    },
    emptyBuyState: {
      minHeight: Math.max(280, windowHeight - listHeaderHeight),
      justifyContent: 'center',
      paddingHorizontal: 16,
      // Float buttons cover the bottom of this area, so extra padding lifts the group into the open space.
      paddingBottom: getFloatingButtonReservedHeight(fontScale, insets.bottom) + 64,
      backgroundColor: colors.background,
    },
  });

  const onBarCodeRead = useCallback(
    (ret: { data?: string }) => {
      if (!isLoading) {
        setIsLoading(true);
        const parameters = {
          walletID,
          uri: ret.data,
        };
        if (wallet.chain === Chain.ONCHAIN) {
          navigate('SendDetailsRoot', {
            screen: 'SendDetails',
            params: parameters,
          });
        } else {
          navigate('ScanLNDInvoiceRoot', {
            screen: 'ScanLNDInvoice',
            params: parameters,
          });
        }
        setIsLoading(false);
      }
    },
    [isLoading, walletID, wallet.chain, navigate],
  );

  useEffect(() => {
    // keep local display unit in sync when wallet changes (e.g., switching wallets)
    setDisplayUnit(wallet.preferredBalanceUnit);
  }, [wallet, walletID]);

  useEffect(() => {
    setIsWatchOnlyWarningVisible(wallet.type === WatchOnlyWallet.type && wallet.isWatchOnlyWarningVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletID]);

  const sortedTransactions = useMemo(() => {
    const txs = wallet.getTransactions();
    txs.sort((a, b) => b.timestamp - a.timestamp);
    return txs;
  }, [wallet]);

  const getTransactions = useCallback((lmt = Infinity): Transaction[] => sortedTransactions.slice(0, lmt), [sortedTransactions]);

  const loadMoreTransactions = useCallback(() => {
    if (getTransactions(Infinity).length > limit) {
      setLimit(prev => prev + pageSize);
    }
  }, [getTransactions, limit, pageSize]);

  const refreshTransactions = useCallback(
    async (isManualRefresh = false) => {
      console.debug('refreshTransactions, ', wallet.getLabel());
      if (isElectrumDisabled || isLoading) return;

      const MIN_REFRESH_INTERVAL = 5000; // 5 seconds
      if (!isManualRefresh && lastFetchTimestamp !== 0 && Date.now() - lastFetchTimestamp < MIN_REFRESH_INTERVAL) {
        return; // Prevent auto-refreshing if last fetch was too recent
      }

      if (fetchFailures >= MAX_FAILURES && !isManualRefresh) {
        return; // Silently stop auto-retrying, but allow manual refresh
      }

      // Only show loading indicator on manual refresh or after first successful fetch
      if (isManualRefresh || lastFetchTimestamp !== 0) {
        setIsLoading(true);
      }

      let smthChanged = false;
      try {
        if (!(await BlueElectrum.ensureConnected())) {
          throw new Error(loc.errors.network);
        }
        if (wallet.allowBIP47() && wallet.isBIP47Enabled() && 'fetchBIP47SenderPaymentCodes' in wallet) {
          await wallet.fetchBIP47SenderPaymentCodes();
        }
        const oldBalance = wallet.getBalance();
        await wallet.fetchBalance();
        if (oldBalance !== wallet.getBalance()) smthChanged = true;
        const oldTxLen = wallet.getTransactions().length;
        await wallet.fetchTransactions();
        if ('fetchPendingTransactions' in wallet) {
          await wallet.fetchPendingTransactions();
        }
        if ('fetchUserInvoices' in wallet) {
          await wallet.fetchUserInvoices();
        }
        if (oldTxLen !== wallet.getTransactions().length) smthChanged = true;

        // Success - reset failure counter and update timestamps
        setFetchFailures(0);
        const newTimestamp = Date.now();
        setLastFetchTimestamp(newTimestamp);
      } catch (err) {
        const message = errorMessage(err);
        setFetchFailures(prev => {
          const newFailures = prev + 1;
          // Only show error on final attempt for automatic refresh
          if ((isManualRefresh || newFailures === MAX_FAILURES) && newFailures >= MAX_FAILURES) {
            if (message) {
              presentAlert({ message, type: AlertType.Toast });
            }
          }
          setIsLoading(true);
          return newFailures;
        });
      } finally {
        if (smthChanged) {
          await saveToDisk();
          setLimit(prev => prev + pageSize);
        }
        setIsLoading(false);
      }
    },
    [wallet, isElectrumDisabled, isLoading, saveToDisk, pageSize, lastFetchTimestamp, fetchFailures],
  );

  useEffect(() => {
    if (lastFetchTimestamp === 0 && !isLoading && !isElectrumDisabled) {
      refreshTransactions(false).catch(console.error);
    }
  }, [wallet, isElectrumDisabled, isLoading, refreshTransactions, lastFetchTimestamp]);

  const isLightning = useCallback((): boolean => wallet.chain === Chain.OFFCHAIN || false, [wallet]);
  const renderListFooterComponent = () => {
    // if not all txs rendered - display indicator
    return wallet.getTransactions().length > limit ? (
      <ActivityIndicator style={[styles.activityIndicator, stylesHook.activityIndicatorStyle]} />
    ) : (
      <View style={stylesHook.listFooterStyle} />
    );
  };

  const navigateToSendScreen = () => {
    navigate('SendDetailsRoot', {
      screen: 'SendDetails',
      params: {
        walletID,
      },
    });
  };

  const refillFromWallet = useCallback(
    async (selectedWalletID: string) => {
      assert(
        wallet.type === LightningCustodianWallet.type || wallet.type === LightningArkWallet.type,
        `internal error, wallet is not ${LightningCustodianWallet.type} or ${LightningArkWallet.type}`,
      );

      // getting refill address, either cached or from the server:
      let toAddress;
      if (wallet.refill_addressess.length > 0) {
        toAddress = wallet.refill_addressess[0];
      } else {
        try {
          await wallet.fetchBtcAddress();
          toAddress = wallet.refill_addressess[0];
        } catch (Err) {
          return presentAlert({
            message: (Err as Error).message,
            type: AlertType.Toast,
          });
        }
      }

      // navigating to pay screen where user can pay to refill address:
      navigate('SendDetailsRoot', {
        screen: 'SendDetails',
        params: {
          transactionMemo: loc.lnd.refill_lnd_balance,
          address: toAddress,
          walletID: selectedWalletID,
        },
      });
    },
    [navigate, wallet],
  );

  useEffect(() => {
    if (!refillWalletID) return;
    setParams({ refillWalletID: undefined });
    if (wallets.some(w => w.getID() === refillWalletID)) {
      refillFromWallet(refillWalletID).catch(error => presentAlert({ message: errorMessage(error), type: AlertType.Toast }));
    }
  }, [refillFromWallet, refillWalletID, setParams, wallets]);

  const navigateToViewEditCosigners = useCallback(() => {
    navigate('ViewEditMultisigCosigners', {
      walletID,
    });
  }, [navigate, walletID]);

  const onManageFundsPressed = useCallback(
    (id: string) => {
      if (id === actionKeys.Refill) {
        const availableWallets = wallets.filter(item => item.chain === Chain.ONCHAIN && item.allowSend());
        if (availableWallets.length === 0) {
          presentAlert({ message: loc.lnd.refill_create });
        } else {
          navigate('SelectWallet', { chainType: Chain.ONCHAIN });
        }
      } else if (id === actionKeys.RefillWithExternalWallet) {
        navigate('ReceiveDetails', { walletID });
      }
    },
    [navigate, walletID, wallets],
  );

  const txRowHeight = Math.round(TX_ROW_BASE_HEIGHT * fontScale);

  const getItemLayout = useCallback(
    (_: unknown, index: number) => ({
      length: txRowHeight,
      offset: txRowHeight * index,
      index,
    }),
    [txRowHeight],
  );

  const renderItem = useCallback(
    // react/no-unused-prop-types misfires on inline arrow renderers: it reads the
    // destructured `item: Transaction` annotation as a propTypes definition and
    // ignores that the value is consumed on the next line.
    // eslint-disable-next-line react/no-unused-prop-types
    ({ item }: { item: Transaction }) => (
      // Ark wallet rows lack on-chain `hash` and instead carry a synthetic
      // `txid` (`swap-…`, `ark-…`, `boarding-…`, `boarding-utxo-…`). Falling
      // back to `txid` prevents multiple Ark rows from sharing
      // `key={undefined}`, which made React reuse stale memoized renders
      // across rows.
      <TransactionListItem
        key={item.hash ?? item.txid}
        item={item}
        itemPriceUnit={displayUnit}
        walletID={walletID}
        applyHorizontalSafeAreaInsets
      />
    ),
    [displayUnit, walletID],
  );

  const choosePhoto = () => {
    fs.showImagePickerAndReadImage()
      .then(data => {
        if (data) {
          onBarCodeRead({ data });
        }
      })
      .catch(error => {
        console.log(error);
        triggerHapticFeedback(HapticFeedbackTypes.NotificationError);
        presentAlert({ title: loc.errors.error, message: error.message });
      });
  };

  const _keyExtractor = useCallback((item: Transaction, index: number) => item.hash || item.txid || index.toString(), []);

  const pasteFromClipboard = async () => {
    onBarCodeRead({ data: await getClipboardContent() });
  };

  const sendButtonPress = () => {
    if (wallet.chain === Chain.OFFCHAIN) {
      return navigate('ScanLNDInvoiceRoot', {
        screen: 'ScanLNDInvoice',
        params: { walletID },
      });
    }

    if (wallet.type === WatchOnlyWallet.type && wallet.isHd() && !wallet.useWithHardwareWalletEnabled()) {
      return Alert.alert(
        loc.wallets.details_title,
        loc.transactions.enable_offline_signing,
        [
          {
            text: loc._.ok,
            onPress: async () => {
              wallet.setUseWithHardwareWalletEnabled(true);
              await saveToDisk();
              navigateToSendScreen();
            },
            style: 'default',
          },
          { text: loc._.cancel, onPress: () => {}, style: 'cancel' },
        ],
        { cancelable: false },
      );
    }

    navigateToSendScreen();
  };

  const sendButtonLongPress = async () => {
    const isClipboardEmpty = (await getClipboardContent())?.trim().length === 0;
    const options = [loc._.cancel, loc.wallets.list_long_choose, loc.wallets.list_long_scan];
    const cancelButtonIndex = 0;

    if (!isClipboardEmpty) {
      options.push(loc.wallets.paste_from_clipboard);
    }

    const anchor = findNodeHandle(walletActionButtonsRef.current);
    if (anchor === null) return;

    ActionSheet.showActionSheetWithOptions(
      {
        title: loc.send.header,
        options,
        cancelButtonIndex,
        anchor,
      },
      async buttonIndex => {
        switch (buttonIndex) {
          case 0:
            break;
          case 1: {
            choosePhoto();
            break;
          }
          case 2: {
            scanQRCode({ showFileImportButton: true }).then(result => {
              if (result.status === 'scanned') onBarCodeRead({ data: result.data });
            });
            break;
          }
          case 3:
            if (!isClipboardEmpty) {
              pasteFromClipboard();
            }
            break;
        }
      },
    );
  };

  const receiveButtonPress = () => {
    if (wallet.chain === Chain.OFFCHAIN) {
      navigate('LNDCreateInvoiceRoot', {
        screen: 'LNDCreateInvoice',
        params: { walletID },
      });
    } else {
      navigate('ReceiveDetails', { walletID });
    }
  };

  const hideBalanceInRecentMenu = wallet.hideBalance;
  const hideFromRecentMenu = wallet.getHideTransactionsInWalletsList?.() ?? false;
  const recentWallet = useMemo(() => {
    const formattedBalance = !hideBalanceInRecentMenu && Number.isFinite(balance) ? formatBalance(balance, displayUnit, true) : '';
    const title = formattedBalance ? `${wallet.getLabel()} — ${formattedBalance}` : wallet.getLabel();
    return {
      id: `wallet:${walletID}`,
      kind: 'wallet' as const,
      title,
      walletID,
    };
  }, [balance, displayUnit, hideBalanceInRecentMenu, wallet, walletID]);

  useScreenMenuActions(
    {
      reloadTransactions: !isElectrumDisabled && !isLoading ? () => refreshTransactions(true) : undefined,
      send: wallet.allowSend() || (wallet.type === WatchOnlyWallet.type && wallet.isHd()) ? sendButtonPress : undefined,
      receive: wallet.allowReceive() ? receiveButtonPress : undefined,
      walletDetails: !isLoading ? () => navigate('WalletDetails', { walletID }) : undefined,
    },
    hideFromRecentMenu ? undefined : recentWallet,
  );

  useFocusEffect(
    useCallback(() => {
      // sync once on focus so balance is fresh after returning to screen
      headerScrolledRef.current = false;
      navigation.setParams({ headerIsScrolled: false });
      setBalance(wallet.getBalance());
      const interval = setInterval(() => setBalance(wallet.getBalance()), 1000);
      return () => clearInterval(interval);
    }, [navigation, wallet]),
  );

  const walletBalance = useMemo(() => {
    if (wallet.hideBalance) return '';
    if (!Number.isFinite(balance)) return '';
    const formatted = formatBalance(balance, displayUnit, true);
    return formatted || '0';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet, wallet.hideBalance, displayUnit, balance]);

  const walletLabel = wallet.getLabel();
  const headerValuesRef = useRef({
    walletID: '',
    walletLabel: '',
    balance: '',
  });
  useEffect(() => {
    const current = { walletID, walletLabel, balance: walletBalance };
    const previous = headerValuesRef.current;
    if (current.walletID === previous.walletID && current.walletLabel === previous.walletLabel && current.balance === previous.balance) {
      return;
    }
    headerValuesRef.current = current;
    navigation.setParams({
      headerWalletLabel: walletLabel,
      headerWalletBalance: walletBalance,
    });
  }, [navigation, walletBalance, walletID, walletLabel]);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offsetY = event.nativeEvent.contentOffset.y;
      const scrolled = offsetY >= SCROLLED_HEADER_SHOW_OFFSET;
      if (scrolled === headerScrolledRef.current) return;
      headerScrolledRef.current = scrolled;
      navigation.setParams({ headerIsScrolled: scrolled });
    },
    [navigation],
  );

  const buyBitcoinCountry = RNLocalize.getCountry();
  const buyBitcoinVariant = buyBitcoinButtonVariant(wallet.chain, sortedTransactions.length, buyBitcoinCountry);
  const showSellBitcoin = canOfferSellBitcoin(
    wallet.allowSend(),
    wallet.type === WatchOnlyWallet.type,
    balance,
    wallet.useWithHardwareWalletEnabled(),
  );

  const getRampReceiveAddress = useCallback(async (): Promise<string | undefined> => {
    return resolveBuyBitcoinReceiveAddress(wallet, {
      isElectrumDisabled,
      sleep,
      saveToDisk,
    });
  }, [isElectrumDisabled, saveToDisk, sleep, wallet]);

  // Element, not a component function. FlatList mounts a function header as its own
  // component type, and this screen builds a new function every render, which would
  // remount the buy and sell buttons and drop their in-flight locks when saveToDisk updates wallets.
  const listHeader = (
    <View
      ref={headerRef}
      onLayout={event => {
        const nextHeight = Math.round(event.nativeEvent.layout.height);
        setListHeaderHeight(prev => (prev === nextHeight ? prev : nextHeight));
      }}
    >
      <TransactionsNavigationHeader
        headerOverlayHeight={headerOverlayHeight}
        wallet={wallet}
        onWalletUnitChange={async selectedUnit => {
          setIsUnitSwitching(true);
          setDisplayUnit(selectedUnit);
          if ('setPreferredBalanceUnit' in wallet) {
            wallet.setPreferredBalanceUnit(selectedUnit);
          } else {
            (wallet as TWallet).preferredBalanceUnit = selectedUnit;
          }
          await saveToDisk();
          setTimeout(() => {
            setIsUnitSwitching(false);
          }, 50);
        }}
        unit={displayUnit}
        unitSwitching={isUnitSwitching}
        onWalletBalanceVisibilityChange={async shouldHideBalance => {
          try {
            const isBiometricsEnabled = await isBiometricUseCapableAndEnabled();
            if (wallet.hideBalance && !shouldHideBalance && isBiometricsEnabled) {
              if (!(await unlockWithBiometrics())) {
                return;
              }
            }
            wallet.hideBalance = shouldHideBalance;
            await saveToDisk();
          } catch (error) {
            console.error('Failed to toggle balance visibility:', error);
          }
        }}
        onManageFundsPressed={id => {
          if (wallet.type === MultisigHDWallet.type) {
            navigateToViewEditCosigners();
          } else if (wallet.type === LightningCustodianWallet.type || wallet.type === LightningArkWallet.type) {
            if (wallet.getUserHasSavedExport()) {
              if (!id) return;
              onManageFundsPressed(id);
            } else {
              presentWalletExportReminder()
                .then(async saved => {
                  if (!id || !saved) return;
                  wallet.setUserHasSavedExport(true);
                  await saveToDisk();
                  onManageFundsPressed(id);
                })
                .catch(() => {
                  navigate('WalletExport', {
                    walletID,
                  });
                });
            }
          }
        }}
      />
      {buyBitcoinVariant === 'list' ? (
        <View style={[styles.transactionsSection, stylesHook.backgroundContainer, stylesHook.contentHorizontalInsets]}>
          <BitcoinRampButtons variant="list" showSell={showSellBitcoin} getReceiveAddress={getRampReceiveAddress} />
        </View>
      ) : null}
      <View style={[styles.flex, buyBitcoinVariant === 'list' ? null : styles.transactionsSection, stylesHook.backgroundContainer]}>
        <View style={[styles.listHeaderTextRow, stylesHook.contentHorizontalInsets]}>
          <Text style={[styles.listHeaderText, stylesHook.listHeaderText]}>{loc.transactions.list_title}</Text>
        </View>
      </View>
      <View style={[stylesHook.backgroundContainer, stylesHook.contentHorizontalInsets]}>
        {wallet.type === WatchOnlyWallet.type && isWatchOnlyWarningVisible && (
          <WatchOnlyWarning
            handleDismiss={() => {
              setIsWatchOnlyWarningVisible(false);
              wallet.isWatchOnlyWarningVisible = false;
              saveToDisk().catch((error: unknown) => console.warn('WalletTransactions: saveToDisk failed', error));
            }}
          />
        )}
      </View>
    </View>
  );

  useEffect(() => {
    setLimit(15);
    headerScrolledRef.current = false;
    navigation.setParams({ headerIsScrolled: false });
    if (flatListRef.current) {
      flatListRef.current.scrollToOffset({ offset: 0, animated: true });
    }
  }, [navigation, walletID]);

  return (
    <View style={[styles.flex, { backgroundColor: WalletGradient.headerColorFor(wallet.type) }]} testID="TransactionsListView">
      <FlatList<Transaction>
        ref={flatListRef}
        style={styles.flatList}
        getItemLayout={getItemLayout}
        updateCellsBatchingPeriod={50}
        onEndReachedThreshold={0.3}
        onEndReached={loadMoreTransactions}
        ListFooterComponent={renderListFooterComponent}
        data={getTransactions(limit)}
        extraData={[wallet, displayUnit, wallet.hideBalance, buyBitcoinVariant, showSellBitcoin]}
        keyExtractor={_keyExtractor}
        renderItem={renderItem}
        initialNumToRender={10}
        removeClippedSubviews={false}
        contentContainerStyle={[styles.contentContainer, stylesHook.backgroundContainer, stylesHook.contentBottomInset]}
        contentInsetAdjustmentBehavior="never"
        maxToRenderPerBatch={10}
        onScroll={handleScroll}
        windowSize={15}
        scrollEventThrottle={16}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          buyBitcoinVariant === 'empty' ? (
            <View style={stylesHook.emptyBuyState}>
              <Text numberOfLines={0} style={styles.emptyTxs} testID="TransactionsListEmpty">
                {loc.wallets.list_empty_txs1}
              </Text>
              <BitcoinRampButtons variant="empty" showSell={showSellBitcoin} getReceiveAddress={getRampReceiveAddress} />
            </View>
          ) : (
            <ScrollView style={[styles.emptyTxsContainer, stylesHook.backgroundContainer]} contentContainerStyle={styles.scrollViewContent}>
              <Text numberOfLines={0} style={styles.emptyTxs} testID="TransactionsListEmpty">
                {(isLightning() && loc.wallets.list_empty_txs1_lightning) || loc.wallets.list_empty_txs1}
              </Text>
              {isLightning() && <Text style={styles.emptyTxsLightning}>{loc.wallets.list_empty_txs2_lightning}</Text>}
            </ScrollView>
          )
        }
        refreshControl={
          !isDesktop && !isElectrumDisabled ? (
            <RefreshControl
              refreshing={isLoading}
              onRefresh={() => refreshTransactions(true)}
              tintColor={Platform.OS === 'ios' ? 'transparent' : colors.msSuccessCheck}
              progressViewOffset={headerOverlayHeight}
            />
          ) : undefined
        }
      />

      {isLoading && Platform.OS === 'ios' && (
        <ActivityIndicator
          style={[styles.refreshSpinner, { top: headerOverlayHeight + 12, transform: [{ scale: 1.4 }] }]}
          color="#ffffff"
          size="small"
          pointerEvents="none"
        />
      )}

      <FloatButtonsBottomFade />
      <FContainer ref={walletActionButtonsRef}>
        {wallet.allowReceive() && (
          <FButton
            testID="ReceiveButton"
            text={loc.receive.header}
            onPress={receiveButtonPress}
            icon={
              <View style={styles.iconContainer}>
                <Icon
                  name="arrow-down"
                  size={buttonFontSize}
                  type="font-awesome"
                  color={colors.buttonAlternativeTextColor}
                  style={stylesHook.receiveIcon}
                />
              </View>
            }
          />
        )}
        {(wallet.allowSend() || (wallet.type === WatchOnlyWallet.type && wallet.isHd())) && (
          <FButton
            onLongPress={sendButtonLongPress}
            onPress={sendButtonPress}
            text={loc.send.header}
            testID="SendButton"
            icon={
              <View style={styles.iconContainer}>
                <Icon
                  name="arrow-down"
                  size={buttonFontSize}
                  type="font-awesome"
                  color={colors.buttonAlternativeTextColor}
                  style={stylesHook.sendIcon}
                />
              </View>
            }
          />
        )}
      </FContainer>
      {wallet.chain === Chain.ONCHAIN && wallet.type !== MultisigHDWallet.type && wallet.getXpub && wallet.getXpub() ? (
        <HandOffComponent
          title={wallet.getLabel()}
          type={HandOffActivityType.Xpub}
          url={`https://www.blockonomics.co/#/search?q=${wallet.getXpub()}`}
        />
      ) : null}
    </View>
  );
};

export default WalletTransactions;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flatList: { flex: 1, backgroundColor: 'transparent' },
  transactionsSection: { marginTop: -1 },
  scrollViewContent: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingBottom: 500,
  },
  activityIndicator: { marginVertical: 20 },
  listHeaderTextRow: {
    flex: 1,
    marginHorizontal: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  listHeaderText: {
    marginTop: 16,
    marginBottom: 16,
    fontWeight: 'bold',
    fontSize: 24,
  },
  contentContainer: { flexGrow: 1 },
  refreshSpinner: { position: 'absolute', alignSelf: 'center', zIndex: 10 },
  emptyTxsContainer: { height: '10%', minHeight: '10%', flex: 1 },
  emptyTxs: {
    fontSize: 18,
    color: '#9aa0aa',
    textAlign: 'center',
    marginVertical: 16,
  },
  emptyTxsLightning: {
    fontSize: 18,
    color: '#9aa0aa',
    textAlign: 'center',
    fontWeight: '600',
  },
  iconContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    width: buttonFontSize * 1.5,
    height: buttonFontSize * 1.5,
    overflow: 'visible',
  },
});
