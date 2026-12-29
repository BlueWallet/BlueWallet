import {
  createDrawerNavigator,
  DrawerContentComponentProps,
  DrawerScreenProps,
  getDrawerStatusFromState,
  useDrawerStatus,
} from '@react-navigation/drawer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { WIDE_LAYOUT_MIN_LENGTH } from '../blue_modules/layout';
import DrawerList from '../screen/wallets/DrawerList';
import DetailViewStackScreensStack from './DetailViewScreensStack';
import { DrawerParamList } from './DrawerParamList';
import useCompanionListeners from '../hooks/useCompanionListeners';
import { setNativeSidebarMenu } from '../hooks/useMenuActions';
import { isDesktop, isPhone } from '../blue_modules/environment';
import { LazyLoadingIndicator } from './LazyLoadingIndicator';
import { permanentDrawerRouter } from './permanentDrawerRouter';

const Drawer = createDrawerNavigator<DrawerParamList>();
const DRAWER_PREFERENCE_KEY = 'DrawerSidebarManuallyClosed';
type DrawerNavigation = DrawerScreenProps<DrawerParamList, 'DetailViewStackScreensStack'>['navigation'];
const DrawerNavigationContext = createContext<{
  registerNavigation: (navigation: DrawerNavigation | null) => void;
  closeDrawer: () => void;
  openDrawer: () => void;
  setDrawerClosedPreference: (closed: boolean) => void;
  canToggleDrawer: boolean;
  canHostDrawer: boolean;
}>({
  registerNavigation: () => {},
  closeDrawer: () => {},
  openDrawer: () => {},
  setDrawerClosedPreference: () => {},
  canToggleDrawer: false,
  canHostDrawer: false,
});
const DrawerContent = (props: DrawerContentComponentProps) => {
  const isDrawerOpen = getDrawerStatusFromState(props.state) === 'open';
  const { canHostDrawer } = useContext(DrawerNavigationContext);
  // Keep native gradient views mounted across drawer toggles so they retain their colors.
  return (
    <View
      style={styles.drawerContent}
      accessibilityElementsHidden={!isDrawerOpen}
      importantForAccessibility={isDrawerOpen ? 'auto' : 'no-hide-descendants'}
    >
      {canHostDrawer && <DrawerList {...props} />}
    </View>
  );
};

const DrawerScreen = ({ navigation }: DrawerScreenProps<DrawerParamList, 'DetailViewStackScreensStack'>) => {
  const { registerNavigation, closeDrawer, openDrawer, setDrawerClosedPreference, canToggleDrawer } = useContext(DrawerNavigationContext);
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

  return <DetailViewStackScreensStack onToggleDrawer={() => setDrawerClosedPreference(isDrawerOpen)} canToggleDrawer={canToggleDrawer} />;
};

const DrawerRoot = () => {
  const { width, height } = useWindowDimensions();
  const isCompactHandset = isPhone && Math.min(width, height) < WIDE_LAYOUT_MIN_LENGTH;
  const isWide = !isCompactHandset && width >= WIDE_LAYOUT_MIN_LENGTH;
  const [drawerReady, setDrawerReady] = useState(isCompactHandset);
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
    else if (preferenceLoaded.current) setDrawerReady(true);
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
  const setDrawerClosedPreference = useCallback((closed: boolean) => {
    preferenceLoaded.current = true;
    manuallyClosed.current = closed;
    preferenceChanged.current = true;
    pendingPreferenceWrite.current = pendingPreferenceWrite.current
      .catch(() => {})
      .then(() => AsyncStorage.setItem(DRAWER_PREFERENCE_KEY, String(closed)))
      .catch(error => console.warn('Failed to save sidebar preference', error));
  }, []);
  const closeDrawer = useCallback(() => {
    setDrawerClosedPreference(true);
    drawerNavigation.current?.closeDrawer();
  }, [setDrawerClosedPreference]);
  const openDrawer = useCallback(() => {
    setDrawerClosedPreference(false);
    drawerNavigation.current?.openDrawer();
  }, [setDrawerClosedPreference]);
  const drawerContext = useMemo(
    () => ({
      registerNavigation,
      closeDrawer,
      openDrawer,
      setDrawerClosedPreference,
      canToggleDrawer: isWide,
      canHostDrawer: !isCompactHandset,
    }),
    [registerNavigation, closeDrawer, openDrawer, setDrawerClosedPreference, isWide, isCompactHandset],
  );

  useEffect(() => {
    syncDrawer();
  }, [isWide, syncDrawer]);
  useEffect(() => {
    if (isCompactHandset) {
      setDrawerReady(true);
      return;
    }
    if (preferenceLoaded.current) {
      syncDrawer();
      return;
    }
    setDrawerReady(false);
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
  }, [isCompactHandset, syncDrawer]);
  useCompanionListeners();

  return (
    <View style={styles.drawerContent}>
      <View
        style={[styles.drawerContent, !drawerReady && styles.hidden]}
        pointerEvents={drawerReady ? 'auto' : 'none'}
        accessibilityElementsHidden={!drawerReady}
        importantForAccessibility={drawerReady ? 'auto' : 'no-hide-descendants'}
      >
        <DrawerNavigationContext.Provider value={drawerContext}>
          <Drawer.Navigator
            UNSTABLE_router={permanentDrawerRouter}
            screenOptions={({ navigation }) => ({
              drawerStyle: {
                width: getDrawerStatusFromState(navigation.getState()) === 'open' ? Math.min(320, width) : 0,
                height: '100%',
                ...(getDrawerStatusFromState(navigation.getState()) === 'closed' ? { borderLeftWidth: 0, borderRightWidth: 0 } : {}),
              },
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
      </View>
      {!drawerReady && (
        <View style={StyleSheet.absoluteFill}>
          <LazyLoadingIndicator />
        </View>
      )}
    </View>
  );
};

export default DrawerRoot;

const styles = StyleSheet.create({ drawerContent: { flex: 1 }, hidden: { opacity: 0 } });
