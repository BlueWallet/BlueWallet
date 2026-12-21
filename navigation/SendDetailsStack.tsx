import React, { lazy } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Platform, Pressable, StyleSheet } from 'react-native';
import Icon from '../components/Icon';
import { writeFileAndExport } from '../blue_modules/fs';
import { unlockWithBiometrics, useBiometrics } from '../hooks/useBiometrics';
import BigNumber from 'bignumber.js';
import { createEllipsisHeaderMenuOptions } from '../components/headerMenuOptions';
import navigationStyle, { CloseButtonPosition, nestedScannerPresentation } from '../components/navigationStyle';
import { isHandset, isIOS26OrHigher } from '../blue_modules/environment';
import { useTheme } from '../components/themes';
import { Action } from '../components/types';
import loc from '../loc';
import { withLazySuspense } from './LazyLoadingIndicator';
import { CoinControlSortDirection, CoinControlSortType, SendDetailsStackParamList } from './SendDetailsStackParamList';
import HeaderRightButton from '../components/HeaderRightButton';
import { BitcoinUnit } from '../models/bitcoinUnits';
import SelectFeeScreen from '../screen/SelectFeeScreen';
import Confirm from '../screen/send/Confirm';
import CoinControlOutputSheet from '../screen/send/CoinControlOutputSheet';
import PsbtRawSheet from '../components/PsbtRawSheet';
import { CommonToolTipActions } from '../typings/CommonToolTipActions';
import { navigationGuardRouter } from './navigationGuard';

const Stack = createNativeStackNavigator<SendDetailsStackParamList>();
const styles = StyleSheet.create({ pressed: { opacity: 0.6 } });

const SendDetails = lazy(() => import('../screen/send/SendDetails'));
const PsbtWithHardwareWallet = lazy(() => import('../screen/send/psbtWithHardwareWallet'));
const CreateTransaction = lazy(() => import('../screen/send/create'));
const PsbtMultisig = lazy(() => import('../screen/send/psbtMultisig'));
const PsbtMultisigQRCode = lazy(() => import('../screen/send/PsbtMultisigQRCode'));
const Success = lazy(() => import('../screen/send/success'));
const SelectWallet = lazy(() => import('../screen/wallets/SelectWallet'));
const CoinControl = lazy(() => import('../screen/send/CoinControl'));
const PaymentCodesList = lazy(() => import('../screen/wallets/PaymentCodesList'));
const ScanQRCode = lazy(() => import('../screen/send/ScanQRCode'));

const SendDetailsComponent = withLazySuspense(SendDetails);
const PsbtWithHardwareWalletComponent = withLazySuspense(PsbtWithHardwareWallet);
const CreateTransactionComponent = withLazySuspense(CreateTransaction);
const PsbtMultisigComponent = withLazySuspense(PsbtMultisig);
const PsbtMultisigQRCodeComponent = withLazySuspense(PsbtMultisigQRCode);
const SuccessComponent = withLazySuspense(Success);
const SelectWalletComponent = withLazySuspense(SelectWallet);
const CoinControlComponent = withLazySuspense(CoinControl);
const PaymentCodesListComponent = withLazySuspense(PaymentCodesList);
const ScanQRCodeComponent = withLazySuspense(ScanQRCode);

export const createConfirmOptions = (theme: ReturnType<typeof useTheme>, isBiometricUseCapableAndEnabled: () => Promise<boolean>) =>
  navigationStyle<SendDetailsStackParamList, 'Confirm'>({ title: loc.send.confirm_header }, (options, { navigation, route }) => {
    const { fee, recipients, memo, tx, satoshiPerByte } = route.params;
    const onPress = async () => {
      if (await isBiometricUseCapableAndEnabled()) {
        if (!(await unlockWithBiometrics())) return;
      }
      navigation.navigate('CreateTransaction', {
        fee,
        recipients,
        memo,
        tx,
        satoshiPerByte,
        feeSatoshi: new BigNumber(fee).multipliedBy(100000000).toNumber(),
      });
    };
    return {
      ...options,
      headerRight: () => (
        <HeaderRightButton testID="TransactionDetailsButton" disabled={false} title={loc.send.create_details} onPress={onPress} />
      ),
      ...(isHandset
        ? {
            unstable_headerRightItems: () => [
              { type: 'button', label: loc.send.create_details, identifier: 'TransactionDetailsButton', onPress },
            ],
          }
        : {}),
    };
  })(theme);

