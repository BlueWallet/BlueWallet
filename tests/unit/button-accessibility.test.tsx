import React from 'react';
import { render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import Button from '../../components/Button';

jest.mock('../../components/themes', () => ({
  useTheme: () => ({ colors: { mainColor: 'blue', buttonTextColor: 'white' } }),
}));
jest.mock('../../components/Icon', () => 'Icon');

const styles = StyleSheet.create({ expanding: { height: 'auto', maxHeight: undefined } });

it('preserves button styling while allowing height to expand for large text', () => {
  const screen = render(<Button title="Review" onPress={jest.fn()} style={styles.expanding} />);
  const style = StyleSheet.flatten(screen.getByRole('button').props.style);
  expect(style).toEqual(expect.objectContaining({ backgroundColor: 'blue', borderRadius: 25, height: 'auto' }));
  expect(style.maxHeight).toBeUndefined();
  expect(StyleSheet.flatten(screen.getByText('Review').props.style)).toEqual(expect.objectContaining({ flexShrink: 1 }));
});
