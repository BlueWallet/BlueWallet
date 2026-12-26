import {
  createDrawerNavigator,
  DrawerContentComponentProps,
  DrawerScreenProps,
  getDrawerStatusFromState,
  useDrawerStatus,
} from '@react-navigation/drawer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { WIDE_LAYOUT_MIN_LENGTH } from '../blue_modules/layout';
import DrawerList from '../screen/wallets/DrawerList';
import DetailViewStackScreensStack from './DetailViewScreensStack';
import { DrawerParamList } from './DrawerParamList';
import useCompanionListeners from '../hooks/useCompanionListeners';
import { setNativeSidebarMenu } from '../hooks/useMenuActions';
import { isDesktop, isPhone } from '../blue_modules/environment';

const Drawer = createDrawerNavigator<DrawerParamList>();
const DRAWER_PREFERENCE_KEY = 'DrawerSidebarManuallyClosed';
type DrawerNavigation = DrawerScreenProps<DrawerParamList, 'DetailViewStackScreensStack'>['navigation'];
const DrawerNavigationContext = createContext<{
  registerNavigation: (navigation: DrawerNavigation | null) => void;
  closeDrawer: () => void;
  openDrawer: () => void;
  canToggleDrawer: boolean;
}>({
  registerNavigation: () => {},
  closeDrawer: () => {},
  openDrawer: () => {},
  canToggleDrawer: false,
});
const DrawerContent = (props: DrawerContentComponentProps) => {
  const isDrawerOpen = getDrawerStatusFromState(props.state) === 'open';
  // Keep native gradient views mounted across drawer toggles so they retain their colors.
  return (
    <View
      style={styles.drawerContent}
      accessibilityElementsHidden={!isDrawerOpen}
      importantForAccessibility={isDrawerOpen ? 'auto' : 'no-hide-descendants'}
    >
      <DrawerList {...props} />
    </View>
  );
};

const DrawerScreen = ({ navigation }: DrawerScreenProps<DrawerParamList, 'DetailViewStackScreensStack'>) => {
  const { registerNavigation, closeDrawer, openDrawer, canToggleDrawer } = useContext(DrawerNavigationContext);
  const isDrawerOpen = useDrawerStatus() === 'open';

  useEffect(() => {
    if (!isDesktop || !canToggleDrawer) return;
    setNativeSidebarMenu({ isOpen: isDrawerOpen, toggle: isDrawerOpen ? closeDrawer : openDrawer });
    return () => setNativeSidebarMenu(undefined);
  }, [canToggleDrawer, isDrawerOpen, closeDrawer, openDrawer]);

  useEffect(() => {
    registerNavigation(navigation);
    return () => registerNavigation(null);
  }, [navigation, registerNavigation]);

  return <DetailViewStackScreensStack onCloseDrawer={closeDrawer} onOpenDrawer={openDrawer} canToggleDrawer={canToggleDrawer} />;
};

const DrawerRoot = () => {
  const { width } = useWindowDimensions();
  const isWide = !isPhone && width >= WIDE_LAYOUT_MIN_LENGTH;
  const drawerNavigation = useRef<DrawerNavigation | null>(null);
  const unsubscribeState = useRef<(() => void) | undefined>(undefined);
  const manuallyClosed = useRef(false);
  const preferenceLoaded = useRef(false);
  const preferenceChanged = useRef(false);
  const pendingPreferenceWrite = useRef<Promise<void>>(Promise.resolve());
  const isWideRef = useRef(isWide);
  isWideRef.current = isWide;
  const syncDrawer = useCallback(() => {
    const navigation = drawerNavigation.current;
    if (!navigation) return;
    const isDrawerOpen = getDrawerStatusFromState(navigation.getState()) === 'open';
    if (preferenceLoaded.current && isWideRef.current && !manuallyClosed.current && !isDrawerOpen) navigation.openDrawer();
    else if ((!isWideRef.current || (preferenceLoaded.current && manuallyClosed.current)) && isDrawerOpen) navigation.closeDrawer();
  }, []);
  const registerNavigation = useCallback(
    (navigation: DrawerNavigation | null) => {
      unsubscribeState.current?.();
      unsubscribeState.current = undefined;
      drawerNavigation.current = navigation;
      if (navigation) {
        unsubscribeState.current = navigation.addListener('state', syncDrawer);
        syncDrawer();
      }
    },
    [syncDrawer],
  );
  const closeDrawer = useCallback(() => {
    preferenceLoaded.current = true;
    manuallyClosed.current = true;
    preferenceChanged.current = true;
    pendingPreferenceWrite.current = pendingPreferenceWrite.current
      .catch(() => {})
      .then(() => AsyncStorage.setItem(DRAWER_PREFERENCE_KEY, 'true'))
      .catch(error => console.warn('Failed to save sidebar preference', error));
    drawerNavigation.current?.closeDrawer();
  }, []);
  const openDrawer = useCallback(() => {
    preferenceLoaded.current = true;
    manuallyClosed.current = false;
    preferenceChanged.current = true;
    pendingPreferenceWrite.current = pendingPreferenceWrite.current
      .catch(() => {})
      .then(() => AsyncStorage.setItem(DRAWER_PREFERENCE_KEY, 'false'))
      .catch(error => console.warn('Failed to save sidebar preference', error));
    drawerNavigation.current?.openDrawer();
  }, []);
  const drawerContext = useMemo(
    () => ({
      registerNavigation,
      closeDrawer,
      openDrawer,
      canToggleDrawer: isWide,
    }),
    [registerNavigation, closeDrawer, openDrawer, isWide],
  );

  useEffect(() => {
    syncDrawer();
  }, [isWide, syncDrawer]);
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(DRAWER_PREFERENCE_KEY)
      .then(value => {
        if (!active || preferenceChanged.current) return;
        preferenceLoaded.current = true;
        manuallyClosed.current = value === 'true';
        syncDrawer();
      })
      .catch(error => {
        console.warn('Failed to load sidebar preference', error);
        if (active) {
          preferenceLoaded.current = true;
          syncDrawer();
        }
      });
    return () => {
      active = false;
    };
  }, [syncDrawer]);
  useCompanionListeners();

  return (
    <DrawerNavigationContext.Provider value={drawerContext}>
      <Drawer.Navigator
        screenOptions={({ navigation }) => ({
          drawerStyle: { width: getDrawerStatusFromState(navigation.getState()) === 'open' ? Math.min(320, width) : 0, height: '100%' },
          drawerType: 'permanent',
          overlayStyle: { backgroundColor: 'rgba(0, 0, 0, 0.4)' },
          swipeEnabled: false,
          headerShown: false,
        })}
        drawerContent={DrawerContent}
        initialRouteName="DetailViewStackScreensStack"
        defaultStatus="closed"
      >
        <Drawer.Screen name="DetailViewStackScreensStack" component={DrawerScreen} />
      </Drawer.Navigator>
    </DrawerNavigationContext.Provider>
  );
};

export default DrawerRoot;

const styles = StyleSheet.create({ drawerContent: { flex: 1 } });
