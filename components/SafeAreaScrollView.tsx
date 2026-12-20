import React, { useMemo, forwardRef } from 'react';
import { StyleSheet, ScrollView, ScrollViewProps, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from './themes';

interface SafeAreaScrollViewProps extends ScrollViewProps {
  floatingButtonHeight?: number;
  headerHeight?: number; // Additional header height to account for (e.g., when headerTransparent is true)
}

const SafeAreaScrollView = forwardRef<ScrollView, SafeAreaScrollViewProps>((props, ref) => {
  const {
    style,
    contentContainerStyle,
    floatingButtonHeight = 0,
    headerHeight = 0,
    contentInsetAdjustmentBehavior = 'automatic',
    ...otherProps
  } = props;
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  const componentStyle = useMemo(() => {
    return StyleSheet.compose({ flex: 1, backgroundColor: colors.background }, style);
  }, [colors.background, style]);

  const contentStyle = useMemo(() => {
    const contentPadding = StyleSheet.flatten(contentContainerStyle);
    // iOS can adjust scroll content for the safe area and navigation bars itself.
    const useNativeInsets = Platform.OS === 'ios' && contentInsetAdjustmentBehavior !== 'never';
    const basePadding: {
      paddingBottom: number;
      paddingTop: number;
      paddingLeft?: number;
      paddingRight?: number;
    } = {
      paddingBottom: (useNativeInsets && floatingButtonHeight === 0 ? 0 : insets.bottom) + floatingButtonHeight,
      paddingTop: headerHeight,
    };

    // Explicit content padding must still keep the content clear of the safe area.
    const paddingValue = (value: unknown) => (typeof value === 'number' ? value : 0);
    const horizontal = paddingValue(contentPadding?.paddingHorizontal ?? contentPadding?.padding);
    const vertical = paddingValue(contentPadding?.paddingVertical ?? contentPadding?.padding);
    const safePadding = {
      paddingTop: Math.max(headerHeight, paddingValue(contentPadding?.paddingTop ?? vertical)),
      paddingLeft: Math.max(useNativeInsets ? 0 : insets.left, paddingValue(contentPadding?.paddingLeft ?? horizontal)),
      paddingRight: Math.max(useNativeInsets ? 0 : insets.right, paddingValue(contentPadding?.paddingRight ?? horizontal)),
      paddingBottom: Math.max(basePadding.paddingBottom, paddingValue(contentPadding?.paddingBottom ?? vertical)),
    };

    return [basePadding, contentContainerStyle, safePadding];
  }, [insets, contentContainerStyle, floatingButtonHeight, headerHeight, contentInsetAdjustmentBehavior]);

  return (
    <ScrollView
      ref={ref}
      style={componentStyle}
      // `automaticallyAdjustKeyboardInsets` is opt-in: RN's keyboard handler also fires for screens below the
      // stack top and clamps their offset (RCTScrollViewComponentView `_keyboardWillChangeFrame` / `scrollTo:`),
      // scrolling the previous screen. Screens with text inputs pass the prop explicitly.
      // `scrollToOverflowEnabled` works around the same handler for screens that do opt in: it re-applies the current
      // offset via `scrollTo:`, which clamps to the raw `contentInset` instead of `adjustedContentInset`, so content under
      // a large-title header jumps up by the header height when the keyboard opens.
      // Upstream fix: https://github.com/react/react-native/pull/56189
      contentInsetAdjustmentBehavior={contentInsetAdjustmentBehavior}
      scrollToOverflowEnabled
      automaticallyAdjustsScrollIndicatorInsets
      contentContainerStyle={contentStyle}
      {...otherProps}
    />
  );
});

export default SafeAreaScrollView;
