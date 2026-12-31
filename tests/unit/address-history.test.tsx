import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react-native';
import { Linking, Text } from 'react-native';
import AddressHistory from '../../screen/wallets/AddressHistory';
import * as BlueElectrum from '../../blue_modules/BlueElectrum';
import { useSettings } from '../../hooks/context/useSettings';

const address = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const hash = 'a'.repeat(64);
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useRoute: () => ({ params: { address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4' } }),
}));
jest.mock('../../blue_modules/BlueElectrum', () => ({ ensureConnected: jest.fn(), getTransactionsByAddress: jest.fn() }));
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
  (useSettings as jest.Mock).mockReturnValue({ isElectrumDisabled: true });
  render(<AddressHistory />);
  await waitFor(() => expect(screen.getByText('Connect to an Electrum server to view address history.')).toBeTruthy());
  expect(BlueElectrum.ensureConnected).not.toHaveBeenCalled();
});
