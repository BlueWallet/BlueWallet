import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import { ThemeProvider } from '@react-navigation/native';
import LNDCreateInvoice from '../../screen/lnd/lndCreateInvoice';
import { BlueDefaultTheme } from '../../components/themes';
import Lnurl from '../../class/lnurl';
import { LightningCustodianWallet } from '../../class/wallets/lightning-custodian-wallet';
import { BitcoinUnit } from '../../models/bitcoinUnits';
import { FiatUnit } from '../../models/fiatUnit';
import { _setExchangeRate, _setPreferredFiatCurrency, _setSkipUpdateExchangeRate } from '../../blue_modules/currency';
import loc from '../../loc';

_setSkipUpdateExchangeRate();

const wallet = new LightningCustodianWallet();
wallet.setUserHasSavedExport(true);
wallet.setPreferredBalanceUnit(BitcoinUnit.LOCAL_CURRENCY);

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ setParams: () => {}, navigate: () => {}, goBack: () => {} }),
    useRoute: () => ({ params: { walletID: wallet.getID(), uri: 'lnurl1withdraw' }, name: 'LNDCreateInvoice' }),
    useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
    useLocale: () => ({ direction: 'ltr' }),
  };
});
jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({ wallets: [wallet], saveToDisk: async () => {} }),
}));
jest.mock('../../components/DismissKeyboardInputAccessory', () => ({
  DismissKeyboardInputAccessory: () => null,
  DismissKeyboardInputAccessoryViewID: 'DismissKeyboardInputAccessoryViewID',
}));
jest.mock('../../components/Alert', () => () => {});

describe('LNDCreateInvoice', () => {
  afterEach(() => jest.restoreAllMocks());

  it('withdraws the exact sats of a fixed LNURL-withdraw shown in fiat, whatever the rate does meanwhile', async () => {
    _setPreferredFiatCurrency(FiatUnit.USD);
    _setExchangeRate('BTC_USD', 50000);
    jest.spyOn(Lnurl, 'getUrlFromLnurl').mockReturnValue('https://withdraw.example/w');
    const withdraw = { tag: 'withdrawRequest', k1: 'k1', callback: 'https://withdraw.example/cb', defaultDescription: 'faucet' };
    jest.spyOn(global, 'fetch').mockResolvedValue({
      status: 200,
      json: async () => ({ ...withdraw, minWithdrawable: 100000000, maxWithdrawable: 100000000 }),
    } as Response);
    const addInvoice = jest.spyOn(wallet, 'addInvoice').mockReturnValue(new Promise(() => {})); // stops here

    const screen = render(
      <ThemeProvider value={BlueDefaultTheme}>
        <LNDCreateInvoice />
      </ThemeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('BitcoinAmountInput').props.value).toBe('50'), { timeout: 5000 });

    _setExchangeRate('BTC_USD', 50100); // by now 50 USD are 99800 sats, which the service would refuse
    fireEvent.press(screen.getByText(loc.send.details_create));
    await waitFor(() => expect(addInvoice).toHaveBeenCalledWith(100000, 'faucet'));
  }, 20000);
});
