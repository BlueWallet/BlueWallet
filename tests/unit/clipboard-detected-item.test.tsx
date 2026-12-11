import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import ClipboardDetectedItem from '../../components/ClipboardDetectedItem';

jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: {} }) }));

it('exposes the full clipboard value to screen readers before and after review', () => {
  const onPress = jest.fn();
  const screen = render(<ClipboardDetectedItem value="payment" onPress={onPress} disabled />);
  const value = screen.getByLabelText('From clipboard: payment');
  expect(value.props.accessible).toBe(true);
  fireEvent.press(value);
  expect(onPress).not.toHaveBeenCalled();

  screen.rerender(<ClipboardDetectedItem value="payment" onPress={onPress} />);
  const button = screen.getByRole('button', { name: 'From clipboard: payment' });
  expect(button.props.accessibilityState.disabled).toBe(false);
  fireEvent.press(button);
  expect(onPress).toHaveBeenCalledTimes(1);
});
