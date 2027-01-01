import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import ImportWallet from '../../screen/wallets/ImportWallet';

jest.mock(
  '../../components/SafeAreaScrollView',
  () =>
    ({ children }: { children: React.ReactNode }) =>
      children,
);

const mockNavigate = jest.fn();
let mockParams: { initialImportText?: string; label?: string };

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ navigate: mockNavigate }),
  useRoute: () => ({ params: mockParams }),
}));
jest.mock('../../components/themes', () => ({
  ...jest.requireActual('../../components/themes'),
  useTheme: () => jest.requireActual('../../components/themes').BlueDefaultTheme,
}));
jest.mock('../../hooks/useScreenProtect', () => ({
  useScreenProtect: () => ({ enableScreenProtect: jest.fn(), disableScreenProtect: jest.fn() }),
}));
jest.mock('../../hooks/context/useSettings', () => ({ useSettings: () => ({ isPrivacyBlurEnabled: false }) }));
jest.mock(
  '../../components/InputClearPasteOverlay',
  () =>
    ({ children }: { children: React.ReactNode }) =>
      children,
);
jest.mock('../../components/DoneAndDismissKeyboardInputAccessory', () => ({
  DoneAndDismissKeyboardInputAccessory: () => null,
}));

it('prefills a coordination file and sends its contents to wallet discovery on confirmation', async () => {
  const coordinationFile = 'Policy: 2 of 2\n\nFormat: P2WSH';
  mockParams = { initialImportText: coordinationFile };
  render(<ImportWallet />);

  const input = screen.getByTestId('MnemonicInput');
  expect(input.props.value).toBe(coordinationFile);
  expect(mockNavigate).not.toHaveBeenCalled();

  fireEvent(input, 'blur');
  fireEvent.press(screen.getByTestId('DoImport'));
  await waitFor(() =>
    expect(mockNavigate).toHaveBeenCalledWith('ImportWalletDiscovery', expect.objectContaining({ importText: coordinationFile })),
  );
});
