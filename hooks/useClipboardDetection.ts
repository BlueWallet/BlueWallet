import { CommonActions, useNavigation, useNavigationState } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Clipboard from '@react-native-clipboard/clipboard';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus } from 'react-native';

import { getLastSeenClipboardHash, readClipboardForDetection, setLastSeenClipboardHash } from '../blue_modules/clipboard';
import { ClipboardPaymentKind, evaluateClipboardOnForeground } from '../blue_modules/clipboardPayment';
import triggerHapticFeedback, { HapticFeedbackTypes } from '../blue_modules/hapticFeedback';
import { DetailViewStackParamList } from '../navigation/DetailViewStackParamList';
import { useStorage } from './context/useStorage';

const CLIPBOARD_DETECTED_ROUTE = 'ClipboardDetected';

type ClipboardOffer = { payload: string; kind: ClipboardPaymentKind; contentHash: string };
type ClipboardUpdate = { offer: ClipboardOffer } | { clear: true };

/** Detects payment data at launch, on clipboard changes, and when the app becomes active. */
const useClipboardDetection = (enabled: boolean) => {
  const { wallets } = useStorage();
  const navigation = useNavigation<NativeStackNavigationProp<DetailViewStackParamList>>();
  const currentRouteKey = useNavigationState(state => state.routes[state.index]?.key);
  const sheetRoute = useNavigationState(state => state.routes.find(route => route.name === CLIPBOARD_DETECTED_ROUTE));
  const sheetRouteRef = useRef(sheetRoute);
  sheetRouteRef.current = sheetRoute;
  const [pendingOffer, setPendingOffer] = useState<ClipboardUpdate | null>(null);
  const pendingOfferRef = useRef<ClipboardUpdate | null>(null);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const appStateHandler = useRef<(state: AppStateStatus, skipRead: boolean) => void>(() => {});
  const walletsRef = useRef(wallets);
  walletsRef.current = wallets;

  useEffect(() => {
    if (!enabled || wallets.length === 0) return;

    let subscribed = true;
    appStateRef.current = AppState.currentState;
    let readInFlight = false;
    let readRequested = false;
    let changeVersion = 0;
    let blockedAttempts = 0;
    let activationVersion = 0;
    let resumedFromBackground = false;
    const updatePendingOffer = (offer: ClipboardUpdate | null) => {
      pendingOfferRef.current = offer;
      setPendingOffer(offer);
    };
    const isActive = () => appStateRef.current === 'active' || appStateRef.current === 'unknown';

    const readClipboard = async (): Promise<void> => {
      if (!subscribed || !isActive() || readInFlight || !readRequested) return;
      readRequested = false;
      readInFlight = true;
      const readVersion = changeVersion;
      const readActivation = activationVersion;
      try {
        const result = await readClipboardForDetection();
        if (!subscribed || readVersion !== changeVersion) return;
        if (result.pasteBlocked) {
          // If activation already arrived while this read was pending, retry once.
          blockedAttempts += 1;
          if (blockedAttempts === 1 && activationVersion !== readActivation) readRequested = true;
          return;
        }
        blockedAttempts = 0;
        if (!isActive()) {
          readRequested = true;
          return;
        }
        const lastSeenHash = await getLastSeenClipboardHash();
        if (!subscribed || readVersion !== changeVersion) return;
        if (!isActive()) {
          readRequested = true;
          return;
        }
        const sheetOpen = !!sheetRouteRef.current;
        const { offer, nextHash } = evaluateClipboardOnForeground(result.content, lastSeenHash, walletsRef.current, {
          ignoreLastSeen: sheetOpen,
        });
        if (!offer) {
          updatePendingOffer(sheetOpen ? { clear: true } : null);
          if (nextHash !== lastSeenHash) await setLastSeenClipboardHash(nextHash);
          return;
        }
        updatePendingOffer({ offer: { payload: offer.payload, kind: offer.kind, contentHash: nextHash } });
      } finally {
        readInFlight = false;
        if (subscribed && readRequested && isActive()) readClipboard().catch(() => {});
      }
    };

    const requestRead = () => {
      changeVersion += 1;
      updatePendingOffer(null);
      readRequested = true;
      readClipboard().catch(() => {});
    };

    // Some implementations of the clipboard package do not expose native change events.
    // In that case the foreground check remains available.
    let subscription: { remove: () => void } | undefined;
    try {
      subscription = Clipboard.addListener(() => {
        blockedAttempts = 0;
        requestRead();
      });
    } catch {
      subscription = undefined;
    }
    appStateHandler.current = (nextState, skipRead) => {
      const previousState = appStateRef.current;
      appStateRef.current = nextState;
      if (nextState === 'background') {
        resumedFromBackground = true;
        blockedAttempts = 0;
      }
      if (nextState !== 'active' || previousState === 'active') return;
      activationVersion += 1;
      const fromBackground = resumedFromBackground;
      resumedFromBackground = false;
      if (skipRead) {
        changeVersion += 1;
        readRequested = false;
        blockedAttempts = 0;
        updatePendingOffer(null);
        return;
      }
      // A system paste prompt can itself cause an inactive/active transition.
      // An in-flight read handles that activation if its result is blocked.
      if (readInFlight) {
        // A real background can hide clipboard changes even while a read is pending.
        if (fromBackground) requestRead();
        return;
      }
      if (readRequested || fromBackground || blockedAttempts === 1) {
        requestRead();
      }
    };
    requestRead();
    return () => {
      subscribed = false;
      pendingOfferRef.current = null;
      subscription?.remove();
      appStateHandler.current = () => {};
    };
  }, [enabled, wallets.length]);

  useEffect(() => {
    if (!enabled || wallets.length === 0 || !pendingOffer || pendingOfferRef.current !== pendingOffer) return;
    if (appStateRef.current !== 'active' && appStateRef.current !== 'unknown') return;
    const state = navigation.getState();
    const currentRoute = state.routes[state.index];
    const existingSheet = state.routes.find(route => route.name === CLIPBOARD_DETECTED_ROUTE);
    if ('clear' in pendingOffer && existingSheet && currentRoute?.key !== existingSheet.key) return;
    pendingOfferRef.current = null;
    setPendingOffer(null);
    if ('clear' in pendingOffer) {
      if (existingSheet) {
        navigation.goBack();
        triggerHapticFeedback(HapticFeedbackTypes.NotificationWarning);
      }
      return;
    }
    if (existingSheet) {
      const existing = existingSheet.params as DetailViewStackParamList['ClipboardDetected'];
      if (existing.contentHash !== pendingOffer.offer.contentHash) {
        navigation.dispatch({
          ...CommonActions.setParams({ ...pendingOffer.offer, revision: existing.revision + 1 }),
          source: existingSheet.key,
        });
        if (currentRoute?.key === existingSheet.key) triggerHapticFeedback(HapticFeedbackTypes.NotificationWarning);
      }
      return;
    }
    navigation.navigate(CLIPBOARD_DETECTED_ROUTE, { ...pendingOffer.offer, revision: 0 });
    triggerHapticFeedback(HapticFeedbackTypes.ImpactLight);
  }, [enabled, wallets.length, pendingOffer, currentRouteKey, sheetRoute, navigation]);

  return useCallback((state: AppStateStatus, skipRead = false) => appStateHandler.current(state, skipRead), []);
};

export default useClipboardDetection;
