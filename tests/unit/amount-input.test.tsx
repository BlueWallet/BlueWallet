import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { ThemeProvider } from '@react-navigation/native';

import { _setExchangeRate, _setPreferredFiatCurrency, _setSkipUpdateExchangeRate } from '../../blue_modules/currency';
import { AmountInput, getCachedSatoshis } from '../../components/AmountInput';
import { BlueDefaultTheme } from '../../components/themes';
import { BitcoinUnit } from '../../models/bitcoinUnits';
import { FiatUnit } from '../../models/fiatUnit';

describe('AmountInput', () => {
  it('forgets the sats cached for a fiat amount once the rate or the currency changes', async () => {
    _setSkipUpdateExchangeRate();
    _setPreferredFiatCurrency(FiatUnit.USD);
    _setExchangeRate('BTC_USD', 50000);

    const onChangeText = jest.fn();
    const tree = (amount: string, unit: BitcoinUnit) => (
      <ThemeProvider value={BlueDefaultTheme}>
        <AmountInput amount={amount} unit={unit} onChangeText={onChangeText} onAmountUnitChange={() => {}} />
      </ThemeProvider>
    );
    const screen = render(tree('123456', BitcoinUnit.SATS));
    await act(async () => {}); // lets the rate check on mount finish
    fireEvent.press(screen.getByTestId('changeAmountUnitButton')); // sats -> fiat, which caches the exact sats
    expect(onChangeText).toHaveBeenCalledWith('61.73');
    expect(getCachedSatoshis('61.73')).toBe('123456'); // 61.73 USD alone would give 123460 sats

    _setExchangeRate('BTC_USD', 100000);
    expect(getCachedSatoshis('61.73')).toBeUndefined();
    screen.rerender(tree('61.73', BitcoinUnit.LOCAL_CURRENCY));
    fireEvent.press(screen.getByTestId('changeAmountUnitButton')); // fiat -> btc at the new rate
    expect(onChangeText).toHaveBeenLastCalledWith('0.0006173');

    _setExchangeRate('BTC_USD', 50000);
    expect(getCachedSatoshis('61.73')).toBe('123456');
    _setExchangeRate('BTC_EUR', 40000);
    _setPreferredFiatCurrency(FiatUnit.EUR);
    expect(getCachedSatoshis('61.73')).toBeUndefined();
  });
});
