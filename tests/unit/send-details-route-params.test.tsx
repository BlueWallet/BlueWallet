import React from 'react';
import { act, render, waitFor } from '@testing-library/react-native';

import { ThemeProvider } from '@react-navigation/native';
import { _setSkipUpdateExchangeRate } from '../../blue_modules/currency';
import SendDetails from '../../screen/send/SendDetails';
import { BlueDefaultTheme } from '../../components/themes';
import { HDSegwitBech32Wallet } from '../../class/wallets/hd-segwit-bech32-wallet';
import { Psbt } from 'bitcoinjs-lib';
import type { ScanQRCodeResult } from '../../hooks/useScanQRCode';
import { CommonToolTipActions } from '../../typings/CommonToolTipActions';

const wallet = new HDSegwitBech32Wallet();
wallet.setSecret('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
const wallet2 = new HDSegwitBech32Wallet();
wallet2.setSecret('zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong');

let routeParams: Record<string, unknown> = {};
const mockScanQRCode = jest.fn();
let mockHeaderMenuPress: (id: string) => void;

jest.mock('../../hooks/useScanQRCode', () => ({ useScanQRCode: () => mockScanQRCode }));
jest.mock('../../components/headerMenuOptions', () => ({
  createEllipsisHeaderMenuOptions: ({ onPressMenuItem }: { onPressMenuItem: typeof mockHeaderMenuPress }) => {
    mockHeaderMenuPress = onPressMenuItem;
    return {};
  },
}));

const noop = () => {};
const navigationMock = {
  setParams: noop,
  setOptions: noop,
  navigate: noop,
  goBack: noop,
  dispatch: noop,
  addListener: () => noop,
};

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const { useEffect } = require('react');
  return {
    ...actual,
    useNavigation: () => navigationMock,
    useRoute: () => ({ params: routeParams, name: 'SendDetails' }),
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    useLocale: () => ({ direction: 'ltr' }),
  };
});

jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({
    wallets: [wallet, wallet2],
    sleep: async () => {},
    txMetadata: {},
    saveToDisk: async () => {},
  }),
}));

jest.mock('../../blue_modules/BlueElectrum', () => ({
  isDisabled: async () => false,
  estimateFees: async () => ({ fast: 3, medium: 2, slow: 1 }),
  ensureConnected: async () => true,
}));

jest.mock('../../components/SafeArea', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('../../components/DismissKeyboardInputAccessory', () => ({
  DismissKeyboardInputAccessory: () => null,
  DismissKeyboardInputAccessoryViewID: 'DismissKeyboardInputAccessoryViewID',
}));
jest.mock('../../components/InputAccessoryAllFunds', () => ({
  __esModule: true,
  default: () => null,
  InputAccessoryAllFundsAccessoryViewID: 'InputAccessoryAllFundsAccessoryViewID',
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => {} },
}));
jest.mock('../../components/Alert', () => () => {});
jest.mock('../../blue_modules/hapticFeedback', () => ({
  __esModule: true,
  default: () => {},
  HapticFeedbackTypes: { NotificationError: 'NotificationError', NotificationSuccess: 'NotificationSuccess', Selection: 'Selection' },
}));

const URI_ADDRESS = 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu';
const CONTACT = 'PM8TJS2JxQ5ztXUpBBRnpTbcUXbUHy2T1abfrb3KkAAtMEGNbey4oumH7Hc578WgQJhPjBxteQ5GHHToTYHE3A1w6p7tU6KSoFmWBVbFGjKPisZDbP97';

const addressValue = (screen: ReturnType<typeof render>) => screen.getByTestId('AddressInput').props.value;
const tree = () => (
  <ThemeProvider value={BlueDefaultTheme}>
    <SendDetails />
  </ThemeProvider>
);

_setSkipUpdateExchangeRate();

describe('SendDetails route params', () => {
  beforeAll(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
  afterAll(() => jest.restoreAllMocks());

  it('addRecipientParams replaces a BIP21 uri only when the uri is cleared from params', async () => {
    routeParams = { walletID: wallet.getID(), uri: `bitcoin:${URI_ADDRESS}?amount=0.001` };
    const screen = render(tree());
    await waitFor(() => expect(addressValue(screen)).toBe(URI_ADDRESS));

    // popTo merge from PaymentCodesList without clearing: uri wins, contact ignored
    routeParams = { ...routeParams, addRecipientParams: { address: CONTACT } };
    screen.rerender(tree());
    await waitFor(() => expect(addressValue(screen)).toBe(URI_ADDRESS));

    // the payload PaymentCodesList sends now
    routeParams = { walletID: wallet.getID(), uri: undefined, address: undefined, addRecipientParams: { address: CONTACT } };
    screen.rerender(tree());
    await waitFor(() => expect(addressValue(screen)).toBe(CONTACT));
  });

  it('keeps the RBF choice when the wallet is changed', async () => {
    const setParams = jest.spyOn(navigationMock, 'setParams').mockImplementation((params?: object) => {
      routeParams = { ...routeParams, ...params };
    });
    routeParams = { walletID: wallet.getID() };
    const screen = render(tree());
    await waitFor(() => expect(routeParams.isTransactionReplaceable).toBe(true));

    routeParams = { ...routeParams, walletID: wallet2.getID() };
    screen.rerender(tree());
    await waitFor(() => expect(setParams).toHaveBeenCalledWith({ utxos: null, isTransactionReplaceable: true }));

    // the user turns RBF off and goes back to the first wallet
    routeParams = { ...routeParams, walletID: wallet.getID(), isTransactionReplaceable: false };
    screen.rerender(tree());
    await waitFor(() => expect(setParams).toHaveBeenCalledWith({ utxos: null, isTransactionReplaceable: false }));
  });

  it('keeps the first scan handler when a second scan request is busy', async () => {
    let finishScan!: (result: ScanQRCodeResult) => void;
    routeParams = { walletID: wallet.getID() };
    const setOptions = jest.spyOn(navigationMock, 'setOptions');
    setOptions.mockClear();
    const parsePsbt = jest.spyOn(Psbt, 'fromBase64');
    mockScanQRCode
      .mockImplementationOnce(
        () =>
          new Promise<ScanQRCodeResult>(resolve => {
            finishScan = resolve;
          }),
      )
      .mockResolvedValueOnce({ status: 'busy' });
    const screen = render(tree());
    await waitFor(() => expect(setOptions).toHaveBeenCalled());

    await act(async () => {
      mockHeaderMenuPress(CommonToolTipActions.SignPSBT.id);
      mockHeaderMenuPress(CommonToolTipActions.CoSignTransaction.id);
    });
    await act(async () => {
      finishScan({ status: 'scanned', data: URI_ADDRESS, isBBQR: false });
    });

    expect(parsePsbt).toHaveBeenCalledWith(URI_ADDRESS);
    expect(addressValue(screen)).not.toBe(URI_ADDRESS);
    parsePsbt.mockRestore();
  });
});
