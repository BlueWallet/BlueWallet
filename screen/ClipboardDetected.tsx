import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Image, LayoutChangeEvent, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RouteProp, useIsFocused, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';

import triggerHapticFeedback, { HapticFeedbackTypes } from '../blue_modules/hapticFeedback';
import { CLIPBOARD_SHEET_VISIBLE_MIN_HEIGHT, setLastSeenClipboardHash } from '../blue_modules/clipboard';
import { ClipboardPaymentKind } from '../blue_modules/clipboardPayment';
import Button from '../components/Button';
import ClipboardDetectedItem from '../components/ClipboardDetectedItem';
import { useTheme } from '../components/themes';
import DeeplinkSchemaMatch from '../class/deeplink-schema-match';
import { useStorage } from '../hooks/context/useStorage';
import loc from '../loc';
import { getCurrentWalletID } from '../NavigationService';
import { DetailViewStackParamList } from '../navigation/DetailViewStackParamList';

type NavigationProps = NativeStackNavigationProp<DetailViewStackParamList, 'ClipboardDetected'>;
type RouteProps = RouteProp<DetailViewStackParamList, 'ClipboardDetected'>;
type Payment = RouteProps['params'];

const samePayment = (first: Payment, second: Payment) =>
  first.payload === second.payload &&
  first.kind === second.kind &&
  first.contentHash === second.contentHash &&
  first.revision === second.revision;

export const ClipboardDetectedHeaderTitle = () => {
  const { colors } = useTheme();
  const titleStyle = useMemo(() => ({ color: colors.labelText }), [colors.labelText]);
  return (
    <Text style={[styles.headerTitle, titleStyle]} accessibilityRole="header">
      {loc.wallets.detect_on_clipboard}
    </Text>
  );
};

const copyForKind = (kind: ClipboardPaymentKind) => {
  switch (kind) {
    case ClipboardPaymentKind.Lnurl:
      return {
        kindMessage: loc.wallets.clipboard_lnurl,
        actionTitle: loc.wallets.use_lnurl,
      };
    case ClipboardPaymentKind.Lightning:
      return {
        kindMessage: loc.wallets.clipboard_lightning,
        actionTitle: loc.wallets.use_invoice,
      };
    default:
      return {
        kindMessage: loc.wallets.clipboard_bitcoin,
        actionTitle: loc.wallets.use_address,
      };
  }
};

