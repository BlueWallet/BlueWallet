import React from 'react';
import { Platform, ScrollView, StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import SafeAreaScrollView from '../../components/SafeAreaScrollView';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, left: 30, right: 12, bottom: 34 }),
}));
jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: { background: '#fff' } }) }));

const styles = StyleSheet.create({
  smallPadding: { paddingHorizontal: 16, paddingBottom: 20 },
  largePadding: { paddingLeft: 50, paddingBottom: 100 },
  topPadding: { paddingTop: 10 },
});

describe('SafeAreaScrollView', () => {
  it('keeps custom content padding outside the safe area', () => {
    const { UNSAFE_getByType } = render(
      <SafeAreaScrollView contentInsetAdjustmentBehavior="never" contentContainerStyle={styles.smallPadding} />,
    );
    const style = StyleSheet.flatten(UNSAFE_getByType(ScrollView).props.contentContainerStyle);
    expect(style.paddingLeft).toBe(30);
    expect(style.paddingRight).toBe(16);
    expect(style.paddingBottom).toBe(34);
  });

  it('preserves larger custom padding and space for floating buttons', () => {
    const { UNSAFE_getByType } = render(
      <SafeAreaScrollView contentInsetAdjustmentBehavior="never" floatingButtonHeight={40} contentContainerStyle={styles.largePadding} />,
    );
    const style = StyleSheet.flatten(UNSAFE_getByType(ScrollView).props.contentContainerStyle);
    expect(style.paddingLeft).toBe(50);
    expect(style.paddingRight).toBe(12);
    expect(style.paddingBottom).toBe(100);
  });

  it('lets iOS adjust scroll insets automatically without adding them to content padding', () => {
    expect(Platform.OS).toBe('ios');
    const { UNSAFE_getByType } = render(<SafeAreaScrollView contentContainerStyle={styles.smallPadding} />);
    const scroll = UNSAFE_getByType(ScrollView);
    const style = StyleSheet.flatten(scroll.props.contentContainerStyle);
    expect(scroll.props.contentInsetAdjustmentBehavior).toBe('automatic');
    expect(style.paddingLeft).toBe(16);
    expect(style.paddingRight).toBe(16);
    expect(style.paddingBottom).toBe(20);
  });

  it('keeps an explicit header height when content specifies smaller top padding', () => {
    const { UNSAFE_getByType } = render(<SafeAreaScrollView headerHeight={96} contentContainerStyle={styles.topPadding} />);
    const style = StyleSheet.flatten(UNSAFE_getByType(ScrollView).props.contentContainerStyle);
    expect(style.paddingTop).toBe(96);
  });
});
