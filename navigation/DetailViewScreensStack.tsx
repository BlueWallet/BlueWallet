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
  findNodeHandle,
  useWindowDimensions,
} from 'react-native';
import Share from 'react-native-share';
import type { NativeStackHeaderItem, NativeStackNavigationOptions } from '@react-navigation/native-stack';
import navigationStyle, { CloseButtonPosition, receiveSheetOptions } from '../components/navigationStyle';
import type { ScreenDeps } from '../components/navigationStyle';
import { useTheme } from '../components/themes';
import type { Theme } from '../components/themes';
import loc from '../loc';
import LNDViewAdditionalInvoicePreImage from '../screen/lnd/lndViewAdditionalInvoicePreImage';
import LNDViewInvoice from '../screen/lnd/lndViewInvoice';
import LnurlAuth from '../screen/lnd/lnurlAuth';
import LnurlPay from '../screen/lnd/lnurlPay';
import LnurlPaySuccess from '../screen/lnd/lnurlPaySuccess';
import Broadcast from '../screen/send/Broadcast';
import IsItMyAddress from '../screen/settings/IsItMyAddress';
import Success from '../screen/send/success';
import CPFP from '../screen/transactions/CPFP';
import RBFBumpFee from '../screen/transactions/RBFBumpFee';
import RBFCancel from '../screen/transactions/RBFCancel';
import TransactionStatus from '../screen/transactions/TransactionStatus';
import WalletAddresses from '../screen/wallets/WalletAddresses';
import WalletDetails from '../screen/wallets/WalletDetails';
import GenerateWord from '../screen/wallets/generateWord';
import SelectWallet from '../screen/wallets/SelectWallet';
import WalletsList from '../screen/wallets/WalletsList';
import { DetailViewStack } from './index';
import { withLazySuspense } from './LazyLoadingIndicator';
import { navigationGuardRouter } from './navigationGuard';
import Icon from '../components/Icon';
import SettingsButton from '../components/icons/SettingsButton';
import { useSettings } from '../hooks/context/useSettings';
import { useStorage } from '../hooks/context/useStorage';
import { WalletTransactionsStatus } from '../components/Context/StorageProvider';
import WalletTransactions from '../screen/wallets/WalletTransactions';
import AddWalletButton from '../components/AddWalletButton';
import Settings from '../screen/settings/Settings';
import Currency from '../screen/settings/Currency';
import GeneralSettings from '../screen/settings/GeneralSettings';
import PlausibleDeniability from '../screen/PlausibleDeniability';
import Licensing from '../screen/settings/Licensing';
import NetworkSettings from '../screen/settings/NetworkSettings';
import SettingsBlockExplorer from '../screen/settings/SettingsBlockExplorer';
import About from '../screen/settings/About';
// import DefaultView from '../screen/settings/DefaultView'; // Commented out - not accessible from UI
import ElectrumSettings from '../screen/settings/ElectrumSettings';
import EncryptStorage from '../screen/settings/EncryptStorage';
import Language from '../screen/settings/Language';
import LightningSettings from '../screen/settings/LightningSettings';
import NotificationSettings from '../screen/settings/NotificationSettings';
import SelfTest from '../screen/settings/SelfTest';
import ReleaseNotes from '../screen/settings/ReleaseNotes';
import SettingsTools from '../screen/settings/SettingsTools';
import PromptPasswordConfirmationSheet from '../screen/PromptPasswordConfirmationSheet';
import getWalletTransactionsOptions from './helpers/getWalletTransactionsOptions';
import { createSettingsScreenOptions, getSettingsHeaderOptions } from './helpers/getSettingsHeaderOptions';
import { isDesktop, isIOS26OrHigher } from '../blue_modules/environment';
import * as BlueElectrum from '../blue_modules/BlueElectrum';
import { ConnectionPollContext } from './ConnectionPollContext';
import ManageWallets from '../screen/wallets/ManageWallets';
import ReceiveDetails from '../screen/receive/ReceiveDetails';
import ReceiveCustomAmountSheet from '../screen/receive/ReceiveCustomAmountSheet';
import ReceiveMoreOptionsSheet from '../screen/receive/ReceiveMoreOptionsSheet';
import ReceiveAddressLabelSheet from '../screen/receive/ReceiveAddressLabelSheet';
import type { DetailViewStackParamList } from './DetailViewStackParamList';

type HeaderRightItem = ReturnType<NonNullable<NativeStackNavigationOptions['unstable_headerRightItems']>>[number];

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

