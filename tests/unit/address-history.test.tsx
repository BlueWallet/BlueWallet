import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react-native';
import { Linking, Text } from 'react-native';
import AddressHistory from '../../screen/wallets/AddressHistory';
import * as BlueElectrum from '../../blue_modules/BlueElectrum';
import { useSettings } from '../../hooks/context/useSettings';

const address = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const hash = 'a'.repeat(64);
const mockNavigate = jest.fn();
const mockSetElectrumDisabled = jest.fn();
const mockAlert = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ navigate: mockNavigate }),
  useFocusEffect: (effect: () => void) => effect(),
  useRoute: () => ({ params: { address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4' } }),
}));
jest.mock('../../components/Alert', () => ({ __esModule: true, default: (...args: unknown[]) => mockAlert(...args) }));
jest.mock('../../blue_modules/BlueElectrum', () => ({
  isDisabled: jest.fn().mockResolvedValue(true),
  setDisabled: jest.fn().mockResolvedValue(undefined),
  ensureConnected: jest.fn(),
  getTransactionsByAddress: jest.fn(),
}));
jest.mock('../../hooks/context/useSettings', () => ({ useSettings: jest.fn() }));
jest.mock('../../hooks/useImportViewedWallet', () => jest.fn());
jest.mock('../../components/HandOffComponent', () => () => null);
jest.mock('../../components/CopyTextToClipboard', () => ({ text }: { text: string }) => <Text>{text}</Text>);
jest.mock('../../components/SafeAreaScrollView', () => ({ children }: { children: React.ReactNode }) => <>{children}</>);
jest.mock('../../components/themes', () => ({
  useTheme: () => ({ colors: { foregroundColor: 'black', alternativeTextColor: 'gray', lightBorder: 'gray' } }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  (useSettings as jest.Mock).mockReturnValue({ isElectrumDisabled: false, selectedBlockExplorer: { url: 'https://example.org' } });
  (BlueElectrum.ensureConnected as jest.Mock).mockResolvedValue(true);
  (BlueElectrum.getTransactionsByAddress as jest.Mock).mockResolvedValue([{ tx_hash: hash, height: 500, address }]);
});

it('loads the address history and opens a transaction in the configured explorer', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
  render(<AddressHistory />);
  await waitFor(() => expect(screen.getByText(hash)).toBeTruthy());
  expect(BlueElectrum.getTransactionsByAddress).toHaveBeenCalledWith(address);
  fireEvent.press(screen.getByLabelText(`Open transaction in block explorer: ${hash}`));
  expect(open).toHaveBeenCalledWith(`https://example.org/tx/${hash}`);
  open.mockRestore();
});

it('does not query Electrum when it is disabled', async () => {
  (useSettings as jest.Mock).mockReturnValue({ isElectrumDisabled: true, setIsElectrumDisabled: mockSetElectrumDisabled });
  render(<AddressHistory />);
  await waitFor(() =>
    expect(mockAlert).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Turn off Electrum Offline Mode to load this address’s transaction history.' }),
    ),
  );
  expect(BlueElectrum.ensureConnected).not.toHaveBeenCalled();
  const alert = mockAlert.mock.calls[0][0];
  await alert.buttons.find((button: { text: string }) => button.text === 'Enable Electrum').onPress();
  expect(BlueElectrum.setDisabled).toHaveBeenCalledWith(false);
  expect(mockSetElectrumDisabled).toHaveBeenCalledWith(false);
});

it('loads history after the user turns off Electrum Offline Mode', async () => {
  (useSettings as jest.Mock).mockReturnValue({ isElectrumDisabled: true, setIsElectrumDisabled: mockSetElectrumDisabled });
  const view = render(<AddressHistory />);
  await waitFor(() => expect(mockAlert).toHaveBeenCalled());
  expect(BlueElectrum.getTransactionsByAddress).not.toHaveBeenCalled();
  (useSettings as jest.Mock).mockReturnValue({ isElectrumDisabled: false, selectedBlockExplorer: { url: 'https://example.org' } });
  view.rerender(<AddressHistory />);
  await waitFor(() => expect(screen.getByText(hash)).toBeTruthy());
  expect(BlueElectrum.getTransactionsByAddress).toHaveBeenCalledWith(address);
});

it('does not show an offline alert while the saved setting is still loading', async () => {
  (useSettings as jest.Mock).mockReturnValue({ isElectrumDisabled: true, setIsElectrumDisabled: mockSetElectrumDisabled });
  (BlueElectrum.isDisabled as jest.Mock).mockResolvedValueOnce(false);
  render(<AddressHistory />);
  await waitFor(() => expect(BlueElectrum.isDisabled).toHaveBeenCalled());
  expect(mockAlert).not.toHaveBeenCalled();
});
