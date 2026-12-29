import { useDrawerStatus } from '@react-navigation/drawer';
import { StackActions, useNavigation } from '@react-navigation/native';
import React, { lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  View,
  Platform,
  Text,
  StyleSheet,
  Pressable,
  Image,
  useWindowDimensions,
} from 'react-native';
import Share from 'react-native-share';
import type { NativeStackHeaderItem, NativeStackNavigationOptions } from '@react-navigation/native-stack';
import navigationStyle, { CloseButtonPosition, receiveSheetOptions } from '../components/navigationStyle';
import type { ScreenDeps } from '../components/navigationStyle';
import { useTheme } from '../components/themes';
import type { Theme } from '../components/themes';
import loc from '../loc';
import TransactionStatus from '../screen/transactions/TransactionStatus';
import WalletsList from '../screen/wallets/WalletsList';
import { DetailViewStack } from './index';
import { withLazySuspense } from './LazyLoadingIndicator';
import { navigationGuardRouter } from './navigationGuard';
import Icon from '../components/Icon';
import DrawerHeaderToggle from '../components/DrawerHeaderToggle';
import SettingsButton from '../components/icons/SettingsButton';
import { useSettings } from '../hooks/context/useSettings';
import { useStorage } from '../hooks/context/useStorage';
import { WalletTransactionsStatus } from '../components/Context/StorageProvider';
import AddWalletButton from '../components/AddWalletButton';
import getWalletTransactionsOptions from './helpers/getWalletTransactionsOptions';
import { createSettingsScreenOptions, getSettingsHeaderOptions } from './helpers/getSettingsHeaderOptions';
import { isDesktop, isIOS26OrHigher } from '../blue_modules/environment';
import * as BlueElectrum from '../blue_modules/BlueElectrum';
import { ConnectionPollContext } from './ConnectionPollContext';
import type { DetailViewStackParamList } from './DetailViewStackParamList';

