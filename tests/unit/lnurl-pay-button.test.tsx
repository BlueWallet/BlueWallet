import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import { ThemeProvider } from '@react-navigation/native';
import LnurlPay from '../../screen/lnd/lnurlPay';
import { BlueDefaultTheme } from '../../components/themes';
import Lnurl, { LnurlPayServicePayload } from '../../class/lnurl';
import { LightningCustodianWallet } from '../../class/wallets/lightning-custodian-wallet';
import loc from '../../loc';
import { _setExchangeRate, _setPreferredFiatCurrency, _setSkipUpdateExchangeRate } from '../../blue_modules/currency';
import { FiatUnit } from '../../models/fiatUnit';

_setSkipUpdateExchangeRate(); // a real rate landing mid-test would replace the ones set below

const wallet = new LightningCustodianWallet();
const PAYLOAD: LnurlPayServicePayload = {
  callback: 'https://pay.example/cb',
  fixed: false,
  min: 1000,
  max: 50000,
  amount: 1000,
  domain: 'pay.example',
  metadata: '[["text/plain","tip"]]',
  description: 'tip',
};
const mockBiometrics = { enabled: jest.fn(), unlock: jest.fn() };

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ setParams: () => {}, navigate: () => {}, goBack: () => {}, addListener: () => () => {} }),
    useRoute: () => ({ params: { walletID: wallet.getID(), lnurl: 'bob@pay.example' }, name: 'LnurlPay' }),
    useLocale: () => ({ direction: 'ltr' }),
  };
});
jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({ wallets: [wallet], fetchAndSaveWalletTransactions: async () => {} }),
}));
jest.mock('../../hooks/useBiometrics', () => ({
  useBiometrics: () => ({ isBiometricUseCapableAndEnabled: () => mockBiometrics.enabled() }),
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
jest.mock('../../components/Alert', () => () => {});

const tree = () => (
  <ThemeProvider value={BlueDefaultTheme}>
    <LnurlPay />
  </ThemeProvider>
);
// The screen takes over a second to mount under jest.
const SLOW = { timeout: 5000 };

describe('LnurlPay pay button', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(Lnurl.prototype, 'callLnurlPayService').mockImplementation(async function (this: any) {
      this._lnurlPayServicePayload = PAYLOAD;
      return PAYLOAD;
    });
    jest.spyOn(Lnurl.prototype, 'getCommentAllowed').mockReturnValue(false);
    mockBiometrics.enabled.mockReset().mockResolvedValue(true);
    mockBiometrics.unlock.mockReset().mockResolvedValue(false);
  });
  afterEach(() => jest.restoreAllMocks());

  it('comes back when the biometric prompt is cancelled', async () => {
    const requestBolt11 = jest.spyOn(Lnurl.prototype, 'requestBolt11FromLnurlPayService');
    const screen = render(tree());

    fireEvent.press(await screen.findByText(loc.lnd.payButton, {}, SLOW));
    await waitFor(() => expect(mockBiometrics.unlock).toHaveBeenCalled());

    expect(await screen.findByText(loc.lnd.payButton, {}, SLOW)).toBeTruthy();
    expect(requestBolt11).not.toHaveBeenCalled();
  }, 20000);

  it('stays usable when tapped with no amount', async () => {
    const screen = render(tree());
    await screen.findByText(loc.lnd.payButton, {}, SLOW);

    fireEvent.changeText(screen.getByTestId('BitcoinAmountInput'), '');
    fireEvent.press(screen.getByText(loc.lnd.payButton));

    expect(screen.getByText(loc.lnd.payButton)).toBeTruthy();
    expect(mockBiometrics.enabled).not.toHaveBeenCalled();
  }, 20000);

  const toFiat = async (screen: ReturnType<typeof render>, shown: string) => {
    await screen.findByText(loc.lnd.payButton, {}, SLOW);
    fireEvent.press(screen.getByTestId('changeAmountUnitButton')); // sats -> fiat, shows the minimum of 1000 sats
    await waitFor(() => expect(screen.getByTestId('BitcoinAmountInput').props.value).toBe(shown));
  };

  it('does not pay a typed fiat amount with sats cached by an earlier screen at another rate', async () => {
    _setPreferredFiatCurrency(FiatUnit.USD);
    _setExchangeRate('BTC_USD', 50000);
    mockBiometrics.enabled.mockResolvedValue(false);
    const requestBolt11 = jest.spyOn(Lnurl.prototype, 'requestBolt11FromLnurlPayService').mockReturnValue(new Promise(() => {})); // stops here

    const first = render(tree());
    await toFiat(first, '0.50');
    _setExchangeRate('BTC_USD', 50500); // the rate ticks while the screen is open: the untouched minimum stays payable
    fireEvent.press(first.getByText(loc.lnd.payButton));
    await waitFor(() => expect(requestBolt11).toHaveBeenLastCalledWith(1000, undefined));
    first.unmount();

    _setExchangeRate('BTC_USD', 25000);
    const second = render(tree());
    await toFiat(second, '0.25');
    fireEvent.changeText(second.getByTestId('BitcoinAmountInput'), '0.50');
    fireEvent.press(second.getByText(loc.lnd.payButton));
    await waitFor(() => expect(requestBolt11).toHaveBeenLastCalledWith(2000, undefined));
  }, 20000);

  it('pays the pre-filled fiat figure typed again after a rate change at the new rate', async () => {
    _setPreferredFiatCurrency(FiatUnit.USD);
    _setExchangeRate('BTC_USD', 50000);
    mockBiometrics.enabled.mockResolvedValue(false);
    const requestBolt11 = jest.spyOn(Lnurl.prototype, 'requestBolt11FromLnurlPayService').mockReturnValue(new Promise(() => {})); // stops here

    const screen = render(tree());
    await toFiat(screen, '0.50');
    _setExchangeRate('BTC_USD', 25000);
    fireEvent.changeText(screen.getByTestId('BitcoinAmountInput'), '0.5');
    fireEvent.changeText(screen.getByTestId('BitcoinAmountInput'), '0.50'); // the line under the input now says 2000 sats
    fireEvent.press(screen.getByText(loc.lnd.payButton));
    await waitFor(() => expect(requestBolt11).toHaveBeenLastCalledWith(2000, undefined));
  }, 20000);
});
