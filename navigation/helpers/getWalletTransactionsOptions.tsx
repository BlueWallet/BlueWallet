import React, { useEffect } from 'react';
import { Platform, TouchableOpacity, StyleSheet, StyleProp, ViewStyle, Text, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import type { NativeStackHeaderItem, NativeStackNavigationOptions } from '@react-navigation/native-stack';
import Icon from '../../components/Icon';
import { DetailViewStackParamList } from '../DetailViewStackParamList';
import { navigationRef } from '../../NavigationService';
import { RouteProp } from '@react-navigation/native';
import WalletGradient from '../../class/wallet-gradient';
import { useTheme } from '../../components/themes';
import loc from '../../loc';

export type WalletTransactionsRouteProps = RouteProp<DetailViewStackParamList, 'WalletTransactions'>;

const HERO_HEADER_ICON_COLOR = '#FFFFFF';
const SCROLLED_HEADER_FADE_IN_MS = 180;
const SCROLLED_HEADER_FADE_OUT_MS = 150;
/** iOS glass header (native right items, fading title, no blur). */
const usesIosAnimatedHeader = Platform.OS === 'ios';

type WalletTransactionsScrolledHeaderOptions = NativeStackNavigationOptions & {
  headerTitleContainerStyle?: StyleProp<ViewStyle>;
};

type WalletTransactionsScrolledHeaderTitleProps = {
  walletLabel: string;
  balance: string;
  isScrolled: boolean;
  canToggleDrawer: boolean;
};

const getScrolledHeaderTitleLayout = (screenWidth: number, canToggleDrawer: boolean) => {
  const titleInsetLeft = (Platform.OS === 'ios' ? 40 : 72) + (canToggleDrawer ? 56 : 0);
  const titleInsetRight = Platform.OS === 'ios' ? 96 : 84;
  return {
    maxWidth: Math.max(0, screenWidth - titleInsetLeft - titleInsetRight),
    titleInsetLeft,
    titleInsetRight,
  };
};

const buildIosHeaderTitleLayoutOptions = (
  screenWidth: number,
): Pick<WalletTransactionsScrolledHeaderOptions, 'headerTitleAlign' | 'headerTitleContainerStyle'> => ({
  headerTitleAlign: 'left',
  headerTitleContainerStyle: {
    width: screenWidth,
    maxWidth: screenWidth,
    alignSelf: 'flex-start',
    alignItems: 'flex-start',
    left: 0,
    flexShrink: 1,
    minWidth: 0,
  },
});

const WalletTransactionsScrolledHeaderTitle: React.FC<WalletTransactionsScrolledHeaderTitleProps> = ({
  walletLabel,
  balance,
  isScrolled,
  canToggleDrawer,
}) => {
  const { width: screenWidth } = useWindowDimensions();
  const { colors } = useTheme();
  const { maxWidth, titleInsetLeft, titleInsetRight } = getScrolledHeaderTitleLayout(screenWidth, canToggleDrawer);
  const opacity = useSharedValue(0);
  const animatedStyle = useAnimatedStyle(() => ({
    opacity: usesIosAnimatedHeader ? opacity.value : 1,
  }));

  useEffect(() => {
    if (!usesIosAnimatedHeader) return;
    opacity.value = withTiming(isScrolled ? 1 : 0, {
      duration: isScrolled ? SCROLLED_HEADER_FADE_IN_MS : SCROLLED_HEADER_FADE_OUT_MS,
    });
  }, [isScrolled, opacity]);

  const titleColor = Platform.OS === 'ios' ? colors.foregroundColor : '#FFFFFF';
  const titleContent = (
    <>
      <Text style={[styles.walletLabel, { color: titleColor }]} numberOfLines={1} ellipsizeMode="tail">
        {walletLabel}
      </Text>
      {balance.length > 0 ? (
        <Text style={[styles.balance, { color: titleColor }]} numberOfLines={1} ellipsizeMode="tail">
          {balance}
        </Text>
      ) : null}
    </>
  );

  const headerContent =
    Platform.OS === 'ios' ? (
      <View style={[styles.iosHeaderRoot, { width: screenWidth }]} pointerEvents="box-none">
        <View
          testID="WalletTransactionsTitleArea"
          style={[styles.container, styles.iosTitleArea, { left: titleInsetLeft, right: titleInsetRight }]}
          pointerEvents="box-none"
        >
          {titleContent}
        </View>
      </View>
    ) : (
      <View style={[styles.container, { maxWidth }]}>{titleContent}</View>
    );

  if (usesIosAnimatedHeader) {
    return (
      <Animated.View style={[styles.animatedTitleWrapper, { width: screenWidth }, animatedStyle]} pointerEvents="box-none">
        {headerContent}
      </Animated.View>
    );
  }

  return headerContent;
};

const createWalletTransactionsScrolledHeaderTitle = (props: WalletTransactionsScrolledHeaderTitleProps) => () =>
  React.createElement(WalletTransactionsScrolledHeaderTitle, props);

const navigateToWalletDetails = (walletID: string) => {
  navigationRef.navigate('WalletDetails', {
    walletID,
  });
};

/** Material "more" button for WalletTransactions header on Android. */
export const createWalletDetailsHeaderRight = ({
  walletID,
  iconColor = HERO_HEADER_ICON_COLOR,
}: {
  walletID: string;
  iconColor?: string;
}): (() => React.ReactElement) => {
  return () => (
    <TouchableOpacity
      accessibilityRole="button"
      testID="WalletDetails"
      style={styles.walletDetails}
      hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
      onPress={() => navigateToWalletDetails(walletID)}
    >
      <Icon name="more-horiz" type="material" size={22} color={iconColor} />
    </TouchableOpacity>
  );
};

/** Native toolbar ellipsis for WalletTransactions on iOS. */
export const createWalletDetailsHeaderRightItems = ({ walletID }: { walletID: string }): (() => NativeStackHeaderItem[]) => {
  return () => [
    {
      type: 'button',
      label: loc.wallets.details_title,
      icon: { type: 'sfSymbol', name: 'ellipsis' },
      identifier: 'WalletDetails',
      accessibilityLabel: 'WalletDetails',
      sharesBackground: false,
      onPress: () => navigateToWalletDetails(walletID),
    },
  ];
};

const getWalletTransactionsBaseOptions = (): NativeStackNavigationOptions => ({
  title: '',
  headerBackTitleStyle: { fontSize: 0 },
  headerTransparent: true,
  headerStyle: {
    backgroundColor: 'transparent',
  },
  headerBackButtonDisplayMode: 'minimal',
  headerShadowVisible: false,
  headerTintColor: HERO_HEADER_ICON_COLOR,
  headerBlurEffect: undefined,
  statusBarStyle: 'light',
  headerBackTitle: undefined,
});

const getWalletTransactionsOptions = ({
  route,
  screenWidth,
  canToggleDrawer,
  headerTintColor,
  dark,
}: {
  route: WalletTransactionsRouteProps;
  screenWidth: number;
  canToggleDrawer: boolean;
  headerTintColor: string;
  dark: boolean;
}): NativeStackNavigationOptions => {
  const { walletID } = route.params;
  const isScrolled = route.params.headerIsScrolled ?? false;
  const base = getWalletTransactionsBaseOptions();
  const { titleInsetRight } = getScrolledHeaderTitleLayout(screenWidth, canToggleDrawer);
  const showScrolledTitle = isScrolled || usesIosAnimatedHeader;
  const options: WalletTransactionsScrolledHeaderOptions = {
    ...base,
    headerTitle: showScrolledTitle
      ? createWalletTransactionsScrolledHeaderTitle({
          walletLabel: route.params.headerWalletLabel ?? '',
          balance: route.params.headerWalletBalance ?? '',
          isScrolled,
          canToggleDrawer,
        })
      : '',
    ...(Platform.OS === 'ios' && showScrolledTitle
      ? buildIosHeaderTitleLayoutOptions(screenWidth)
      : isScrolled
        ? {
            headerTitleAlign: 'left' as const,
            headerTitleContainerStyle: {
              paddingRight: titleInsetRight,
              flexShrink: 1,
              minWidth: 0,
              alignItems: 'flex-start' as const,
            },
          }
        : {}),
    ...(isScrolled && Platform.OS !== 'ios'
      ? {
          headerStyle: {
            backgroundColor: WalletGradient.headerColorFor(route.params.walletType ?? ''),
          },
          headerTintColor: '#ffffff',
        }
      : {}),
    ...(isScrolled && Platform.OS === 'ios'
      ? {
          headerTintColor,
          statusBarStyle: 'light' as const,
          ...(usesIosAnimatedHeader
            ? {}
            : {
                headerBlurEffect: dark ? ('dark' as const) : ('light' as const),
              }),
        }
      : {}),
  };

  if (usesIosAnimatedHeader) {
    return {
      ...options,
      headerRight: undefined,
      unstable_headerRightItems: createWalletDetailsHeaderRightItems({
        walletID,
      }),
    };
  }

  return {
    ...options,
    headerRight: createWalletDetailsHeaderRight({
      walletID,
      iconColor: isScrolled && Platform.OS === 'ios' ? headerTintColor : HERO_HEADER_ICON_COLOR,
    }),
  };
};

const styles = StyleSheet.create({
  animatedTitleWrapper: {
    alignSelf: 'flex-start',
  },
  iosHeaderRoot: {
    height: 44,
    justifyContent: 'center',
  },
  iosTitleArea: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    minWidth: 0,
  },
  container: {
    minWidth: 0,
    alignItems: 'flex-start',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  walletLabel: {
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: 0.15,
    alignSelf: 'stretch',
    flexShrink: 1,
  },
  balance: {
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
    marginTop: 1,
    alignSelf: 'stretch',
    flexShrink: 1,
  },
  walletDetails: {
    justifyContent: 'center',
    alignItems: 'flex-end',
    minWidth: 44,
    minHeight: 44,
  },
});

export default getWalletTransactionsOptions;