const LNDViewAdditionalInvoicePreImage = lazy(() => import('../screen/lnd/lndViewAdditionalInvoicePreImage'));
const LazyLNDViewAdditionalInvoicePreImage = withLazySuspense(LNDViewAdditionalInvoicePreImage);
const LNDViewInvoice = lazy(() => import('../screen/lnd/lndViewInvoice'));
const LazyLNDViewInvoice = withLazySuspense(LNDViewInvoice);
const LnurlAuth = lazy(() => import('../screen/lnd/lnurlAuth'));
const LazyLnurlAuth = withLazySuspense(LnurlAuth);
const LnurlPay = lazy(() => import('../screen/lnd/lnurlPay'));
const LazyLnurlPay = withLazySuspense(LnurlPay);
const LnurlPaySuccess = lazy(() => import('../screen/lnd/lnurlPaySuccess'));
const LazyLnurlPaySuccess = withLazySuspense(LnurlPaySuccess);
const Broadcast = lazy(() => import('../screen/send/Broadcast'));
const LazyBroadcast = withLazySuspense(Broadcast);
const IsItMyAddress = lazy(() => import('../screen/settings/IsItMyAddress'));
const LazyIsItMyAddress = withLazySuspense(IsItMyAddress);
const Success = lazy(() => import('../screen/send/success'));
const LazySuccess = withLazySuspense(Success);
const CPFP = lazy(() => import('../screen/transactions/CPFP'));
const LazyCPFP = withLazySuspense(CPFP);
const RBFBumpFee = lazy(() => import('../screen/transactions/RBFBumpFee'));
const LazyRBFBumpFee = withLazySuspense(RBFBumpFee);
const RBFCancel = lazy(() => import('../screen/transactions/RBFCancel'));
const LazyRBFCancel = withLazySuspense(RBFCancel);
const WalletAddresses = lazy(() => import('../screen/wallets/WalletAddresses'));
const LazyWalletAddresses = withLazySuspense(WalletAddresses);
const WalletDetails = lazy(() => import('../screen/wallets/WalletDetails'));
const LazyWalletDetails = withLazySuspense(WalletDetails);
const GenerateWord = lazy(() => import('../screen/wallets/generateWord'));
const LazyGenerateWord = withLazySuspense(GenerateWord);
const SelectWallet = lazy(() => import('../screen/wallets/SelectWallet'));
const LazySelectWallet = withLazySuspense(SelectWallet);
const WalletTransactions = lazy(() => import('../screen/wallets/WalletTransactions'));
const LazyWalletTransactions = withLazySuspense(WalletTransactions);
const Settings = lazy(() => import('../screen/settings/Settings'));
const LazySettings = withLazySuspense(Settings);
const Currency = lazy(() => import('../screen/settings/Currency'));
const LazyCurrency = withLazySuspense(Currency);
const GeneralSettings = lazy(() => import('../screen/settings/GeneralSettings'));
const LazyGeneralSettings = withLazySuspense(GeneralSettings);
const PlausibleDeniability = lazy(() => import('../screen/PlausibleDeniability'));
const LazyPlausibleDeniability = withLazySuspense(PlausibleDeniability);
const Licensing = lazy(() => import('../screen/settings/Licensing'));
const LazyLicensing = withLazySuspense(Licensing);
const NetworkSettings = lazy(() => import('../screen/settings/NetworkSettings'));
const LazyNetworkSettings = withLazySuspense(NetworkSettings);
const SettingsBlockExplorer = lazy(() => import('../screen/settings/SettingsBlockExplorer'));
const LazySettingsBlockExplorer = withLazySuspense(SettingsBlockExplorer);
const About = lazy(() => import('../screen/settings/About'));
const LazyAbout = withLazySuspense(About);
// import DefaultView from '../screen/settings/DefaultView'; // Commented out - not accessible from UI
const ElectrumSettings = lazy(() => import('../screen/settings/ElectrumSettings'));
const LazyElectrumSettings = withLazySuspense(ElectrumSettings);
const EncryptStorage = lazy(() => import('../screen/settings/EncryptStorage'));
const LazyEncryptStorage = withLazySuspense(EncryptStorage);
const Language = lazy(() => import('../screen/settings/Language'));
const LazyLanguage = withLazySuspense(Language);
const LightningSettings = lazy(() => import('../screen/settings/LightningSettings'));
const LazyLightningSettings = withLazySuspense(LightningSettings);
const NotificationSettings = lazy(() => import('../screen/settings/NotificationSettings'));
const LazyNotificationSettings = withLazySuspense(NotificationSettings);
const SelfTest = lazy(() => import('../screen/settings/SelfTest'));
const LazySelfTest = withLazySuspense(SelfTest);
const ReleaseNotes = lazy(() => import('../screen/settings/ReleaseNotes'));
const LazyReleaseNotes = withLazySuspense(ReleaseNotes);
const SettingsTools = lazy(() => import('../screen/settings/SettingsTools'));
const LazySettingsTools = withLazySuspense(SettingsTools);
const PromptPasswordConfirmationSheet = lazy(() => import('../screen/PromptPasswordConfirmationSheet'));
const LazyPromptPasswordConfirmationSheet = withLazySuspense(PromptPasswordConfirmationSheet);
const ManageWallets = lazy(() => import('../screen/wallets/ManageWallets'));
const LazyManageWallets = withLazySuspense(ManageWallets);
const ReceiveDetails = lazy(() => import('../screen/receive/ReceiveDetails'));
const LazyReceiveDetails = withLazySuspense(ReceiveDetails);
const ReceiveCustomAmountSheet = lazy(() => import('../screen/receive/ReceiveCustomAmountSheet'));
const LazyReceiveCustomAmountSheet = withLazySuspense(ReceiveCustomAmountSheet);
const ReceiveMoreOptionsSheet = lazy(() => import('../screen/receive/ReceiveMoreOptionsSheet'));
const LazyReceiveMoreOptionsSheet = withLazySuspense(ReceiveMoreOptionsSheet);
const ReceiveAddressLabelSheet = lazy(() => import('../screen/receive/ReceiveAddressLabelSheet'));
const LazyReceiveAddressLabelSheet = withLazySuspense(ReceiveAddressLabelSheet);

