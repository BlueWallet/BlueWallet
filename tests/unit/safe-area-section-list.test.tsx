import React from 'react';
import { SectionList, StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import SafeAreaSectionList from '../../components/SafeAreaSectionList';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, left: 30, right: 12, bottom: 34 }),
}));
jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: { background: '#fff' } }) }));

describe('SafeAreaSectionList', () => {
  it('does not guess a header height when navigation handles the header', () => {
    const { UNSAFE_getByType } = render(<SafeAreaSectionList sections={[]} renderItem={() => null} />);
    const style = StyleSheet.flatten(UNSAFE_getByType(SectionList).props.contentContainerStyle);
    expect(style.paddingTop).toBe(0);
    expect(style.paddingBottom).toBe(34);
  });

  it('uses an explicitly supplied header height', () => {
    const { UNSAFE_getByType } = render(<SafeAreaSectionList sections={[]} renderItem={() => null} headerHeight={96} />);
    const style = StyleSheet.flatten(UNSAFE_getByType(SectionList).props.contentContainerStyle);
    expect(style.paddingTop).toBe(96);
  });

  it('keeps all insets when content styles supply smaller padding', () => {
    const contentStyle = { padding: 8 };
    const { UNSAFE_getByType } = render(
      <SafeAreaSectionList sections={[]} renderItem={() => null} headerHeight={40} contentContainerStyle={contentStyle} />,
    );
    const style = StyleSheet.flatten(UNSAFE_getByType(SectionList).props.contentContainerStyle);
    expect(style).toMatchObject({ paddingTop: 40, paddingBottom: 34, paddingLeft: 30, paddingRight: 12 });
  });
});
