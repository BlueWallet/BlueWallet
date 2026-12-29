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
import { setNativeDrawerMenu } from '../hooks/useMenuActions';
import { isDesktop, isPhone } from '../blue_modules/environment';
import { LazyLoadingIndicator } from './LazyLoadingIndicator';
import { permanentDrawerRouter } from './permanentDrawerRouter';

const Drawer = createDrawerNavigator<DrawerParamList>();
const DRAWER_PREFERENCE_KEY = 'DrawerSidebarManuallyClosed';
type DrawerNavigation = DrawerScreenProps<DrawerParamList, 'DetailViewStackScreensStack'>['navigation'];
const DrawerNavigationContext = createContext<{
  registerDrawerNavigation: (drawerNavigation: DrawerNavigation | null) => void;
  closeDrawer: () => void;
  openDrawer: () => void;
  setDrawerClosedPreference: (isDrawerClosed: boolean) => void;
  canToggleDrawer: boolean;
  canHostDrawer: boolean;
}>({
  registerDrawerNavigation: () => {},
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

const DrawerScreen = ({ navigation: drawerNavigation }: DrawerScreenProps<DrawerParamList, 'DetailViewStackScreensStack'>) => {
  const { registerDrawerNavigation, closeDrawer, openDrawer, setDrawerClosedPreference, canToggleDrawer } =
    useContext(DrawerNavigationContext);
  const isDrawerOpen = useDrawerStatus() === 'open';

  useEffect(() => {
    if (!isDesktop || !canToggleDrawer) return;
    setNativeDrawerMenu({ isDrawerOpen, toggleDrawer: isDrawerOpen ? closeDrawer : openDrawer });
    return () => setNativeDrawerMenu(undefined);
  }, [canToggleDrawer, isDrawerOpen, closeDrawer, openDrawer]);

  useEffect(() => {
    registerDrawerNavigation(drawerNavigation);
    return () => registerDrawerNavigation(null);
  }, [drawerNavigation, registerDrawerNavigation]);

  return <DetailViewStackScreensStack onToggleDrawer={() => setDrawerClosedPreference(isDrawerOpen)} canToggleDrawer={canToggleDrawer} />;
};

const DrawerRoot = () => {
  const { width, height } = useWindowDimensions();
  const isCompactHandset = isPhone && Math.min(width, height) < WIDE_LAYOUT_MIN_LENGTH;
  const canToggleDrawer = !isCompactHandset && width >= WIDE_LAYOUT_MIN_LENGTH;
  const [isDrawerReady, setIsDrawerReady] = useState(isCompactHandset);
  const drawerNavigation = useRef<DrawerNavigation | null>(null);
  const unsubscribeDrawerState = useRef<(() => void) | undefined>(undefined);
  const isDrawerManuallyClosed = useRef(false);
  const isDrawerPreferenceLoaded = useRef(false);
  const didChangeDrawerPreference = useRef(false);
  const pendingDrawerPreferenceWrite = useRef<Promise<void>>(Promise.resolve());
  const canToggleDrawerRef = useRef(canToggleDrawer);
  canToggleDrawerRef.current = canToggleDrawer;
  const syncDrawer = useCallback(() => {
    const currentDrawerNavigation = drawerNavigation.current;
    if (!currentDrawerNavigation) return;
    const isDrawerOpen = getDrawerStatusFromState(currentDrawerNavigation.getState()) === 'open';
    if (isDrawerPreferenceLoaded.current && canToggleDrawerRef.current && !isDrawerManuallyClosed.current && !isDrawerOpen)
      currentDrawerNavigation.openDrawer();
    else if ((!canToggleDrawerRef.current || (isDrawerPreferenceLoaded.current && isDrawerManuallyClosed.current)) && isDrawerOpen)
      currentDrawerNavigation.closeDrawer();
    else if (isDrawerPreferenceLoaded.current) setIsDrawerReady(true);
  }, []);
  const registerDrawerNavigation = useCallback(
    (nextDrawerNavigation: DrawerNavigation | null) => {
      unsubscribeDrawerState.current?.();
      unsubscribeDrawerState.current = undefined;
      drawerNavigation.current = nextDrawerNavigation;
      if (nextDrawerNavigation) {
        unsubscribeDrawerState.current = nextDrawerNavigation.addListener('state', syncDrawer);
        syncDrawer();
      }
    },
    [syncDrawer],
  );
  const setDrawerClosedPreference = useCallback((isDrawerClosed: boolean) => {
    isDrawerPreferenceLoaded.current = true;
    isDrawerManuallyClosed.current = isDrawerClosed;
    didChangeDrawerPreference.current = true;
    pendingDrawerPreferenceWrite.current = pendingDrawerPreferenceWrite.current
      .catch(() => {})
      .then(() => AsyncStorage.setItem(DRAWER_PREFERENCE_KEY, String(isDrawerClosed)))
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
      registerDrawerNavigation,
      closeDrawer,
      openDrawer,
      setDrawerClosedPreference,
      canToggleDrawer,
      canHostDrawer: !isCompactHandset,
    }),
    [registerDrawerNavigation, closeDrawer, openDrawer, setDrawerClosedPreference, canToggleDrawer, isCompactHandset],
  );

  useEffect(() => {
    syncDrawer();
  }, [canToggleDrawer, syncDrawer]);
  useEffect(() => {
    if (isCompactHandset) {
      setIsDrawerReady(true);
      return;
    }
    if (isDrawerPreferenceLoaded.current) {
      syncDrawer();
      return;
    }
    setIsDrawerReady(false);
    let active = true;
    AsyncStorage.getItem(DRAWER_PREFERENCE_KEY)
      .then(value => {
        if (!active || didChangeDrawerPreference.current) return;
        isDrawerPreferenceLoaded.current = true;
        isDrawerManuallyClosed.current = value === 'true';
        syncDrawer();
      })
      .catch(error => {
        console.warn('Failed to load sidebar preference', error);
        if (active) {
          isDrawerPreferenceLoaded.current = true;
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
        style={[styles.drawerContent, !isDrawerReady && styles.hidden]}
        pointerEvents={isDrawerReady ? 'auto' : 'none'}
        accessibilityElementsHidden={!isDrawerReady}
        importantForAccessibility={isDrawerReady ? 'auto' : 'no-hide-descendants'}
      >
        <DrawerNavigationContext.Provider value={drawerContext}>
          <Drawer.Navigator
            UNSTABLE_router={permanentDrawerRouter}
            screenOptions={({ navigation: screenDrawerNavigation }) => {
              const isDrawerOpen = getDrawerStatusFromState(screenDrawerNavigation.getState()) === 'open';
              return {
                drawerStyle: {
                  width: isDrawerOpen ? Math.min(320, width) : 0,
                  height: '100%',
                  ...(!isDrawerOpen ? { borderLeftWidth: 0, borderRightWidth: 0 } : {}),
                },
                drawerType: 'permanent',
                overlayStyle: { backgroundColor: 'rgba(0, 0, 0, 0.4)' },
                swipeEnabled: false,
                headerShown: false,
              };
            }}
            drawerContent={DrawerContent}
            initialRouteName="DetailViewStackScreensStack"
            defaultStatus="closed"
          >
            <Drawer.Screen name="DetailViewStackScreensStack" component={DrawerScreen} />
          </Drawer.Navigator>
        </DrawerNavigationContext.Provider>
      </View>
      {!isDrawerReady && (
        <View style={StyleSheet.absoluteFill}>
          <LazyLoadingIndicator />
        </View>
      )}
    </View>
  );
};

export default DrawerRoot;

const styles = StyleSheet.create({ drawerContent: { flex: 1 }, hidden: { opacity: 0 } });
