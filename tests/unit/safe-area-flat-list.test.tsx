import React from 'react';
import { FlatList, StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import SafeAreaFlatList from '../../components/SafeAreaFlatList';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, left: 30, right: 12, bottom: 34 }),
}));
jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: { background: '#fff' } }) }));

const styles = StyleSheet.create({ card: { paddingBottom: 0, overflow: 'hidden' } });

describe('SafeAreaFlatList', () => {
  it('keeps the clipped language and currency cards inside both side insets', () => {
    const { UNSAFE_getByType } = render(
      <SafeAreaFlatList data={[]} renderItem={() => null} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.card} />,
    );
    const list = UNSAFE_getByType(FlatList);
    expect(StyleSheet.flatten(list.props.style)).toMatchObject({ paddingLeft: 30, paddingRight: 12 });
    expect(StyleSheet.flatten(list.props.contentContainerStyle).paddingBottom).toBe(0);
  });

  it('reserves bottom inset and floating button clearance in the scroll content', () => {
    const { UNSAFE_getByType } = render(<SafeAreaFlatList data={[]} renderItem={() => null} floatingButtonHeight={40} />);
    const list = UNSAFE_getByType(FlatList);
    expect(StyleSheet.flatten(list.props.contentContainerStyle).paddingBottom).toBe(74);
  });
});
