import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Animated } from 'react-native';
import UnlockWith from '../../screen/UnlockWith';
import Button from '../../components/Button';

const mockSetWalletsInitialized = jest.fn();
const mockStartAndDecrypt = jest.fn();
const mockIsStorageEncrypted = jest.fn(async () => true);

jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({
    setWalletsInitialized: mockSetWalletsInitialized,
    isStorageEncrypted: mockIsStorageEncrypted,
    startAndDecrypt: mockStartAndDecrypt,
  }),
}));
jest.mock('../../hooks/useBiometrics', () => ({
  useBiometrics: () => ({
    isBiometricUseCapableAndEnabled: async () => false,
    isBiometricUseEnabled: async () => false,
  }),
  unlockWithBiometrics: jest.fn(),
}));
jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock('../../components/SafeArea', () => ({ children }: { children: React.ReactNode }) => <>{children}</>);
jest.mock('../../blue_modules/hapticFeedback', () => ({
  __esModule: true,
  default: jest.fn(),
  HapticFeedbackTypes: { NotificationSuccess: 'success', NotificationError: 'error' },
}));
jest.mock('../../components/Button', () => {
  const { Pressable, Text } = require('react-native');
  return ({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) => (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ disabled }}>
      <Text>{title}</Text>
    </Pressable>
  );
});

it('keeps storage locked after an incorrect and empty password, then accepts a correct retry', async () => {
  jest.useFakeTimers();
  jest.spyOn(Animated, 'sequence').mockImplementation(() => ({
    start: callback => callback?.({ finished: true }),
    stop: jest.fn(),
    reset: jest.fn(),
  }));
  mockStartAndDecrypt.mockImplementation(async (_retry, prompt) => (await prompt()) === 'correct');

  try {
    const screen = render(<UnlockWith />);
    const input = await screen.findByTestId('PasswordInput');
    fireEvent.changeText(input, 'incorrect');
    fireEvent(input, 'submitEditing');
    await waitFor(() => expect(mockStartAndDecrypt).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Unlock' }).props.accessibilityState.disabled).toBe(true));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    // Invoke the handler directly, as a stale native tap could outlive the disabled render.
    act(() => screen.UNSAFE_getByType(Button).props.onPress());
    expect(mockStartAndDecrypt).toHaveBeenCalledTimes(2);
    expect(mockSetWalletsInitialized).not.toHaveBeenCalledWith(true);
    fireEvent.changeText(input, 'correct');
    fireEvent(input, 'submitEditing');
    await act(async () => {
      jest.advanceTimersByTime(800);
    });
    await waitFor(() => expect(mockSetWalletsInitialized).toHaveBeenCalledWith(true));
  } finally {
    jest.restoreAllMocks();
    jest.useRealTimers();
  }
});