type HeaderRightItem = ReturnType<NonNullable<NativeStackNavigationOptions['unstable_headerRightItems']>>[number];
type HeaderLeftProps = Parameters<NonNullable<NativeStackNavigationOptions['headerLeft']>>[0];

const TransactionStatusByIdentity = ({ route }: { route: { params: { hash?: string; walletID?: string } } }) => (
  <TransactionStatus key={`${route.params.walletID}:${route.params.hash}`} />
);

const PaymentCodesList = lazy(() => import('../screen/wallets/PaymentCodesList'));
const PaymentCodesListComponent = withLazySuspense(PaymentCodesList);

const UpdatingLabel: React.FC<{ containerStyle: object; textStyle: object }> = ({ containerStyle, textStyle }) => {
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.55,
          duration: 600,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 600,
          useNativeDriver: true,
        }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [opacity]);

  return (
    <View style={containerStyle}>
      <Animated.Text style={[textStyle, { opacity }]}>{loc.transactions.updating}</Animated.Text>
    </View>
  );
};

type ManageWalletsCloseButtonProps = {
  onPress: () => void;
  closeImage: Theme['closeImage'];
};

const ManageWalletsCloseButton: React.FC<ManageWalletsCloseButtonProps> = ({ onPress, closeImage }) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={loc._.close}
    style={({ pressed }) => [styles.headerIconButton, pressed && styles.headerIconButtonPressed]}
    onPress={onPress}
    testID="NavigationCloseButton"
  >
    <Image source={closeImage} />
  </Pressable>
);

const makeManageWalletsHeaderLeft = (
  onPress: () => void,
  closeImage: Theme['closeImage'],
  renderDrawerToggle?: () => React.ReactNode,
): NonNullable<NativeStackNavigationOptions['headerLeft']> => {
  return () =>
    React.createElement(
      React.Fragment,
      null,
      React.createElement(ManageWalletsCloseButton, { onPress, closeImage }),
      renderDrawerToggle?.(),
    );
};

type OfflineModePillProps = {
  onPress: () => void;
  backgroundColor: string;
};

const OfflineModePill: React.FC<OfflineModePillProps> = ({ onPress, backgroundColor }) => (
  <Pressable onPress={onPress} style={[styles.updatingLabelContainer, styles.offlineLabelRow, { backgroundColor }]}>
    <Icon name="mask" type="font-awesome-6" size={14} color="#ffffff" style={styles.offlineLabelIcon} />
    <Text style={styles.offlineLabelText}>{loc.settings.electrum_offline_mode}</Text>
  </Pressable>
);

type NotConnectedPillProps = {
  onPress: () => void;
  backgroundColor: string;
  textColor: string;
};

const NotConnectedPill: React.FC<NotConnectedPillProps> = ({ onPress, backgroundColor, textColor }) => (
  <Pressable onPress={onPress} style={[styles.updatingLabelContainer, { backgroundColor }]}>
    <Text style={[styles.updatingLabelText, { color: textColor }]}>{loc.settings.electrum_connected_not}</Text>
  </Pressable>
);

type UpdatingPillProps = {
  backgroundColor: string;
  textColor: string;
};

const UpdatingPill: React.FC<UpdatingPillProps> = ({ backgroundColor, textColor }) => (
  <UpdatingLabel
    containerStyle={[styles.updatingLabelContainer, { backgroundColor }]}
    textStyle={[styles.updatingLabelText, { color: textColor }]}
  />
);