const ClipboardDetected = () => {
  const navigation = useNavigation<NavigationProps>();
  const isFocused = useIsFocused();
  const route = useRoute<RouteProps>();
  const payment = route.params;
  const { payload, kind, contentHash } = payment;
  const isVisible = useRef(false);
  const [reviewedPayment, setReviewedPayment] = useState<Payment>(payment);
  const needsReview = !samePayment(payment, reviewedPayment);
  const announcedPayment = useRef<Payment | null>(null);
  const theme = useTheme();
  const { colors } = theme;
  const { wallets, addWallet, saveToDisk, setSharedCosigner } = useStorage();

  const stylesHook = useMemo(
    () => ({
      safeArea: {
        backgroundColor: colors.elevated,
      },
      closeButton: {
        backgroundColor: colors.lightButton,
      },
      kindMessage: {
        color: colors.alternativeTextColor,
      },
    }),
    [colors.alternativeTextColor, colors.elevated, colors.lightButton],
  );

  const { kindMessage, actionTitle } = copyForKind(kind);
  const accessibilityHint = `${actionTitle}. ${kindMessage}`;

  const persistIfVisible = useCallback(
    (event: LayoutChangeEvent) => {
      isVisible.current = event.nativeEvent.layout.height >= CLIPBOARD_SHEET_VISIBLE_MIN_HEIGHT;
      if (!isFocused || !isVisible.current) return;
      if (contentHash) setLastSeenClipboardHash(contentHash).catch(() => {});
    },
    [contentHash, isFocused],
  );

  useEffect(() => {
    if (isFocused && isVisible.current && contentHash) setLastSeenClipboardHash(contentHash).catch(() => {});
  }, [contentHash, isFocused]);

  useEffect(() => {
    if (!needsReview) {
      announcedPayment.current = null;
      return;
    }
    if (!isFocused || (announcedPayment.current && samePayment(announcedPayment.current, payment))) return;
    announcedPayment.current = payment;
    AccessibilityInfo.announceForAccessibility(loc.wallets.clipboard_changed);
  }, [isFocused, needsReview, payment]);

  const paymentIsCurrent = useCallback(() => {
    const state = navigation.getState();
    const currentRoute = state?.routes[state.index];
    const current = currentRoute?.params as Payment | undefined;
    return isFocused && currentRoute?.key === route.key && !!current && samePayment(payment, current);
  }, [isFocused, navigation, payment, route.key]);

  const reviewUpdatedPayment = useCallback(() => {
    if (paymentIsCurrent()) {
      setReviewedPayment(payment);
      AccessibilityInfo.announceForAccessibility(loc.wallets.clipboard_review_complete);
    }
  }, [payment, paymentIsCurrent]);

  const handleUseClipboard = useCallback(() => {
    if (needsReview || !paymentIsCurrent()) return;
    triggerHapticFeedback(HapticFeedbackTypes.ImpactLight);
    if (contentHash) setLastSeenClipboardHash(contentHash).catch(() => {});
    let replaced = false;
    DeeplinkSchemaMatch.navigationRouteFor(
      { url: payload },
      destination => {
        if (!paymentIsCurrent()) return;
        const [name, params] = destination;
        switch (name) {
          case 'SendDetailsRoot':
          case 'ScanLNDInvoiceRoot':
          case 'LNDCreateInvoiceRoot':
            navigation.replace(...destination);
            replaced = true;
            break;
          case 'SelectWallet':
          case 'LnurlAuth':
            navigation.popTo('DrawerRoot', { screen: 'DetailViewStackScreensStack', params: { screen: name, params } });
            replaced = true;
            break;
        }
      },
      {
        wallets,
        addWallet,
        saveToDisk,
        setSharedCosigner,
        preferredWalletID: getCurrentWalletID(),
      },
    );
    if (!replaced) navigation.goBack();
  }, [addWallet, contentHash, navigation, needsReview, payload, paymentIsCurrent, saveToDisk, setSharedCosigner, wallets]);

  return (
    <SafeAreaView
      style={[styles.safeArea, stylesHook.safeArea]}
      edges={['bottom', 'left', 'right']}
      testID="ClipboardDetectedScreen"
      accessibilityLabel={loc._.clipboard}
      onLayout={persistIfVisible}
    >
      {Platform.OS === 'android' && (
        <View style={styles.androidHeader}>
          <ClipboardDetectedHeaderTitle />
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={loc._.close}
            style={[styles.androidCloseButton, stylesHook.closeButton]}
            onPress={() => navigation.goBack()}
            testID="NavigationCloseButton"
          >
            <Image source={theme.closeImage} />
          </TouchableOpacity>
        </View>
      )}
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.content}>
          <Text style={[styles.kindMessage, stylesHook.kindMessage]} accessibilityHint={accessibilityHint}>
            {kindMessage}
          </Text>
          {needsReview && <Text style={[styles.kindMessage, stylesHook.kindMessage]}>{loc.wallets.clipboard_changed}</Text>}
          <ClipboardDetectedItem
            testID="ClipboardDetectedItem"
            value={payload}
            onPress={handleUseClipboard}
            disabled={needsReview}
            accessibilityHint={accessibilityHint}
          />
        </View>
        <View style={styles.footer}>
          {needsReview ? (
            <Button
              testID="ClipboardDetectedReview"
              title={loc.wallets.clipboard_reviewed}
              accessibilityHint={loc.wallets.clipboard_review_hint}
              style={styles.footerButton}
              onPress={reviewUpdatedPayment}
            />
          ) : (
            <Button
              testID="ClipboardDetectedUse"
              title={actionTitle}
              accessibilityHint={accessibilityHint}
              style={styles.footerButton}
              onPress={handleUseClipboard}
            />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

export default ClipboardDetected;

const styles = StyleSheet.create({
  headerTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  androidHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 8,
  },
  androidCloseButton: {
    justifyContent: 'center',
    alignItems: 'center',
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  safeArea: {
    flex: 1,
    minHeight: 280,
  },
  scrollContent: {
    flexGrow: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  kindMessage: {
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 12,
  },
  footerButton: {
    height: 'auto',
    minHeight: 48,
    maxHeight: undefined,
    paddingVertical: 12,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 24,
  },
});
