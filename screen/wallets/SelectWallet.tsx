import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useNavigation, useNavigationState, useRoute, RouteProp, StackActions, CommonActions } from '@react-navigation/native';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import triggerHapticFeedback, { HapticFeedbackTypes } from '../../blue_modules/hapticFeedback';
import BlueText from '../../components/BlueText';
import SafeArea from '../../components/SafeArea';
import { useTheme } from '../../components/themes';
import loc from '../../loc';
import { Chain } from '../../models/bitcoinUnits';
import { useStorage } from '../../hooks/context/useStorage';
import WalletsCarousel, { CarouselListRefType } from '../../components/WalletsCarousel';
import { TWallet } from '../../class/wallets/types';
import DeeplinkSchemaMatch from '../../class/deeplink-schema-match';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootParamList } from '../../navigation/RootParamList';
import { BlueSpacing20 } from '../../components/BlueSpacing';

type NavigationProps = NativeStackNavigationProp<RootParamList, 'SelectWallet'>;

type RouteProps = RouteProp<RootParamList, 'SelectWallet'>;

const SelectWallet: React.FC = () => {
  const route = useRoute<RouteProps>();
  const {
    chainType,
    availableWalletIDs,
    paymentRequest,
    noWalletExplanationText,
    onChainRequireSend = false,
    selectedWalletID,
  } = route.params ?? {};
  const [isLoading, setIsLoading] = useState(true);
  const navigation = useNavigation<NavigationProps>();
  const { wallets } = useStorage();
  const { colors } = useTheme();
  const isModal = useNavigationState(state => state.routes.length > 1);
  const walletsCarousel = useRef<CarouselListRefType>(null);
  const previousRouteName = useNavigationState(state => state.routes[state.index - 1]?.name);
  const [filteredWallets, setFilteredWallets] = useState<TWallet[]>([]);

  const stylesHook = StyleSheet.create({
    loading: {
      backgroundColor: colors.background,
    },
  });

  const filterWallets = useCallback(() => {
    if (availableWalletIDs) {
      return availableWalletIDs.flatMap(id => {
        const wallet = wallets.find(item => item.getID() === id);
        return wallet ? [wallet] : [];
      });
    }

    if (!onChainRequireSend && chainType === Chain.ONCHAIN) {
      return wallets.filter(item => item.chain === Chain.ONCHAIN);
    }

    if (chainType) {
      return wallets.filter(item => item.chain === chainType && item.allowSend());
    }

    return wallets.filter(item => item.allowSend());
  }, [availableWalletIDs, chainType, onChainRequireSend, wallets]);

  // Initialize filtered wallets and handle loading state
  useEffect(() => {
    console.log('SelectWallet - useEffect');
    const filtered = filterWallets();
    setFilteredWallets(filtered);
    setIsLoading(false);
  }, [filterWallets]);

  // Scroll to the selected wallet if provided
  useEffect(() => {
    if (!isLoading && selectedWalletID && walletsCarousel.current) {
      const walletIndex = filteredWallets.findIndex(wallet => wallet.getID() === selectedWalletID);

      if (walletIndex !== -1) {
        // Add a slight delay to ensure the carousel is fully rendered
        setTimeout(() => {
          if (walletsCarousel.current) {
            walletsCarousel.current.scrollToIndex({
              index: walletIndex,
              animated: true,
              viewPosition: 0.5, // Center the item
            });

            console.log(`Scrolled to wallet index ${walletIndex} with ID ${selectedWalletID}`);
          }
        }, 200);
      } else {
        console.log(`Wallet with ID ${selectedWalletID} not found in filtered wallets`);
      }
    }
  }, [isLoading, selectedWalletID, filteredWallets]);

  useEffect(() => {
    navigation.setOptions({
      statusBarStyle: isLoading || filteredWallets.length === 0 ? 'light' : 'auto',
    });
  }, [isLoading, filteredWallets, navigation]);

  useEffect(() => {
    if (!isModal) {
      navigation.setOptions({ headerBackVisible: false });
    }
  }, [isModal, navigation]);

  const onPress = (item: TWallet) => {
    triggerHapticFeedback(HapticFeedbackTypes.Selection);
    if (paymentRequest) {
      const [name, params] = DeeplinkSchemaMatch.isBothBitcoinAndLightningOnWalletSelect(item, paymentRequest);
      if (navigation.canGoBack()) {
        navigation.goBack();
        navigation.dispatch(CommonActions.navigate(name, params));
      } else {
        navigation.dispatch(StackActions.replace(name, params));
      }
    } else if (previousRouteName) {
      const walletID = item.getID();
      const result = previousRouteName === 'WalletTransactions' ? { refillWalletID: walletID } : { walletID };
      navigation.dispatch(StackActions.popTo(previousRouteName, result, { merge: true }));
    }
  };

  if (isLoading) {
    return (
      <View style={[styles.loading, stylesHook.loading]}>
        <ActivityIndicator />
      </View>
    );
  }

  if (filteredWallets.length <= 0) {
    return (
      <SafeArea>
        <View style={styles.noWallets}>
          <BlueText style={styles.center}>{loc.wallets.select_no_bitcoin}</BlueText>
          <BlueSpacing20 />
          <BlueText style={styles.center}>{noWalletExplanationText || loc.wallets.select_no_bitcoin_exp}</BlueText>
        </View>
      </SafeArea>
    );
  }

  return (
    <WalletsCarousel
      data={filteredWallets}
      scrollEnabled
      onPress={onPress}
      ref={walletsCarousel}
      testID="SelectWalletsList"
      horizontal={false}
      style={styles.walletsCarousel}
      animateChanges={true}
    />
  );
};

export default SelectWallet;

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignContent: 'center',
    paddingTop: 20,
  },

  noWallets: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 20,
  },
  center: {
    textAlign: 'center',
  },
  walletsCarousel: {
    flex: 1,
    paddingHorizontal: 16,
  },
});
