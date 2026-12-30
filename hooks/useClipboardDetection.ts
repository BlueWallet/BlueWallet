import Clipboard from '@react-native-clipboard/clipboard';
import { CommonActions } from '@react-navigation/native';
import { useCallback, useEffect, useRef } from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';

import {
  getLastSeenClipboardHash,
  isClipboardSheetFocused,
  readClipboardForDetection,
  setLastSeenClipboardHash,
} from '../blue_modules/clipboard';
import { ClipboardPaymentKind, evaluateClipboardOnForeground } from '../blue_modules/clipboardPayment';
import { isDesktop } from '../blue_modules/environment';
import { getInitialNotification } from '../blue_modules/notifications';
import triggerHapticFeedback, { HapticFeedbackTypes } from '../blue_modules/hapticFeedback';
import { navigationRef } from '../NavigationService';
import { useStorage } from './context/useStorage';

/** One follow-up while still foreground after iOS returns empty before the paste prompt. */
const CLIPBOARD_RETRY_DELAY_MS = 800;

const CLIPBOARD_DETECTED_ROUTE = 'ClipboardDetected';

// Reading the pasteboard while the app is `inactive` (normal for the iOS Simulator until its
// window is key) comes back as "Operation not authorized" and iOS does not show the paste prompt.
const isForegroundAppState = (state: AppStateStatus) => state === 'active' || state === 'unknown';

function pushClipboardDetectedSheet(params: { payload: string; kind: ClipboardPaymentKind; contentHash: string }): boolean {
  if (!navigationRef.isReady()) return false;
  if (navigationRef.getCurrentRoute()?.name === CLIPBOARD_DETECTED_ROUTE) return true;
  navigationRef.dispatch(CommonActions.navigate(CLIPBOARD_DETECTED_ROUTE, params));
  return true;
}

/** Checks for clipboard payments on launch, resume, and native clipboard changes. */
const useClipboardDetection = (enabled: boolean) => {
  const { wallets } = useStorage();
  const walletsRef = useRef(wallets);
  walletsRef.current = wallets;
  const foregroundHandlers = useRef<{
    leave: (state: AppStateStatus) => void;
    enter: (previous: AppStateStatus, skipRead: boolean) => void;
    cancel: () => void;
  } | null>(null);
  const hasWallets = wallets.length > 0;
  const checkedInitialNotification = useRef(false);

  useEffect(() => {
    if (!enabled || !hasWallets) return;

    let subscribed = true;
    let foreground = isForegroundAppState(AppState.currentState);
    let readPending = true;
    let waitingForInitialNotification = !checkedInitialNotification.current;
    let readInFlight = false;
    let retryOnActivation = false;
    let activation = 0;
    let generation = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const readClipboard = async (): Promise<void> => {
      if (!subscribed || waitingForInitialNotification || !foreground || readInFlight || (!readPending && !retryOnActivation)) return;
      const isRetry = retryOnActivation && !readPending;
      const readActivation = activation;
      const readGeneration = generation;
      readPending = false;
      retryOnActivation = false;
      readInFlight = true;
      try {
        const { content, pasteBlocked } = await readClipboardForDetection();
        if (!subscribed || generation !== readGeneration) return;
        if (pasteBlocked) {
          retryOnActivation = !isRetry;
          if (!isRetry && subscribed && foreground && activation === readActivation) {
            clearRetryTimer();
            retryTimer = setTimeout(() => {
              retryTimer = undefined;
              requestRead();
            }, CLIPBOARD_RETRY_DELAY_MS);
          }
          return;
        }
        const lastSeenHash = await getLastSeenClipboardHash();
        if (!subscribed || generation !== readGeneration) return;
        if (!foreground) {
          readPending = true;
          return;
        }

        const { offer, nextHash } = evaluateClipboardOnForeground(content, lastSeenHash, walletsRef.current);
        if (!offer) {
          if (nextHash !== lastSeenHash) await setLastSeenClipboardHash(nextHash);
          return;
        }
        if (isClipboardSheetFocused()) return;
        if (pushClipboardDetectedSheet({ payload: offer.payload, kind: offer.kind, contentHash: nextHash })) {
          triggerHapticFeedback(HapticFeedbackTypes.ImpactLight);
        }
      } finally {
        readInFlight = false;
        // Activation can arrive before the blocked read resolves.
        if (readPending || (retryOnActivation && activation !== readActivation)) requestRead();
      }
    };
    const requestRead = () => readClipboard().catch(() => {});
    const clearRetryTimer = () => {
      if (!retryTimer) return;
      clearTimeout(retryTimer);
      retryTimer = undefined;
    };

    const cancelRead = () => {
      generation += 1;
      readPending = false;
      retryOnActivation = false;
      clearRetryTimer();
    };
    foregroundHandlers.current = {
      cancel: cancelRead,
      leave(state) {
        foreground = false;
        if (state === 'background') {
          generation += 1;
          readPending = true;
          retryOnActivation = false;
          clearRetryTimer();
        }
      },
      enter(previous, skipRead) {
        foreground = true;
        activation += 1;
        if (skipRead) {
          cancelRead();
          return;
        }
        clearRetryTimer();
        if (isDesktop && previous === 'inactive' && !retryOnActivation) readPending = true;
        requestRead();
      },
    };
    // The package delivers native clipboard events on iOS and Android.
    const clipboardSubscription =
      Platform.OS === 'ios' || Platform.OS === 'android'
        ? Clipboard.addListener(() => {
            generation += 1;
            readPending = true;
            retryOnActivation = false;
            clearRetryTimer();
            requestRead();
          })
        : undefined;

    if (waitingForInitialNotification) {
      getInitialNotification()
        .then(notification => {
          if (notification) cancelRead();
        })
        .catch(() => {})
        .finally(() => {
          if (!subscribed) return;
          checkedInitialNotification.current = true;
          waitingForInitialNotification = false;
          requestRead();
        });
    } else {
      requestRead();
    }

    return () => {
      subscribed = false;
      clearRetryTimer();
      clipboardSubscription?.remove();
      foregroundHandlers.current = null;
    };
  }, [enabled, hasWallets]);

  // The companion forwards AppState changes after giving a tapped notification priority.
  const onLeaveForeground = useCallback((state: AppStateStatus) => foregroundHandlers.current?.leave(state), []);
  const onEnterForeground = useCallback(
    (previous: AppStateStatus, options?: { skipRead?: boolean }) => foregroundHandlers.current?.enter(previous, !!options?.skipRead),
    [],
  );

  const onNotificationOpened = useCallback(() => {
    foregroundHandlers.current?.cancel();
    if (navigationRef.isReady() && navigationRef.getCurrentRoute()?.name === CLIPBOARD_DETECTED_ROUTE) navigationRef.goBack();
  }, []);

  return { onLeaveForeground, onEnterForeground, onNotificationOpened };
};

export default useClipboardDetection;
