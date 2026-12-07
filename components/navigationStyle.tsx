import type { NativeStackNavigationOptions, NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { ParamListBase, RouteProp } from '@react-navigation/native';
import React from 'react';
import { Image, Keyboard, Platform, StyleSheet, TouchableOpacity } from 'react-native';

import { isDesktop, isHandset, isIOS26OrHigher } from '../blue_modules/environment';
import loc from '../loc';
import { Theme } from './themes';

// Scanner inside a nested stack. Catalyst rehosts a fullScreenModal shown from a sheet into its own window,
// then crashes on menu validation ("rehostedVC should be in a UIWindow"); a plain modal is fine.
export const nestedScannerPresentation: NativeStackNavigationOptions['presentation'] = isDesktop ? 'modal' : 'fullScreenModal';

const styles = StyleSheet.create({
  button: {
    minWidth: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonFormSheet: {
    justifyContent: 'center',
    alignItems: 'center',
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  buttonFormSheetLeft: {
    marginLeft: 16,
  },
});

enum CloseButtonPosition {
  None = 'None',
  Left = 'Left',
  Right = 'Right',
}

/** navigation/route of a screen; defaults to "any screen of any stack" for helpers shared by every navigator */
export type ScreenDeps<P extends ParamListBase = ParamListBase, R extends keyof P = keyof P> = {
  navigation: NativeStackNavigationProp<P, R>;
  route: RouteProp<P, R>;
};

export type OptionsFormatter<P extends ParamListBase = ParamListBase, R extends keyof P = keyof P> = (
  options: NativeStackNavigationOptions,
  deps: ScreenDeps<P, R> & { theme: Theme },
) => NativeStackNavigationOptions;

type RouteParamHeaderOptions = {
  headerLeft?: boolean;
  headerRight?: boolean;
  unstable_headerRightItems?: boolean;
  headerBackVisible?: boolean;
  statusBarStyle?: boolean;
};

/** what Stack.Screen options={} takes; React Navigation types navigation as optional there */
export type NavigationOptionsGetter<P extends ParamListBase = ParamListBase, R extends keyof P = keyof P> = (
  theme: Theme,
) => (deps: { navigation: NativeStackNavigationProp<P, R> | undefined; route: RouteProp<P, R> }) => NativeStackNavigationOptions;

/** params a screen may receive to override its header; see RouteParamHeaderOptions */
type HeaderParams = Pick<
  NativeStackNavigationOptions,
  'headerLeft' | 'headerRight' | 'unstable_headerRightItems' | 'headerBackVisible' | 'statusBarStyle' | 'presentation'
>;

const withRouteParamHeaderOptions =
  <P extends ParamListBase = ParamListBase, R extends keyof P = keyof P>(config: RouteParamHeaderOptions): OptionsFormatter<P, R> =>
  (options, { route }) => {
    const routeParams: HeaderParams = route?.params ?? {};
    return {
      ...options,
      ...(config.headerLeft && routeParams.headerLeft !== undefined ? { headerLeft: routeParams.headerLeft } : {}),
      ...(config.headerRight && routeParams.headerRight !== undefined ? { headerRight: routeParams.headerRight } : {}),
      ...(config.unstable_headerRightItems && routeParams.unstable_headerRightItems !== undefined
        ? { unstable_headerRightItems: routeParams.unstable_headerRightItems }
        : {}),
      ...(config.headerBackVisible && routeParams.headerBackVisible !== undefined
        ? { headerBackVisible: routeParams.headerBackVisible }
        : {}),
      ...(config.statusBarStyle && routeParams.statusBarStyle !== undefined ? { statusBarStyle: routeParams.statusBarStyle } : {}),
    };
  };

const getCloseButtonPosition = (
  closeButtonPosition: CloseButtonPosition | undefined,
  isFirstRouteInStack: boolean,
  isModal: boolean,
): CloseButtonPosition => {
  if (closeButtonPosition !== undefined) {
    return closeButtonPosition;
  }
  if (isFirstRouteInStack && isModal) {
    return CloseButtonPosition.Right;
  }
  return CloseButtonPosition.None;
};

const getHandleCloseAction = <P extends ParamListBase, R extends keyof P>(
  onCloseButtonPressed: ((deps: ScreenDeps<P, R>) => void) | undefined,
  deps: ScreenDeps<P, R>,
) => {
  if (onCloseButtonPressed) {
    return () => onCloseButtonPressed(deps);
  }
  return () => {
    Keyboard.dismiss();
    deps.navigation.goBack();
  };
};

const navigationStyle = <P extends ParamListBase = ParamListBase, R extends keyof P = keyof P>(
  {
    closeButtonPosition,
    closeButtonIfFirstInStack,
    onCloseButtonPressed,
    ...opts
  }: NativeStackNavigationOptions & {
    closeButtonPosition?: CloseButtonPosition;
    /** When set, show this close control only if this screen is the first route in the stack (e.g. Coin Control opened from wallet details). */
    closeButtonIfFirstInStack?: CloseButtonPosition;
    onCloseButtonPressed?: (deps: ScreenDeps<P, R>) => void;
  },
  formatter?: OptionsFormatter<P, R>,
): NavigationOptionsGetter<P, R> => {
  return theme =>
    ({ navigation, route }) => {
      if (!navigation) return opts; // static navigation config only; never the case with our navigators
      const isFirstRouteInStack = navigation.getState().index === 0;
      const params: HeaderParams | undefined = route.params;
      const presentation = params?.presentation ?? opts.presentation;
      const isModal = presentation === 'modal' || presentation === 'transparentModal';
      const isFormSheet = presentation === 'formSheet';

      const closeButton =
        closeButtonIfFirstInStack && isFirstRouteInStack
          ? closeButtonIfFirstInStack
          : getCloseButtonPosition(closeButtonPosition, isFirstRouteInStack, isModal);
      const handleClose = getHandleCloseAction(onCloseButtonPressed, {
        navigation,
        route,
      });

      type HeaderItemsGetter = NonNullable<NativeStackNavigationOptions['unstable_headerRightItems']>;

      let headerRight;
      let headerLeft;
      let unstable_headerRightItems: HeaderItemsGetter | undefined;
      let unstable_headerLeftItems: HeaderItemsGetter | undefined;

      const renderCloseButtonElement = () => (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={loc._.close}
          style={
            isFormSheet
              ? [
                  styles.buttonFormSheet,
                  closeButton === CloseButtonPosition.Left && styles.buttonFormSheetLeft,
                  { backgroundColor: theme.colors.lightButton },
                ]
              : styles.button
          }
          onPress={handleClose}
          testID="NavigationCloseButton"
        >
          <Image source={theme.closeImage} />
        </TouchableOpacity>
      );

      const buildUnstableCloseButtonItems = (): ReturnType<HeaderItemsGetter> => [
        {
          type: 'button',
          label: loc._.close,
          icon: { type: 'sfSymbol', name: 'xmark' },
          identifier: 'NavigationCloseButton',
          onPress: handleClose,
          accessibilityLabel: loc._.close,
        },
      ];

      // headerLeft/headerRight: iOS 17, iOS 18, Android, iPad, and Mac.
      // unstable_header*Items is the liquid-glass button, and only an iOS 26 phone draws it. Setting it on iPad or Mac breaks the header.
      const useIOS26HeaderItems = isIOS26OrHigher && isHandset;

      if (closeButton === CloseButtonPosition.Right) {
        if (useIOS26HeaderItems) {
          unstable_headerRightItems = buildUnstableCloseButtonItems;
        } else {
          headerRight = renderCloseButtonElement;
        }
      } else if (closeButton === CloseButtonPosition.Left) {
        if (useIOS26HeaderItems) {
          unstable_headerLeftItems = buildUnstableCloseButtonItems;
        } else {
          headerLeft = renderCloseButtonElement;
        }
      }
      const baseHeaderStyle = {
        headerShadowVisible: false,
        headerTitleStyle: {
          fontWeight: '600' as const,
          color: theme.colors.foregroundColor,
        },
        headerTintColor: theme.colors.foregroundColor,
        headerBackButtonDisplayMode: 'minimal',
      };
      const isLeftCloseButtonAndroid = closeButton === CloseButtonPosition.Left && Platform.OS === 'android';

      const leftCloseButtonStyle = isLeftCloseButtonAndroid ? { headerBackImageSource: theme.closeImage } : { headerLeft };

      // statusBarStyle: auto is not supported on Android, so we get it based on the theme.barStyle
      const statusBarStyle: NativeStackNavigationOptions['statusBarStyle'] =
        opts.statusBarStyle && opts.statusBarStyle !== 'auto' ? opts.statusBarStyle : theme.barStyle === 'light-content' ? 'light' : 'dark';

      let options: NativeStackNavigationOptions = {
        ...baseHeaderStyle,
        ...leftCloseButtonStyle,
        headerBackButtonDisplayMode: 'minimal',
        headerRight,
        ...(unstable_headerRightItems ? { unstable_headerRightItems } : {}),
        ...(unstable_headerLeftItems ? { unstable_headerLeftItems } : {}),
        ...opts,
        statusBarStyle,
      };

      if (formatter) {
        options = formatter(options, { theme, navigation, route });
      }

      return options;
    };
};

// Shared by the receive form sheets, registered in both ReceiveDetailsStack and DetailViewScreensStack.
const receiveSheetOptions = (headerTitle: string, androidDetent = 0.5) =>
  navigationStyle({
    presentation: 'formSheet',
    sheetAllowedDetents: Platform.OS === 'ios' ? 'fitToContents' : [androidDetent],
    headerTitle,
    sheetGrabberVisible: true,
    closeButtonPosition: CloseButtonPosition.Right,
  });

export default navigationStyle;
export { CloseButtonPosition, withRouteParamHeaderOptions, receiveSheetOptions };
