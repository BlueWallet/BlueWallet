import React from 'react';
import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import SafeArea from '../../components/SafeArea';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, left: 30, right: 12, bottom: 34 }),
}));
jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: { background: '#fff' } }) }));

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 40 },
});

describe('SafeArea', () => {
  it('preserves larger padding while applying all four insets in portrait', () => {
    const { getByTestId } = render(<SafeArea testID="safe" style={styles.content} />);
    const style = StyleSheet.flatten(getByTestId('safe').props.style);
    expect(style).toMatchObject({ paddingTop: 24, paddingBottom: 40, paddingLeft: 30, paddingRight: 16 });
  });

  it('allows a navigation header to handle the top inset and reserves bottom button space', () => {
    const { getByTestId } = render(<SafeArea testID="safe" ignoreTopInset floatingButtonHeight={40} style={styles.content} />);
    const style = StyleSheet.flatten(getByTestId('safe').props.style);
    expect(style).toMatchObject({ paddingTop: 10, paddingBottom: 74, paddingLeft: 30, paddingRight: 16 });
  });
});
