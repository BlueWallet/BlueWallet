import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { DevSettings, View } from 'react-native';
import DevMenu, { registerScreenDevMenu } from '../../components/DevMenu';

jest.mock('../../hooks/context/useStorage', () => ({ useStorage: () => ({ wallets: [], addWallet: jest.fn() }) }));
jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: any) => <View>{children}</View> }));
jest.mock('../../components/SettingsSection', () => ({
  SettingsSection: ({ children }: any) => <View>{children}</View>,
  SettingsScrollView: ({ children }: any) => <View>{children}</View>,
  SettingsFootnote: 'Text',
  SettingsListItem: (props: any) => <View {...props} />,
}));

describe('Grouped developer tools', () => {
  afterEach(() => jest.restoreAllMocks());

  function openTools() {
    const addMenuItem = jest.spyOn(DevSettings, 'addMenuItem');
    const screen = render(<DevMenu />);
    expect(addMenuItem).toHaveBeenCalledTimes(1);
    expect(addMenuItem).toHaveBeenCalledWith('BlueWallet Developer Tools', expect.any(Function));
    act(() => addMenuItem.mock.calls[0][1]());
    return screen;
  }

  it('groups wallet actions into navigable categories instead of native menu entries', () => {
    const screen = openTools();
    expect(screen.getByTestId('DevMenu-wallets')).toBeTruthy();
    expect(screen.getByTestId('DevMenu-screens')).toBeTruthy();
    expect(screen.getByTestId('DevMenu-app')).toBeTruthy();
    expect(screen.queryByTestId('DevMenu-copy-secret')).toBeNull();

    fireEvent.press(screen.getByTestId('DevMenu-wallets'));
    fireEvent.press(screen.getByTestId('DevMenu-copy'));
    expect(screen.getByTestId('DevMenu-copy-secret').props.chevron).toBe(false);
    expect(screen.getByTestId('DevMenu-copy-id')).toBeTruthy();
    expect(screen.getByTestId('DevMenu-copy-xpub')).toBeTruthy();
    fireEvent.press(screen.getByTestId('DevMenuBack'));
    fireEvent.press(screen.getByTestId('DevMenu-maintenance'));
    expect(screen.getByTestId('DevMenu-purge-transactions')).toBeTruthy();
    fireEvent.press(screen.getByTestId('DevMenuBack'));
    fireEvent.press(screen.getByTestId('DevMenuBack'));
    expect(screen.getByTestId('DevMenu-app').props.chevron).toBe(true);
  });

  it('opens active screen tools after dismissing the menu and removes them on cleanup', async () => {
    const handler = jest.fn();
    const unregister = registerScreenDevMenu('Electrum Settings UI', handler);
    try {
      const screen = openTools();
      fireEvent.press(screen.getByTestId('DevMenu-screens'));
      const onDismiss = screen.getByTestId('BlueWalletDevMenu').props.onDismiss;
      fireEvent.press(screen.getByTestId('DevMenu-Electrum Settings UI'));
      expect(handler).not.toHaveBeenCalled();
      await act(async () => onDismiss());
      expect(handler).toHaveBeenCalledTimes(1);

      act(unregister);
      act(() => jest.mocked(DevSettings.addMenuItem).mock.calls[0][1]());
      fireEvent.press(screen.getByTestId('DevMenu-screens'));
      expect(screen.queryByTestId('DevMenu-Electrum Settings UI')).toBeNull();
      expect(screen.getByText('Open a supported screen to access its UI controls.')).toBeTruthy();
    } finally {
      unregister();
    }
  });
});