const DetailViewStackScreensStack = ({ onToggleDrawer, canToggleDrawer }: { onToggleDrawer: () => void; canToggleDrawer: boolean }) => {
  const theme = useTheme();
  const navigation = useNavigation();
  const { walletTransactionUpdateStatus } = useStorage();
  const { isElectrumDisabled } = useSettings();
  const { width: windowWidth } = useWindowDimensions();
  const isDrawerOpen = useDrawerStatus() === 'open';
  const restoreDrawerToggleFocus = useRef(false);
  const handleDrawerToggle = useCallback(() => {
    restoreDrawerToggleFocus.current = true;
    onToggleDrawer();
  }, [onToggleDrawer]);
  const renderDrawerToggle = useCallback(
    ({ tintColor }: HeaderLeftProps) => (
      <DrawerHeaderToggle isDrawerOpen={isDrawerOpen} onToggle={handleDrawerToggle} tintColor={tintColor ?? theme.colors.foregroundColor} />
    ),
    [handleDrawerToggle, isDrawerOpen, theme.colors.foregroundColor],
  );
  useEffect(() => {
    if (!restoreDrawerToggleFocus.current) return;
    restoreDrawerToggleFocus.current = false;
    const frame = requestAnimationFrame(() => {
      AccessibilityInfo.isScreenReaderEnabled()
        .then(enabled => {
          if (!enabled) return;
          AccessibilityInfo.announceForAccessibility(isDrawerOpen ? loc.menu.sidebar_opened : loc.menu.sidebar_closed);
        })
        .catch(() => {});
    });
    return () => cancelAnimationFrame(frame);
  }, [isDrawerOpen]);
  const [electrumConnected, setElectrumConnected] = useState<boolean | null>(null);

  // Probe connection health from the UI (e.g. WalletsList focus / 30s timer).
  // BlueElectrum.ping() reflects the result into the shared connection state, which
  // we observe via the subscription below — no need to set local state here.
  const pollConnection = useCallback(async () => {
    if (isElectrumDisabled) return;
    await BlueElectrum.ping();
  }, [isElectrumDisabled]);

  // Mirror BlueElectrum's connection state into local UI state.
  useEffect(() => {
    if (isElectrumDisabled) {
      setElectrumConnected(null);
      return;
    }
    const sync = () => setElectrumConnected(BlueElectrum.isConnected());
    sync();
    const unsubscribe = BlueElectrum.subscribeConnectionState(sync);
    // Kick off an initial probe so the header pill reflects reality after mount.
    BlueElectrum.ping().catch(() => {});
    return unsubscribe;
  }, [isElectrumDisabled]);

  // On foreground transition, proactively heal: ensureConnected() takes the fast
  // ping path when the socket is alive (no-op) and rebuilds the connection only
  // when needed. This replaces the old "ping → maybe show network alert" path that
  // could surface a false alert after iOS suspend/resume.
  useEffect(() => {
    if (isElectrumDisabled) return;
    const subscription = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') {
        BlueElectrum.ensureConnected().catch(() => {});
      }
    });
    return () => subscription.remove();
  }, [isElectrumDisabled]);

  // While we believe we're disconnected, ask BlueElectrum to keep trying to
  // reconnect (silently — the red "Not connected" pill is the only UI signal).
  useEffect(() => {
    if (isElectrumDisabled || electrumConnected !== false) return;
    const interval = setInterval(() => {
      BlueElectrum.ensureConnected().catch(() => {});
    }, 3000);
    return () => clearInterval(interval);
  }, [isElectrumDisabled, electrumConnected]);

  const connectionPollContextValue = useMemo(() => ({ pollConnection }), [pollConnection]);

  const navigateToAddWallet = useCallback(() => {
    navigation.navigate('AddWalletRoot');
  }, [navigation]);

  const navigateToSettings = useCallback(() => {
    navigation.navigate('DrawerRoot', {
      screen: 'DetailViewStackScreensStack',
      params: {
        screen: 'Settings',
      },
    });
  }, [navigation]);

  const navigateToManageWallets = useCallback(() => {
    navigation.navigate('DetailViewStackScreensStack', {
      screen: 'ManageWallets',
    });
  }, [navigation]);

  const RightBarButtons = useMemo(
    () => (
      <>
        {!isDrawerOpen && (
          <>
            <AddWalletButton onPress={navigateToAddWallet} />
            {!isDesktop && <View style={styles.width24} />}
          </>
        )}
        {!isDesktop && <SettingsButton onPress={navigateToSettings} onManageWalletPress={navigateToManageWallets} />}
      </>
    ),
    [isDrawerOpen, navigateToAddWallet, navigateToManageWallets, navigateToSettings],
  );

  const navigateToElectrumSettings = useCallback(() => {
    const routeNames = navigation.getState()?.routeNames;
    if (routeNames?.includes('ElectrumSettings')) {
      navigation.navigate('ElectrumSettings');
    } else {
      navigation.navigate('DetailViewStackScreensStack', { screen: 'ElectrumSettings' });
    }
  }, [navigation]);

  const renderManageWalletsHeaderLeft = useCallback(
    (options: NativeStackNavigationOptions, { navigation: screenNavigation }: ScreenDeps) => ({
      ...options,
      headerBackVisible: false,
      headerLeft: makeManageWalletsHeaderLeft(
        () => {
          if (screenNavigation.canGoBack()) screenNavigation.goBack();
          else screenNavigation.dispatch(StackActions.popTo('WalletsList'));
        },
        theme.closeImage,
        canToggleDrawer ? () => renderDrawerToggle({}) : undefined,
      ),
    }),
    [theme.closeImage, canToggleDrawer, renderDrawerToggle],
  );

  const walletListScreenOptions = useMemo<NativeStackNavigationOptions>(() => {
    const isUpdating = walletTransactionUpdateStatus !== WalletTransactionsStatus.NONE;
    const showOffline = isElectrumDisabled;
    // When the user explicitly pulls to refresh, we always prefer showing
    // the "Updating..." pill over "Not connected" during that refresh.
    const showNotConnected = !isElectrumDisabled && electrumConnected === false && !isUpdating;
    const showUpdating = !isElectrumDisabled && isUpdating;

    const renderConnectionStatus = () => {
      if (showOffline) {
        const offlineBg = theme.dark ? theme.colors.darkGray : '#000000';
        return React.createElement(OfflineModePill, { onPress: navigateToElectrumSettings, backgroundColor: offlineBg });
      }
      if (showNotConnected) {
        return React.createElement(NotConnectedPill, {
          onPress: () => {
            BlueElectrum.presentElectrumDisconnectedHelpAlert().catch(() => {
              /* alert helper failed; ignore */
            });
          },
          backgroundColor: theme.colors.redBG,
          textColor: theme.colors.redText,
        });
      }
      if (showUpdating) {
        return React.createElement(UpdatingPill, {
          backgroundColor: theme.colors.lightButton,
          textColor: theme.colors.foregroundColor,
        });
      }
      return null;
    };

    const renderHeaderLeft = () => {
      const status = renderConnectionStatus();
      if (!canToggleDrawer) return status;
      return (
        <>
          {status}
          {status && <View style={styles.width24} />}
          {renderDrawerToggle({})}
        </>
      );
    };

    return {
      title: '',
      headerLargeTitle: false,
      headerShadowVisible: false,
      ...(isIOS26OrHigher ? { headerTransparent: true } : { headerStyle: { backgroundColor: theme.colors.customHeader } }),
      headerLeft: renderHeaderLeft,
      headerRight: () => RightBarButtons,
      ...(isIOS26OrHigher
        ? {
            unstable_headerLeftItems: (): NativeStackHeaderItem[] => {
              const items: NativeStackHeaderItem[] = [];
              const element = renderConnectionStatus();
              if (element != null) items.push({ type: 'custom', element, hidesSharedBackground: true });
              if (canToggleDrawer) {
                items.push({ type: 'custom', element: renderDrawerToggle({}), hidesSharedBackground: true });
              }
              return items;
            },
            unstable_headerRightItems: () => {
              const items: HeaderRightItem[] = [];
              if (!isDrawerOpen) {
                items.push({
                  type: 'button',
                  label: loc.wallets.add_title,
                  icon: { type: 'sfSymbol', name: 'plus' },
                  variant: 'prominent',
                  tintColor: theme.colors.headerProminentButtonBackgroundColor,
                  identifier: 'AddWalletButton',
                  accessibilityLabel: loc.wallets.add_title,
                  onPress: navigateToAddWallet,
                });
              }
              if (!isDesktop) {
                items.push({
                  type: 'button',
                  label: loc.settings.default_title,
                  icon: { type: 'sfSymbol', name: 'ellipsis' },
                  identifier: 'SettingsButton',
                  accessibilityLabel: loc.settings.default_title,
                  onPress: navigateToSettings,
                });
              }
              return items;
            },
          }
        : {}),
    };
  }, [
    RightBarButtons,
    canToggleDrawer,
    isDrawerOpen,
    theme.colors.customHeader,
    theme.colors.headerProminentButtonBackgroundColor,
    theme.colors.foregroundColor,
    theme.colors.lightButton,
    theme.colors.redBG,
    theme.colors.redText,
    theme.colors.darkGray,
    theme.dark,
    electrumConnected,
    isElectrumDisabled,
    navigateToElectrumSettings,
    navigateToAddWallet,
    navigateToSettings,
    renderDrawerToggle,
    walletTransactionUpdateStatus,
  ]);

  const settingsScreenOptions = createSettingsScreenOptions(theme);

  return (
    <ConnectionPollContext.Provider value={connectionPollContextValue}>
      <DetailViewStack.Navigator
        UNSTABLE_router={navigationGuardRouter}
        initialRouteName="WalletsList"
        screenOptions={{
          headerShadowVisible: false,
          animationTypeForReplace: 'push',
          ...(canToggleDrawer
            ? {
                headerBackVisible: true,
                headerLeft: renderDrawerToggle,
              }
            : {}),
        }}
      >
        <DetailViewStack.Screen name="WalletsList" component={WalletsList} options={navigationStyle(walletListScreenOptions)(theme)} />
        <DetailViewStack.Screen
          name="WalletTransactions"
          component={LazyWalletTransactions}
          options={({ route }) =>
            getWalletTransactionsOptions({
              route,
              screenWidth: windowWidth,
              headerTintColor: theme.colors.foregroundColor,
              dark: theme.dark,
            })
          }
        />
        <DetailViewStack.Screen
          name="WalletDetails"
          component={LazyWalletDetails}
          options={navigationStyle({
            headerTitle: '',
            statusBarStyle: 'auto',
            headerStyle: {
              backgroundColor: theme.colors.background,
            },
          })(theme)}
        />
        <DetailViewStack.Screen
          name="TransactionStatus"
          component={TransactionStatusByIdentity}
          initialParams={{
            hash: undefined,
            walletID: undefined,
          }}
          options={({ route, navigation: transactionNavigation }) =>
            navigationStyle({
              title: loc.transactions.details_title,
              headerStyle: {
                backgroundColor: theme.colors.customHeader,
              },
            })(theme)({ route, navigation: transactionNavigation })
          }
        />
        <DetailViewStack.Screen name="CPFP" component={LazyCPFP} options={navigationStyle({ title: loc.transactions.cpfp_title })(theme)} />
        <DetailViewStack.Screen
          name="RBFBumpFee"
          component={LazyRBFBumpFee}
          options={navigationStyle({ title: loc.transactions.rbf_title })(theme)}
        />
        <DetailViewStack.Screen
          name="RBFCancel"
          component={LazyRBFCancel}
          options={navigationStyle({ title: loc.transactions.cancel_title })(theme)}
        />
        <DetailViewStack.Screen
          name="SelectWallet"
          component={LazySelectWallet}
          options={navigationStyle({ title: loc.wallets.select_wallet })(theme)}
        />
        <DetailViewStack.Screen
          name="LNDViewInvoice"
          component={LazyLNDViewInvoice}
          options={navigationStyle({
            headerTitle: loc.lndViewInvoice.lightning_invoice,
            headerRight: () => null,
            headerStyle: {
              backgroundColor: theme.colors.customHeader,
            },
          })(theme)}
        />
        <DetailViewStack.Screen
          name="LNDViewAdditionalInvoicePreImage"
          component={LazyLNDViewAdditionalInvoicePreImage}
          options={navigationStyle({ title: loc.lndViewInvoice.additional_info })(theme)}
        />

        <DetailViewStack.Screen name="Broadcast" component={LazyBroadcast} options={settingsScreenOptions(loc.send.create_broadcast)} />
        <DetailViewStack.Screen
          name="IsItMyAddress"
          component={LazyIsItMyAddress}
          options={settingsScreenOptions(loc.is_it_my_address.title)}
        />
        <DetailViewStack.Screen name="GenerateWord" component={LazyGenerateWord} options={settingsScreenOptions(loc.autofill_word.title)} />
        <DetailViewStack.Screen
          name="LnurlPay"
          component={LazyLnurlPay}
          options={navigationStyle({
            title: '',
            closeButtonPosition: CloseButtonPosition.Right,
          })(theme)}
        />
        <DetailViewStack.Screen
          name="PaymentCodeList"
          component={PaymentCodesListComponent}
          options={navigationStyle({ title: loc.bip47.contacts })(theme)}
        />

        <DetailViewStack.Screen
          name="LnurlPaySuccess"
          component={LazyLnurlPaySuccess}
          options={navigationStyle({
            title: '',
            closeButtonPosition: CloseButtonPosition.Right,
            headerBackVisible: false,
            gestureEnabled: false,
          })(theme)}
        />
        <DetailViewStack.Screen name="LnurlAuth" component={LazyLnurlAuth} options={navigationStyle({ title: '' })(theme)} />
        <DetailViewStack.Screen
          name="Success"
          component={LazySuccess}
          options={{
            headerShown: false,
            gestureEnabled: false,
          }}
        />
        <DetailViewStack.Screen
          name="WalletAddresses"
          component={LazyWalletAddresses}
          options={navigationStyle({ title: loc.addresses.addresses_title })(theme)}
        />

        <DetailViewStack.Screen name="Settings" component={LazySettings} options={settingsScreenOptions(loc.settings.header)} />
        <DetailViewStack.Screen name="Currency" component={LazyCurrency} options={settingsScreenOptions(loc.settings.currency)} />
        <DetailViewStack.Screen
          name="GeneralSettings"
          component={LazyGeneralSettings}
          options={settingsScreenOptions(loc.settings.general)}
        />
        <DetailViewStack.Screen
          name="PlausibleDeniability"
          component={LazyPlausibleDeniability}
          options={settingsScreenOptions(loc.plausibledeniability.title)}
        />
        <DetailViewStack.Screen name="Licensing" component={LazyLicensing} options={settingsScreenOptions(loc.settings.license)} />
        <DetailViewStack.Screen
          name="NetworkSettings"
          component={LazyNetworkSettings}
          options={settingsScreenOptions(loc.settings.network)}
        />
        <DetailViewStack.Screen
          name="SettingsBlockExplorer"
          component={LazySettingsBlockExplorer}
          options={settingsScreenOptions(loc.settings.block_explorer)}
        />

        <DetailViewStack.Screen name="About" component={LazyAbout} options={settingsScreenOptions(loc.settings.about)} />
        {/* <DetailViewStack.Screen
        name="DefaultView"
        component={DefaultView}
        options={settingsScreenOptions(loc.settings.default_title)}
      /> */}
        <DetailViewStack.Screen
          name="ElectrumSettings"
          component={LazyElectrumSettings}
          options={navigationStyle(getSettingsHeaderOptions(loc.settings.electrum_settings_server, theme))(theme)}
          initialParams={{ server: undefined }}
        />
        <DetailViewStack.Screen
          name="EncryptStorage"
          component={LazyEncryptStorage}
          options={settingsScreenOptions(loc.settings.encrypt_title)}
        />
        <DetailViewStack.Screen name="Language" component={LazyLanguage} options={settingsScreenOptions(loc.settings.language)} />
        <DetailViewStack.Screen
          name="LightningSettings"
          component={LazyLightningSettings}
          options={settingsScreenOptions(loc.settings.lightning_settings)}
        />
        <DetailViewStack.Screen
          name="NotificationSettings"
          component={LazyNotificationSettings}
          options={settingsScreenOptions(loc.settings.notifications)}
        />
        <DetailViewStack.Screen name="SelfTest" component={LazySelfTest} options={settingsScreenOptions(loc.settings.selfTest)} />
        <DetailViewStack.Screen
          name="ReleaseNotes"
          component={LazyReleaseNotes}
          options={settingsScreenOptions(loc.settings.about_release_notes)}
        />
        <DetailViewStack.Screen name="SettingsTools" component={LazySettingsTools} options={settingsScreenOptions(loc.settings.tools)} />
        <DetailViewStack.Screen
          name="PromptPasswordConfirmationSheet"
          component={LazyPromptPasswordConfirmationSheet}
          options={navigationStyle({
            title: loc.settings.password,
            presentation: 'formSheet',
            sheetAllowedDetents: Platform.OS === 'ios' ? 'fitToContents' : [0.9],
            sheetGrabberVisible: true,
            closeButtonPosition: CloseButtonPosition.Right,
            headerBackButtonDisplayMode: 'minimal',
          })(theme)}
        />
        <DetailViewStack.Screen
          name="ManageWallets"
          component={LazyManageWallets}
          options={navigationStyle(
            {
              presentation: 'fullScreenModal',
              title: loc.wallets.manage_title,
              headerShown: true,
              headerRight: undefined,
              headerStyle: {
                backgroundColor: theme.colors.customHeader,
              },
            },
            renderManageWalletsHeaderLeft,
          )(theme)}
        />
        <DetailViewStack.Screen name="ReceiveDetails" component={LazyReceiveDetails} options={createReceiveDetailsOptions(theme)} />
        <DetailViewStack.Screen
          name="ReceiveCustomAmount"
          component={LazyReceiveCustomAmountSheet}
          options={receiveSheetOptions(loc.receive.details_setAmount, 0.9)(theme)}
        />
        <DetailViewStack.Screen
          name="ReceiveMoreOptions"
          component={LazyReceiveMoreOptionsSheet}
          options={receiveSheetOptions(loc.receive.details_more_options)(theme)}
        />
        <DetailViewStack.Screen
          name="ReceiveAddressLabel"
          component={LazyReceiveAddressLabelSheet}
          options={receiveSheetOptions(loc.receive.option_label)(theme)}
        />
      </DetailViewStack.Navigator>
    </ConnectionPollContext.Provider>
  );
};

