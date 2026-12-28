import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import bolt11 from 'bolt11';

import { ThemeProvider } from '@react-navigation/native';
import ScanLNDInvoice from '../../screen/lnd/ScanLNDInvoice';
import { BlueDefaultTheme } from '../../components/themes';
import { ArkWalletError, LightningArkWallet, PaymentInProgressError } from '../../class/wallets/lightning-ark-wallet';
import loc from '../../loc';

const wallet = new LightningArkWallet();
wallet.setSecret('arkade://abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');

const invoice = (satoshis: number, hash: string) =>
  bolt11.sign(
    bolt11.encode({
      network: { bech32: 'bc', pubKeyHash: 0, scriptHash: 5, validWitnessVersions: [0, 1] },
      satoshis,
      timestamp: Math.floor(Date.now() / 1000),
      tags: [
        { tagName: 'payment_hash', data: hash.repeat(32) },
        { tagName: 'description', data: 'race' },
        { tagName: 'expire_time', data: 3600 },
      ],
    }),
    '11'.repeat(32),
  ).paymentRequest!;

let routeParams: Record<string, unknown> = {};
let mockBiometrics = { on: false, unlock: async () => true };
const noop = () => {};
const mockPop = jest.fn();
const navigationMock = {
  setParams: noop,
  setOptions: noop,
  navigate: noop,
  goBack: noop,
  pop: mockPop,
  dispatch: noop,
  addListener: () => noop,
};

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => navigationMock,
    useRoute: () => ({ params: routeParams, name: 'ScanLNDInvoice' }),
    useLocale: () => ({ direction: 'ltr' }),
  };
});
const mockRefresh = jest.fn();
jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({ wallets: [wallet], fetchAndSaveWalletTransactions: () => mockRefresh(), saveToDisk: async () => {} }),
}));
jest.mock('../../hooks/useBiometrics', () => ({
  useBiometrics: () => ({ isBiometricUseCapableAndEnabled: async () => mockBiometrics.on }),
  unlockWithBiometrics: () => mockBiometrics.unlock(),
}));
jest.mock('../../components/SafeArea', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('../../components/DismissKeyboardInputAccessory', () => ({
  DismissKeyboardInputAccessory: () => null,
  DismissKeyboardInputAccessoryViewID: 'DismissKeyboardInputAccessoryViewID',
}));
const mockAlert = jest.fn();
jest.mock('../../components/Alert', () => (options: unknown) => mockAlert(options));
jest.mock('../../blue_modules/hapticFeedback', () => ({
  __esModule: true,
  default: () => {},
  HapticFeedbackTypes: { NotificationError: 'NotificationError', NotificationSuccess: 'NotificationSuccess', Selection: 'Selection' },
}));

const tree = () => (
  <ThemeProvider value={BlueDefaultTheme}>
    <ScanLNDInvoice />
  </ThemeProvider>
);
const OLD_QUOTE = { railId: 'lightning', amount: 1000, fee: 10, total: 1010, meta: { expiresAt: 2000000000 }, send: async () => ({}) };
const addressOf = (screen: ReturnType<typeof render>) => screen.getByTestId('AddressInput').props.value;

const openOn = async (uri: string) => {
  routeParams = { walletID: wallet.getID(), uri };
  const screen = render(tree());
  await waitFor(() => expect(addressOf(screen)).toBe(uri));
  return screen;
};

const switchInvoice = async (screen: ReturnType<typeof render>) => {
  const second = invoice(2000, 'bb');
  routeParams = { walletID: wallet.getID(), uri: second };
  screen.rerender(tree());
  await waitFor(() => expect(addressOf(screen)).toBe(second));
};

/** Holds the biometric prompt open: `entered` settles once pay() reaches it, `answer` closes it. */
const pendingPrompt = () => {
  let answer: (ok: boolean) => void = () => {};
  let markEntered: () => void = () => {};
  const entered = new Promise<void>(resolve => (markEntered = resolve));
  mockBiometrics = {
    on: true,
    unlock: () =>
      new Promise<boolean>(resolve => {
        answer = resolve;
        markEntered();
      }),
  };
  return { entered, answer: (ok: boolean) => answer(ok) };
};

/** Holds a quote for a fresh invoice, then confirms it with `sendQuote` failing as given. */
const confirmFailing = async (error: Error) => {
  jest.spyOn(wallet, 'quoteSend').mockResolvedValue(OLD_QUOTE as any);
  jest.spyOn(wallet, 'sendQuote').mockRejectedValue(error);
  const screen = await openOn(invoice(1000, 'aa'));
  fireEvent.press(screen.getByText(loc.lnd.payButton));
  await waitFor(() => expect(screen.getByText(loc.lnd.confirmPayment)).toBeTruthy());
  fireEvent.press(screen.getByText(loc.lnd.confirmPayment));
  return screen;
};

describe('ScanLNDInvoice Arkade quote', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    mockAlert.mockClear();
    mockRefresh.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    mockBiometrics = { on: false, unlock: async () => true };
  });

  it('drops a quote that resolves after the invoice changed', async () => {
    let answer: (quote: unknown) => void = () => {};
    const quoteSend = jest.spyOn(wallet, 'quoteSend').mockImplementation(() => new Promise(resolve => (answer = resolve)) as any);
    const first = invoice(1000, 'aa');
    const screen = await openOn(first);
    fireEvent.press(screen.getByText(loc.lnd.payButton));
    await waitFor(() => expect(quoteSend).toHaveBeenCalledWith(first));

    await switchInvoice(screen);
    await act(async () => answer(OLD_QUOTE));
    expect(screen.queryByText(loc.lnd.confirmPayment)).toBeNull();
  });

  it('does not quote an invoice that changed during the biometric prompt', async () => {
    const quoteSend = jest.spyOn(wallet, 'quoteSend').mockResolvedValue(OLD_QUOTE as any);
    const prompt = pendingPrompt();
    const screen = await openOn(invoice(1000, 'aa'));
    fireEvent.press(screen.getByText(loc.lnd.payButton));

    await prompt.entered;
    await switchInvoice(screen);
    await act(async () => prompt.answer(true));
    expect(quoteSend).not.toHaveBeenCalled();
  });

  it('does not pay a held quote whose invoice changed during the biometric prompt', async () => {
    jest.spyOn(wallet, 'quoteSend').mockResolvedValue(OLD_QUOTE as any);
    const sendQuote = jest.spyOn(wallet, 'sendQuote').mockResolvedValue();
    const screen = await openOn(invoice(1000, 'aa'));
    fireEvent.press(screen.getByText(loc.lnd.payButton));
    await waitFor(() => expect(screen.getByText(loc.lnd.confirmPayment)).toBeTruthy());

    const prompt = pendingPrompt();
    fireEvent.press(screen.getByText(loc.lnd.confirmPayment));
    await prompt.entered;
    await switchInvoice(screen);
    await act(async () => prompt.answer(true));
    expect(sendQuote).not.toHaveBeenCalled();
  });

  it('refuses to quote an invoice this wallet issued', async () => {
    const quoteSend = jest.spyOn(wallet, 'quoteSend').mockResolvedValue(OLD_QUOTE as any);
    const own = invoice(1000, 'aa');
    jest.spyOn(wallet, 'isInvoiceGeneratedByWallet').mockImplementation(pr => pr === own);
    const screen = await openOn(own);
    await act(async () => fireEvent.press(screen.getByText(loc.lnd.payButton)));
    expect(quoteSend).not.toHaveBeenCalled();
  });

  it('drops an expired quote with the quote-expired message', async () => {
    await confirmFailing(Object.assign(new Error('quote q expired'), { name: 'QuoteExpired' }));
    await waitFor(() => expect(mockAlert).toHaveBeenCalledWith({ message: loc.lnd.quoteExpired }));
  });

  it('reports a lapsed swap by its own message, not as an expired quote', async () => {
    await confirmFailing(new ArkWalletError('send-failed'));
    await waitFor(() => expect(mockAlert).toHaveBeenCalledWith({ message: loc.lndViewInvoice.payment_failed }));
    expect(mockAlert).not.toHaveBeenCalledWith({ message: loc.lnd.quoteExpired });
  });

  it('reports a payment still in flight as in progress and leaves the screen', async () => {
    await confirmFailing(new PaymentInProgressError(new Promise(() => {})));
    await waitFor(() => expect(mockAlert).toHaveBeenCalledWith({ message: loc.lnd.paymentInProgress }));
    expect(mockPop).toHaveBeenCalled();
  });

  it('drops the quote after a failed send, without the Arkade warning on Lightning', async () => {
    const screen = await confirmFailing(new Error('solver unreachable'));
    await waitFor(() => expect(mockAlert).toHaveBeenCalledWith({ message: 'solver unreachable' }));
    expect(screen.queryByText(loc.lnd.confirmPayment)).toBeNull();
  });

  const payArkadeAddressFailing = async (error: Error) => {
    jest.spyOn(wallet, 'payInvoice').mockRejectedValue(error);
    const arkAddress = 'ark1qq4hfssprtcgnjzf8qlw2f78yvjau5kldfugg29k34y7j96q2w4t5z8sz5n95k570z5r004szc9h2q3qprkzdd5zveujdpx24srcrqg8hf6j4v';
    const screen = await openOn(arkAddress);
    fireEvent.changeText(screen.getByTestId('BitcoinAmountInput'), '1000');
    fireEvent.press(screen.getByText(loc.lnd.payButton));
    return screen;
  };

  it('warns at once about a failed Arkade send, and holds the button until the history is refreshed', async () => {
    let refreshed: () => void = noop;
    mockRefresh.mockImplementation(() => new Promise<void>(resolve => (refreshed = resolve)));
    const screen = await payArkadeAddressFailing(new Error('response lost'));

    await waitFor(() => expect(mockAlert).toHaveBeenCalledWith({ message: `response lost\n\n${loc.lnd.arkadeSendCheck}` }));
    expect(mockRefresh).toHaveBeenCalled();
    expect(screen.queryByText(loc.lnd.payButton)).toBeNull();
    await act(async () => refreshed());
    expect(screen.getByText(loc.lnd.payButton)).toBeTruthy();
  });

  it('does not warn when the wallet refused to send to an Arkade address', async () => {
    await payArkadeAddressFailing(new ArkWalletError('other-operator'));
    await waitFor(() => expect(mockAlert).toHaveBeenCalledWith({ message: loc.lnd.arkadeOtherOperator }));
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});
