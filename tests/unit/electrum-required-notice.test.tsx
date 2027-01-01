import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import * as BlueElectrum from '../../blue_modules/BlueElectrum';
import ElectrumRequiredNotice from '../../components/ElectrumRequiredNotice';

const mockAlert = jest.fn();
const mockGoBack = jest.fn();
const mockSetDisabled = jest.fn();
const mockNavigation = { goBack: mockGoBack };
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useFocusEffect: (effect: () => void) => effect(),
}));
jest.mock('../../components/Alert', () => ({ __esModule: true, default: (...args: unknown[]) => mockAlert(...args) }));
jest.mock('../../blue_modules/BlueElectrum', () => ({ isDisabled: jest.fn(), setDisabled: jest.fn() }));
jest.mock('../../hooks/context/useSettings', () => ({ useSettings: () => ({ setIsElectrumDisabled: mockSetDisabled }) }));

beforeEach(() => {
  jest.clearAllMocks();
  (BlueElectrum.isDisabled as jest.Mock).mockResolvedValue(true);
  (BlueElectrum.setDisabled as jest.Mock).mockResolvedValue(undefined);
});

it('presents an alert and enables Electrum only after the user chooses to', async () => {
  render(<ElectrumRequiredNotice />);
  await waitFor(() => expect(mockAlert).toHaveBeenCalled());
  expect(BlueElectrum.setDisabled).not.toHaveBeenCalled();
  const { buttons } = mockAlert.mock.calls[0][0];
  await buttons.find((button: { text: string }) => button.text === 'Enable Electrum').onPress();
  expect(BlueElectrum.setDisabled).toHaveBeenCalledWith(false);
  expect(mockSetDisabled).toHaveBeenCalledWith(false);
});

it('returns to the previous screen when the user cancels', async () => {
  render(<ElectrumRequiredNotice />);
  await waitFor(() => expect(mockAlert).toHaveBeenCalled());
  const { buttons } = mockAlert.mock.calls[0][0];
  buttons.find((button: { style?: string }) => button.style === 'cancel').onPress();
  expect(mockGoBack).toHaveBeenCalled();
  expect(BlueElectrum.setDisabled).not.toHaveBeenCalled();
});

it('does not alert while settings are loading if Electrum is enabled', async () => {
  (BlueElectrum.isDisabled as jest.Mock).mockResolvedValue(false);
  render(<ElectrumRequiredNotice />);
  await waitFor(() => expect(BlueElectrum.isDisabled).toHaveBeenCalled());
  expect(mockAlert).not.toHaveBeenCalled();
});
