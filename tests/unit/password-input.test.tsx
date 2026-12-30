import React, { createRef } from 'react';
import { act, render } from '@testing-library/react-native';

import { PasswordInput, PasswordInputHandle } from '../../components/PasswordInput';

jest.mock('../../blue_modules/hapticFeedback', () => ({
  __esModule: true,
  default: jest.fn(),
  HapticFeedbackTypes: { NotificationError: 'notificationError', NotificationSuccess: 'notificationSuccess' },
}));

jest.mock('../../components/themes', () => {
  const actual = jest.requireActual('../../components/themes');
  return { ...actual, useTheme: () => actual.BlueDefaultTheme };
});

describe('PasswordInput', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
  });

  it('notifies onChangeText when showError clears the field', () => {
    const ref = createRef<PasswordInputHandle>();
    const onChangeText = jest.fn();
    const screen = render(<PasswordInput ref={ref} onSubmit={() => {}} onChangeText={onChangeText} />);

    act(() => {
      screen.getByTestId('PasswordInput').props.onChangeText('wrong');
    });
    expect(onChangeText).toHaveBeenCalledWith('wrong');
    onChangeText.mockClear();

    act(() => {
      ref.current?.showError();
    });
    act(() => {
      jest.runAllTimers();
    });

    expect(ref.current?.getValue()).toBe('');
    expect(onChangeText).toHaveBeenCalledWith('');
  });
});
