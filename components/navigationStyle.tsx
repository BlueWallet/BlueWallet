import type { NativeStackNavigationOptions, NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { ParamListBase, RouteProp } from '@react-navigation/native';
import React from 'react';
import { Image, Keyboard, Platform, StyleSheet, TouchableOpacity } from 'react-native';

import { isDesktop, isPhone, isIOS26OrHigher } from '../blue_modules/environment';
import loc from '../loc';
import type { DetailViewStackParamList } from '../navigation/DetailViewStackParamList';
import { Theme } from './themes';

// The root scanner can be presented over a sheet. Catalyst rehosts a fullScreenModal into its own window,
// then crashes on menu validation ("rehostedVC should be in a UIWindow"); a plain modal is fine.
export const scannerPresentation: NativeStackNavigationOptions['presentation'] = isDesktop ? 'modal' : 'fullScreenModal';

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

/** what Stack.Screen options={} takes; React Navigation types navigation as optional there */
export type NavigationOptionsGetter<P extends ParamListBase = ParamListBase, R extends keyof P = keyof P> = (
  theme: Theme,
) => (deps: { navigation: NativeStackNavigationProp<P, R> | undefined; route: RouteProp<P, R> }) => NativeStackNavigationOptions;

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
      const params: Pick<NativeStackNavigationOptions, 'presentation'> | undefined = route.params;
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

      // Native header items are only supported reliably on iPhone.
      const useIOS26HeaderItems = isIOS26OrHigher && isPhone;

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

      const leftCloseButtonStyle = isLeftCloseButtonAndroid
        ? { headerBackImageSource: theme.closeImage }
        : headerLeft
          ? { headerLeft }
          : {};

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
        ...((isModal || isFormSheet) && !opts.headerLeft && !headerLeft ? { headerLeft: undefined } : {}),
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

export const viewEditMultisigCosignersOptions = (theme: Theme) =>
  navigationStyle<DetailViewStackParamList, 'ViewEditMultisigCosigners'>({
    title: loc.multisig.view_edit_cosigners,
    presentation: 'modal',
    headerShown: true,
    gestureEnabled: false,
    // Android already shows the system back button for this modal.
    closeButtonPosition: Platform.OS === 'android' ? CloseButtonPosition.None : CloseButtonPosition.Right,
    headerStyle: { backgroundColor: theme.colors.elevated },
    contentStyle: { backgroundColor: theme.colors.elevated },
  })(theme);

export default navigationStyle;
export { CloseButtonPosition, receiveSheetOptions };