const DetailViewStackScreensStack = ({
  onCloseDrawer,
  onOpenDrawer,
  canToggleDrawer,
}: {
  onCloseDrawer: () => void;
  onOpenDrawer: () => void;
  canToggleDrawer: boolean;
}) => {
  const theme = useTheme();
  const navigation = useNavigation();
  const { walletTransactionUpdateStatus } = useStorage();
  const { isElectrumDisabled } = useSettings();
  const { width: windowWidth } = useWindowDimensions();
  const isDrawerOpen = useDrawerStatus() === 'open';
  const drawerToggleRef = useRef<View>(null);
  const restoreDrawerToggleFocus = useRef(false);
  const toggleDrawer = useCallback(() => {
    restoreDrawerToggleFocus.current = true;
    if (isDrawerOpen) onCloseDrawer();
    else onOpenDrawer();
  }, [isDrawerOpen, onCloseDrawer, onOpenDrawer]);
  const renderDrawerToggle = useCallback(
    () => (
      <Pressable
        ref={drawerToggleRef}
        accessibilityRole="button"
        accessibilityLabel={isDrawerOpen ? loc.menu.hide_sidebar : loc.menu.show_sidebar}
        accessibilityState={{ expanded: isDrawerOpen }}
        testID={isDrawerOpen ? 'CloseDrawerButton' : 'OpenDrawerButton'}
        onPress={toggleDrawer}
      >
        <Icon size={24} name={isDrawerOpen ? 'chevron-left' : 'chevron-right'} type="material" color={theme.colors.foregroundColor} />
      </Pressable>
    ),
    [isDrawerOpen, theme.colors.foregroundColor, toggleDrawer],
  );
  useEffect(() => {
    if (!restoreDrawerToggleFocus.current) return;
    restoreDrawerToggleFocus.current = false;
    const frame = requestAnimationFrame(() => {
      AccessibilityInfo.isScreenReaderEnabled()
        .then(enabled => {
          if (!enabled) return;
          const tag = findNodeHandle(drawerToggleRef.current);
          if (tag != null) AccessibilityInfo.setAccessibilityFocus(tag);
          else AccessibilityInfo.announceForAccessibility(isDrawerOpen ? loc.menu.hide_sidebar : loc.menu.show_sidebar);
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
        canToggleDrawer ? renderDrawerToggle : undefined,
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
          <Pressable
            ref={drawerToggleRef}
            accessibilityRole="button"
            accessibilityLabel={isDrawerOpen ? loc.menu.hide_sidebar : loc.menu.show_sidebar}
            accessibilityState={{ expanded: isDrawerOpen }}
            testID={isDrawerOpen ? 'CloseDrawerButton' : 'OpenDrawerButton'}
            onPress={toggleDrawer}
          >
            <Icon size={24} name={isDrawerOpen ? 'chevron-left' : 'chevron-right'} type="material" color={theme.colors.foregroundColor} />
          </Pressable>
        </>
      );
    };

    return {
      title: '',
      headerLargeTitle: false,
      headerShadowVisible: false,
      headerStyle: { backgroundColor: theme.colors.customHeader },
      headerLeft: renderHeaderLeft,
      headerRight: () => RightBarButtons,
      unstable_headerLeftItems: (): NativeStackHeaderItem[] => {
        const items: NativeStackHeaderItem[] = [];
        const element = renderConnectionStatus();
        if (element != null) items.push({ type: 'custom', element, hidesSharedBackground: true });
        if (canToggleDrawer) {
          items.push({
            type: 'button',
            label: isDrawerOpen ? loc.menu.hide_sidebar : loc.menu.show_sidebar,
            icon: { type: 'sfSymbol', name: 'sidebar.left' },
            identifier: isDrawerOpen ? 'CloseDrawerButton' : 'OpenDrawerButton',
            accessibilityLabel: isDrawerOpen ? loc.menu.hide_sidebar : loc.menu.show_sidebar,
            onPress: toggleDrawer,
          });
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
            accessibilityLabel: 'AddWalletButton',
            onPress: navigateToAddWallet,
          });
        }
        if (!isDesktop) {
          items.push({
            type: 'button',
            label: loc.settings.default_title,
            icon: { type: 'sfSymbol', name: 'ellipsis' },
            identifier: 'SettingsButton',
            accessibilityLabel: 'SettingsButton',
            onPress: navigateToSettings,
          });
        }
        return items;
      },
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
    toggleDrawer,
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
          component={WalletTransactions}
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
          component={WalletDetails}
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
        <DetailViewStack.Screen name="CPFP" component={CPFP} options={navigationStyle({ title: loc.transactions.cpfp_title })(theme)} />
        <DetailViewStack.Screen
          name="RBFBumpFee"
          component={RBFBumpFee}
          options={navigationStyle({ title: loc.transactions.rbf_title })(theme)}
        />
        <DetailViewStack.Screen
          name="RBFCancel"
          component={RBFCancel}
          options={navigationStyle({ title: loc.transactions.cancel_title })(theme)}
        />
        <DetailViewStack.Screen
          name="SelectWallet"
          component={SelectWallet}
          options={navigationStyle({ title: loc.wallets.select_wallet })(theme)}
        />
        <DetailViewStack.Screen
          name="LNDViewInvoice"
          component={LNDViewInvoice}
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
          component={LNDViewAdditionalInvoicePreImage}
          options={navigationStyle({ title: loc.lndViewInvoice.additional_info })(theme)}
        />

        <DetailViewStack.Screen name="Broadcast" component={Broadcast} options={settingsScreenOptions(loc.send.create_broadcast)} />
        <DetailViewStack.Screen
          name="IsItMyAddress"
          component={IsItMyAddress}
          options={settingsScreenOptions(loc.is_it_my_address.title)}
        />
        <DetailViewStack.Screen name="GenerateWord" component={GenerateWord} options={settingsScreenOptions(loc.autofill_word.title)} />
        <DetailViewStack.Screen
          name="LnurlPay"
          component={LnurlPay}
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
          component={LnurlPaySuccess}
          options={navigationStyle({
            title: '',
            closeButtonPosition: CloseButtonPosition.Right,
            headerBackVisible: false,
            gestureEnabled: false,
          })(theme)}
        />
        <DetailViewStack.Screen name="LnurlAuth" component={LnurlAuth} options={navigationStyle({ title: '' })(theme)} />
        <DetailViewStack.Screen
          name="Success"
          component={Success}
          options={{
            headerShown: false,
            gestureEnabled: false,
          }}
        />
        <DetailViewStack.Screen
          name="WalletAddresses"
          component={WalletAddresses}
          options={navigationStyle({ title: loc.addresses.addresses_title })(theme)}
        />

        <DetailViewStack.Screen name="Settings" component={Settings} options={settingsScreenOptions(loc.settings.header)} />
        <DetailViewStack.Screen name="Currency" component={Currency} options={settingsScreenOptions(loc.settings.currency)} />
        <DetailViewStack.Screen name="GeneralSettings" component={GeneralSettings} options={settingsScreenOptions(loc.settings.general)} />
        <DetailViewStack.Screen
          name="PlausibleDeniability"
          component={PlausibleDeniability}
          options={settingsScreenOptions(loc.plausibledeniability.title)}
        />
        <DetailViewStack.Screen name="Licensing" component={Licensing} options={settingsScreenOptions(loc.settings.license)} />
        <DetailViewStack.Screen name="NetworkSettings" component={NetworkSettings} options={settingsScreenOptions(loc.settings.network)} />
        <DetailViewStack.Screen
          name="SettingsBlockExplorer"
          component={SettingsBlockExplorer}
          options={settingsScreenOptions(loc.settings.block_explorer)}
        />

        <DetailViewStack.Screen name="About" component={About} options={settingsScreenOptions(loc.settings.about)} />
        {/* <DetailViewStack.Screen
        name="DefaultView"
        component={DefaultView}
        options={settingsScreenOptions(loc.settings.default_title)}
      /> */}
        <DetailViewStack.Screen
          name="ElectrumSettings"
          component={ElectrumSettings}
          options={navigationStyle(getSettingsHeaderOptions(loc.settings.electrum_settings_server, theme))(theme)}
          initialParams={{ server: undefined }}
        />
        <DetailViewStack.Screen
          name="EncryptStorage"
          component={EncryptStorage}
          options={settingsScreenOptions(loc.settings.encrypt_title)}
        />
        <DetailViewStack.Screen name="Language" component={Language} options={settingsScreenOptions(loc.settings.language)} />
        <DetailViewStack.Screen
          name="LightningSettings"
          component={LightningSettings}
          options={settingsScreenOptions(loc.settings.lightning_settings)}
        />
        <DetailViewStack.Screen
          name="NotificationSettings"
          component={NotificationSettings}
          options={settingsScreenOptions(loc.settings.notifications)}
        />
        <DetailViewStack.Screen name="SelfTest" component={SelfTest} options={settingsScreenOptions(loc.settings.selfTest)} />
        <DetailViewStack.Screen
          name="ReleaseNotes"
          component={ReleaseNotes}
          options={settingsScreenOptions(loc.settings.about_release_notes)}
        />
        <DetailViewStack.Screen name="SettingsTools" component={SettingsTools} options={settingsScreenOptions(loc.settings.tools)} />
        <DetailViewStack.Screen
          name="PromptPasswordConfirmationSheet"
          component={PromptPasswordConfirmationSheet}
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
          component={ManageWallets}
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
        <DetailViewStack.Screen name="ReceiveDetails" component={ReceiveDetails} options={createReceiveDetailsOptions(theme)} />
        <DetailViewStack.Screen
          name="ReceiveCustomAmount"
          component={ReceiveCustomAmountSheet}
          options={receiveSheetOptions(loc.receive.details_setAmount, 0.9)(theme)}
        />
        <DetailViewStack.Screen
          name="ReceiveMoreOptions"
          component={ReceiveMoreOptionsSheet}
          options={receiveSheetOptions(loc.receive.details_more_options)(theme)}
        />
        <DetailViewStack.Screen
          name="ReceiveAddressLabel"
          component={ReceiveAddressLabelSheet}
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
