import React from 'react';
import { ActionSheetIOS, Alert } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@react-navigation/native';

import SignVerify from '../../screen/wallets/signVerify';
import { BlueDefaultTheme } from '../../components/themes';
import { LegacyWallet } from '../../class/wallets/legacy-wallet';
import loc from '../../loc';

jest.mock('react-native-drawer-layout', () => ({ Drawer: () => null }));

// private key 1, never holds funds
const mockWallet = new LegacyWallet();
mockWallet.setSecret('KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn');

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useRoute: () => ({
    params: { walletID: mockWallet.getID(), address: mockWallet.getAddress() },
  }),
}));
let mockIsDesktop = false;
jest.mock('../../blue_modules/environment', () => ({
  ...jest.requireActual('../../blue_modules/environment'),
  get isDesktop() {
    return mockIsDesktop;
  },
}));
jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({ sleep: () => Promise.resolve() }),
}));
jest.mock('../../hooks/useWalletSubscribe.tsx', () => ({
  __esModule: true,
  default: () => mockWallet,
}));
jest.mock('../../blue_modules/hapticFeedback', () => ({
  ...jest.requireActual('../../blue_modules/hapticFeedback'),
  __esModule: true,
  default: () => {},
}));
jest.mock('../../components/DoneAndDismissKeyboardInputAccessory', () => ({
  DoneAndDismissKeyboardInputAccessory: () => null,
  DoneAndDismissKeyboardInputAccessoryViewID: 'id',
}));

// The screen takes several seconds to mount under jest.
jest.setTimeout(20000);

describe('SignVerify', () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  beforeEach(() => alert.mockClear());

  const renderSigned = async () => {
    const screen = render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 0, height: 0 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <ThemeProvider value={BlueDefaultTheme}>
          <SignVerify />
        </ThemeProvider>
      </SafeAreaProvider>,
    );
    fireEvent.changeText(screen.getByTestId('Message'), 'hello');
    fireEvent.press(screen.getByText(loc.addresses.sign_sign));
    await waitFor(() => expect(screen.getByTestId('SignVerifySignature').props.value).not.toBe(''));
    return screen;
  };

  it('reports a correct signature', async () => {
    const screen = await renderSigned();
    fireEvent.press(screen.getByText(loc.addresses.sign_verify));
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    expect(alert.mock.calls[0].slice(0, 2)).toEqual([loc._.success, loc.addresses.sign_signature_correct]);
  });

  it('reports a signature that does not match the message', async () => {
    const screen = await renderSigned();
    fireEvent.changeText(screen.getByTestId('Message'), 'tampered');
    fireEvent.press(screen.getByText(loc.addresses.sign_verify));
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    expect(alert.mock.calls[0].slice(0, 2)).toEqual([loc.errors.error, loc.addresses.sign_signature_incorrect]);
  });

  it('reports why a malformed signature cannot be verified', async () => {
    const screen = await renderSigned();
    fireEvent.changeText(screen.getByTestId('SignVerifySignature'), 'garbage');
    fireEvent.press(screen.getByText(loc.addresses.sign_verify));
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    expect(alert.mock.calls[0].slice(0, 2)).toEqual([loc.errors.error, 'Invalid signature length']);
  });

  it('reports why signing failed', async () => {
    const screen = await renderSigned();
    fireEvent.changeText(screen.getByTestId('SignVerifyAddress'), 'not an address');
    fireEvent.press(screen.getByText(loc.addresses.sign_sign));
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    expect(alert.mock.calls[0].slice(0, 2)).toEqual([loc.errors.error, 'Invalid address']);
  });

  it('uses an action sheet anchored to the form on desktop, where an alert waits for the modal to close', async () => {
    mockIsDesktop = true;
    // jest has no native handles: give one to mounted views only
    Object.defineProperty(jest.requireActual('react-native'), 'findNodeHandle', { value: (ref: unknown) => (ref ? 1 : null) });
    const actionSheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation(() => {});
    const screen = await renderSigned();
    fireEvent.press(screen.getByText(loc.addresses.sign_verify));
    await waitFor(() => expect(actionSheet).toHaveBeenCalledTimes(1));
    expect(actionSheet.mock.calls[0][0]).toMatchObject({
      title: loc._.success,
      message: loc.addresses.sign_signature_correct,
      anchor: 1,
    });
    expect(alert).not.toHaveBeenCalled();
  });
});