export default DetailViewStackScreensStack;

const styles = StyleSheet.create({
  headerIconButton: {
    minWidth: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerIconButtonPressed: {
    opacity: 0.6,
  },
  width24: {
    width: 24,
  },
  updatingLabelContainer: {
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  offlineLabelRow: {
    flexDirection: 'row',
  },
  offlineLabelIcon: {
    marginRight: 6,
  },
  offlineLabelText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
  updatingLabelText: {
    fontSize: 13,
    fontWeight: '700',
  },
});

const createReceiveDetailsOptions = (theme: ReturnType<typeof useTheme>) =>
  navigationStyle<DetailViewStackParamList, 'ReceiveDetails'>(
    {
      title: loc.receive.header,
      closeButtonPosition: CloseButtonPosition.Right,
      headerShown: true,
      presentation: 'modal',
      headerBackVisible: false,
    },
    (options, { route }) => {
      if (!isIOS26OrHigher) return options;

      const shareMessage = route.params.headerShareMessage;
      return {
        ...options,
        unstable_headerLeftItems: () => [
          {
            type: 'button',
            label: loc.receive.details_share,
            icon: { type: 'sfSymbol', name: 'square.and.arrow.up' },
            identifier: 'ShareButton',
            accessibilityLabel: loc.receive.details_share,
            disabled: !shareMessage,
            onPress: () => {
              if (!shareMessage) return;
              Share.open({ message: shareMessage }).catch(error => console.debug('Error sharing:', error));
            },
          },
        ],
      };
    },
  )(theme);
