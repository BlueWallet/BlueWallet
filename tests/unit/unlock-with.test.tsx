import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import UnlockWith from '../../screen/UnlockWith';

const mockStartAndDecrypt = jest.fn();
const mockSetWalletsInitialized = jest.fn();

jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({
    setWalletsInitialized: mockSetWalletsInitialized,
    isStorageEncrypted: async () => true,
    startAndDecrypt: mockStartAndDecrypt,
  }),
}));

jest.mock('../../hooks/useBiometrics', () => ({
  unlockWithBiometrics: jest.fn(),
  useBiometrics: () => ({
    deviceBiometricType: undefined,
    isBiometricUseCapableAndEnabled: async () => false,
    isBiometricUseEnabled: async () => false,
  }),
}));

jest.mock('../../blue_modules/hapticFeedback', () => ({
  __esModule: true,
  default: jest.fn(),
  HapticFeedbackTypes: { NotificationError: 'notificationError', NotificationSuccess: 'notificationSuccess' },
}));

jest.mock('../../components/themes', () => {
  const actual = jest.requireActual('../../components/themes');
  return { ...actual, useTheme: () => actual.BlueDefaultTheme };
});

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: View,
  };
});

describe('UnlockWith', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockStartAndDecrypt.mockReset();
    mockSetWalletsInitialized.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('disables Unlock after a failed attempt clears the password field', async () => {
    mockStartAndDecrypt.mockImplementation(async (_retry: boolean, prompt?: () => Promise<string>) => {
      if (!prompt) return false;
      const password = await prompt();
      return password === 'correct';
    });

    const screen = render(<UnlockWith />);

    await waitFor(() => expect(screen.getByTestId('PasswordInput')).toBeTruthy());

    fireEvent.changeText(screen.getByTestId('PasswordInput'), 'wrong');
    const unlock = screen.getByText('Unlock');
    fireEvent.press(unlock);

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    await waitFor(() => expect(screen.getByTestId('PasswordInput').props.value).toBe(''));

    const unlockButton = screen.getByRole('button', { name: 'Unlock' });
    expect(unlockButton.props.accessibilityState?.disabled ?? unlockButton.props.disabled).toBe(true);
  });

  it('does not submit an empty password', async () => {
    const submitted: string[] = [];
    mockStartAndDecrypt.mockImplementation(async (_retry: boolean, prompt?: () => Promise<string>) => {
      if (!prompt) return false;
      const password = await prompt();
      submitted.push(password);
      return password === 'correct';
    });

    const screen = render(<UnlockWith />);
    await waitFor(() => expect(screen.getByTestId('PasswordInput')).toBeTruthy());

    fireEvent.changeText(screen.getByTestId('PasswordInput'), 'wrong');
    fireEvent.press(screen.getByText('Unlock'));

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await waitFor(() => expect(screen.getByTestId('PasswordInput').props.value).toBe(''));

    submitted.length = 0;
    fireEvent.press(screen.getByText('Unlock'));
    await act(async () => {
      jest.advanceTimersByTime(100);
    });

    expect(submitted).toEqual([]);
  });
});