export const createTransactionOptions = (theme: ReturnType<typeof useTheme>) =>
  navigationStyle<SendDetailsStackParamList, 'CreateTransaction'>({ title: loc.send.create_details }, (options, { route }) => {
    const exportTransaction = () => writeFileAndExport(`${Date.now()}.txn`, route.params.tx, false);
    return {
      ...options,
      headerRight: () => (
        <Pressable accessibilityRole="button" onPress={exportTransaction} style={({ pressed }) => pressed && styles.pressed}>
          <Icon size={22} name="share-alternative" type="entypo" color={theme.colors.foregroundColor} />
        </Pressable>
      ),
      ...(isHandset
        ? {
            unstable_headerRightItems: () => [
              {
                type: 'button',
                label: loc.transactions.details_share,
                icon: { type: 'sfSymbol', name: 'square.and.arrow.up' },
                onPress: exportTransaction,
              },
            ],
          }
        : {}),
    };
  })(theme);

const SendDetailsStack = () => {
  const theme = useTheme();
  const { isBiometricUseCapableAndEnabled } = useBiometrics();

  const coinControlOptions = navigationStyle<SendDetailsStackParamList, 'CoinControl'>(
    {
      title: loc.cc.header,
      closeButtonIfFirstInStack: CloseButtonPosition.Left,
      headerStyle: {
        backgroundColor: theme.colors.background,
      },
      contentStyle: {
        backgroundColor: theme.colors.background,
      },
    },
    (options, { navigation, route }) => {
      const sortDirection = route.params?.sortDirection ?? CoinControlSortDirection.ASC;
      const sortType = route.params?.sortType ?? CoinControlSortType.HEIGHT;
      const hasUtxos = route.params?.hasUtxos ?? false;

      const onPressMenuItem = (menuItem: string) => {
        if (menuItem === CommonToolTipActions.SortASC.id) {
          navigation.setParams({ sortDirection: CoinControlSortDirection.DESC });
        } else if (menuItem === CommonToolTipActions.SortDESC.id) {
          navigation.setParams({ sortDirection: CoinControlSortDirection.ASC });
        } else if (menuItem === CommonToolTipActions.SortHeight.id) {
          navigation.setParams({ sortType: CoinControlSortType.HEIGHT });
        } else if (menuItem === CommonToolTipActions.SortValue.id) {
          navigation.setParams({ sortType: CoinControlSortType.VALUE });
        } else if (menuItem === CommonToolTipActions.SortLabel.id) {
          navigation.setParams({ sortType: CoinControlSortType.LABEL });
        } else if (menuItem === CommonToolTipActions.SortStatus.id) {
          navigation.setParams({ sortType: CoinControlSortType.FROZEN });
        }
      };

      const actions: Action[] | Action[][] = [
        [
          { ...CommonToolTipActions.SortHeight, menuState: sortType === CoinControlSortType.HEIGHT },
          { ...CommonToolTipActions.SortValue, menuState: sortType === CoinControlSortType.VALUE },
          { ...CommonToolTipActions.SortLabel, menuState: sortType === CoinControlSortType.LABEL },
          { ...CommonToolTipActions.SortStatus, menuState: sortType === CoinControlSortType.FROZEN },
        ],
        [sortDirection === CoinControlSortDirection.ASC ? CommonToolTipActions.SortASC : CommonToolTipActions.SortDESC],
      ];

      const headerMenuOptions = createEllipsisHeaderMenuOptions({
        actions,
        onPressMenuItem,
        preserveGroups: true,
        title: loc.cc.sort_by,
      });

      return {
        ...options,
        headerRight: hasUtxos ? headerMenuOptions.headerRight : undefined,
        ...(isIOS26OrHigher ? { unstable_headerRightItems: hasUtxos ? headerMenuOptions.unstable_headerRightItems : undefined } : {}),
      };
    },
  )(theme);

  return (
    <Stack.Navigator
      initialRouteName="SendDetails"
      screenOptions={{ headerShadowVisible: false, fullScreenGestureEnabled: false }}
      UNSTABLE_router={navigationGuardRouter}
    >
      <Stack.Screen
        name="SendDetails"
        component={SendDetailsComponent}
        options={navigationStyle({
          title: loc.send.header,
          statusBarStyle: 'light',
          closeButtonPosition: CloseButtonPosition.Left,
        })(theme)}
        initialParams={{ isEditable: true, feeUnit: BitcoinUnit.BTC, amountUnit: BitcoinUnit.BTC }} // Correctly typed now
      />
      <Stack.Screen
        name="SelectFee"
        component={SelectFeeScreen}
        options={navigationStyle({
          presentation: 'formSheet',
          headerTitle: '',
          sheetAllowedDetents: Platform.OS === 'ios' ? 'fitToContents' : [0.45],
          sheetGrabberVisible: true,
          closeButtonPosition: CloseButtonPosition.Right,
          keyboardHandlingEnabled: true,
          navigationBarTranslucent: false,
        })(theme)}
      />
      <Stack.Screen
        name="Confirm"
        component={Confirm}
        options={createConfirmOptions(theme, isBiometricUseCapableAndEnabled)}
      />
      <Stack.Screen
        name="PsbtWithHardwareWallet"
        component={PsbtWithHardwareWalletComponent}
        options={navigationStyle({
          title: loc.send.header,
          closeButtonPosition: CloseButtonPosition.Right,
          gestureEnabled: false,
          fullScreenGestureEnabled: false,
        })(theme)}
      />
      <Stack.Screen
        name="CreateTransaction"
        component={CreateTransactionComponent}
        options={createTransactionOptions(theme)}
      />
      <Stack.Screen
        name="PsbtMultisig"
        component={PsbtMultisigComponent}
        options={navigationStyle({
          title: loc.multisig.header,
          headerStyle: { backgroundColor: theme.colors.elevated },
          contentStyle: { backgroundColor: theme.colors.elevated },
        })(theme)}
      />
      <Stack.Screen
        name="PsbtMultisigQRCode"
        component={PsbtMultisigQRCodeComponent}
        options={navigationStyle({
          title: loc.multisig.header,
          headerStyle: { backgroundColor: theme.colors.elevated },
          contentStyle: { backgroundColor: theme.colors.elevated },
        })(theme)}
      />
      <Stack.Screen
        name="Success"
        component={SuccessComponent}
        options={navigationStyle({ headerShown: false, gestureEnabled: false })(theme)}
      />
      <Stack.Screen
        name="SelectWallet"
        component={SelectWalletComponent}
        options={navigationStyle({ title: loc.wallets.select_wallet })(theme)}
      />
      <Stack.Screen
        name="CoinControlOutput"
        component={CoinControlOutputSheet}
        options={navigationStyle({
          presentation: 'formSheet',
          sheetAllowedDetents: Platform.OS === 'ios' ? 'fitToContents' : [0.9],
          headerTitle: '',
          sheetGrabberVisible: true,
          closeButtonPosition: CloseButtonPosition.Right,
        })(theme)}
      />
      <Stack.Screen
        name="PsbtRaw"
        component={PsbtRawSheet}
        options={navigationStyle({
          presentation: 'formSheet',
          sheetAllowedDetents: Platform.OS === 'ios' ? 'fitToContents' : [0.9],
          headerTitle: '',
          sheetGrabberVisible: true,
          closeButtonPosition: CloseButtonPosition.Right,
        })(theme)}
      />
      <Stack.Screen name="CoinControl" component={CoinControlComponent} options={coinControlOptions} />
      <Stack.Screen
        name="PaymentCodeList"
        component={PaymentCodesListComponent}
        options={navigationStyle({ title: loc.bip47.contacts })(theme)}
      />
      <Stack.Screen
        name="ScanQRCode"
        component={ScanQRCodeComponent}
        options={navigationStyle({
          headerShown: false,
          statusBarHidden: true,
          presentation: nestedScannerPresentation,
          headerShadowVisible: false,
        })(theme)}
      />
    </Stack.Navigator>
  );
};

export default SendDetailsStack;
