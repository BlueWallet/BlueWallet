import { DrawerContentScrollView, DrawerContentComponentProps, useDrawerStatus } from '@react-navigation/drawer';
import React, { memo, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { StyleSheet, View, ViewStyle, Animated, ScrollView } from 'react-native';
import { TWallet } from '../../class/wallets/types';
import { Header } from '../../components/Header';
import { useTheme } from '../../components/themes';
import WalletsCarousel, { CarouselListRefType } from '../../components/WalletsCarousel';
import loc from '../../loc';
import { useStorage } from '../../hooks/context/useStorage';
import TotalWalletsBalance from '../../components/TotalWalletsBalance';
import { useSettings } from '../../hooks/context/useSettings';
import { navigationRef } from '../../NavigationService';
import { activeWalletID } from '../../navigation/activeWallet';

enum WalletActionType {
  SetWallets = 'SET_WALLETS',
  SelectWallet = 'SELECT_WALLET',
  WalletAdded = 'WALLET_ADDED',
  WalletRemoved = 'WALLET_REMOVED',
}

interface WalletState {
  wallets: TWallet[];
  walletAdded: boolean;
  walletRemoved: boolean;
}

interface SelectWalletAction {
  type: WalletActionType.SelectWallet;
  walletID: string;
  walletType: string;
}

interface SetWalletsAction {
  type: WalletActionType.SetWallets;
  wallets: TWallet[];
}

interface WalletAddedAction {
  type: WalletActionType.WalletAdded;
}

interface WalletRemovedAction {
  type: WalletActionType.WalletRemoved;
}

type WalletAction = SetWalletsAction | SelectWalletAction | WalletAddedAction | WalletRemovedAction;

const walletReducer = (state: WalletState, action: WalletAction): WalletState => {
  switch (action.type) {
    case WalletActionType.SetWallets: {
      return {
        ...state,
        wallets: action.wallets,
      };
    }
    case WalletActionType.WalletAdded: {
      return { ...state, walletAdded: true, walletRemoved: false };
    }
    case WalletActionType.WalletRemoved: {
      return { ...state, walletAdded: false, walletRemoved: true };
    }
    default:
      return state;
  }
};

const DrawerList: React.FC<DrawerContentComponentProps> = memo((props: DrawerContentComponentProps) => {
  const initialState: WalletState = {
    wallets: [],
    walletAdded: false,
    walletRemoved: false,
  };

  const drawerNavigation = props.navigation;

  const [state, dispatch] = useReducer(walletReducer, initialState);
  const walletsCarousel = useRef<CarouselListRefType>(null);
  const { wallets } = useStorage();
  const { colors } = useTheme();
  const { isTotalBalanceEnabled } = useSettings();
  const isDrawerOpen = useDrawerStatus() === 'open';
  const [rootState, setRootState] = useState(() => (navigationRef.isReady() ? navigationRef.getRootState() : undefined));
  useEffect(() => {
    const update = () => {
      if (navigationRef.isReady()) setRootState(navigationRef.getRootState());
    };
    const unsubscribe = navigationRef.addListener('state', update);
    update();
    return unsubscribe;
  }, []);
  const prevWalletCount = useRef(wallets.length);

  const fadeAnim = useRef(new Animated.Value(1)).current;

  const prevWalletIds = useRef<string[]>([]);

  const scrollViewRef = useRef<ScrollView>(null);
  const lastAddedWalletId = useRef<string | null>(null);

  useEffect(() => {
    if (wallets.length !== prevWalletCount.current) {
      const currentWalletIds = wallets.map(wallet => wallet.getID());

      if (wallets.length > prevWalletCount.current) {
        const addedWalletIds = currentWalletIds.filter(id => !prevWalletIds.current.includes(id));
        if (addedWalletIds.length > 0) {
          dispatch({ type: WalletActionType.WalletAdded });
          lastAddedWalletId.current = addedWalletIds[addedWalletIds.length - 1];

          Animated.sequence([
            Animated.timing(fadeAnim, {
              toValue: 0.7,
              duration: 100,
              useNativeDriver: true,
            }),
            Animated.timing(fadeAnim, {
              toValue: 1,
              duration: 300,
              useNativeDriver: true,
            }),
          ]).start();

          setTimeout(() => {
            if (scrollViewRef.current && lastAddedWalletId.current !== null) {
              const walletIndex = currentWalletIds.indexOf(lastAddedWalletId.current);
              if (walletIndex !== -1) {
                const WALLET_CARD_HEIGHT = 195;
                const scrollPosition = walletIndex * WALLET_CARD_HEIGHT;

                scrollViewRef.current.scrollTo({ y: scrollPosition, animated: true });
              }
            }
          }, 700);
        }
      } else {
        dispatch({ type: WalletActionType.WalletRemoved });

        Animated.sequence([
          Animated.timing(fadeAnim, {
            toValue: 0.5,
            duration: 100,
            useNativeDriver: true,
          }),
          Animated.timing(fadeAnim, {
            toValue: 1,
            duration: 300,
            useNativeDriver: true,
          }),
        ]).start();
      }

      prevWalletCount.current = wallets.length;
      prevWalletIds.current = currentWalletIds;

      setTimeout(() => {
        dispatch({ type: WalletActionType.SetWallets, wallets });
      }, 600);
    } else {
      prevWalletIds.current = wallets.map(wallet => wallet.getID());
    }
  }, [wallets, fadeAnim]);

  const currentSelectedWalletID = useMemo(() => {
    const walletID = activeWalletID(rootState ?? props.state);
    return typeof walletID === 'string' && state.wallets.some(wallet => wallet.getID() === walletID) ? walletID : undefined;
  }, [props.state, rootState, state.wallets]);

  const stylesHook = useMemo(
    () =>
      StyleSheet.create({
        root: { backgroundColor: colors.elevated } as ViewStyle,
      }),
    [colors.elevated],
  );

  useEffect(() => {
    dispatch({ type: WalletActionType.SetWallets, wallets });
  }, [wallets]);

  const handleClick = useCallback(
    (item: TWallet) => {
      const walletID = item.getID();
      const walletType = item.type;
      dispatch({ type: WalletActionType.SelectWallet, walletID, walletType });
      drawerNavigation.navigate('DetailViewStackScreensStack', {
        screen: 'WalletTransactions',
        params: { walletID, walletType },
      });
    },
    [drawerNavigation],
  );

  const handleLongPress = useCallback(() => {
    drawerNavigation.navigate('DetailViewStackScreensStack', {
      screen: 'ManageWallets',
    });
  }, [drawerNavigation]);

  const onNewWalletPress = useCallback(() => {
    drawerNavigation.navigate('AddWalletRoot');
  }, [drawerNavigation]);

  return (
    <DrawerContentScrollView
      ref={scrollViewRef}
      {...props}
      contentContainerStyle={stylesHook.root}
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustContentInsets={true}
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      directionalLockEnabled
    >
      {isDrawerOpen && (
        <Header leftText={loc.wallets.list_title} onNewWalletPress={onNewWalletPress} onManageWalletsPress={handleLongPress} isDrawerList />
      )}
      {isTotalBalanceEnabled && (
        <View style={stylesHook.root}>
          <TotalWalletsBalance />
        </View>
      )}
      <Animated.View style={{ opacity: fadeAnim }}>
        <WalletsCarousel
          data={state.wallets}
          extraData={[state.wallets, currentSelectedWalletID, state.walletAdded, state.walletRemoved, lastAddedWalletId.current]}
          onPress={handleClick}
          handleLongPress={handleLongPress}
          ref={walletsCarousel}
          horizontal={false}
          isFlatList={false}
          isVisible={isDrawerOpen}
          onNewWalletPress={isDrawerOpen ? onNewWalletPress : undefined}
          testID={isDrawerOpen ? 'WalletsList' : undefined}
          selectedWallet={currentSelectedWalletID}
          animateChanges
        />
      </Animated.View>
    </DrawerContentScrollView>
  );
});

export default DrawerList;
