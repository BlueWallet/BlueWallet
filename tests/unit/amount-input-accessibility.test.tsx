import React from 'react';
import { render } from '@testing-library/react-native';
import { ThemeProvider } from '@react-navigation/native';
import { AmountInput } from '../../components/AmountInput';
import { BlueDefaultTheme } from '../../components/themes';
import { BitcoinUnit } from '../../models/bitcoinUnits';
import loc from '../../loc';
import * as currency from '../../blue_modules/currency';

it('exposes the displayed amount to accessibility and updates it', () => {
  jest.spyOn(currency, 'isRateOutdated').mockResolvedValue(false);
  const renderAmount = (amount: string) => (
    <ThemeProvider value={BlueDefaultTheme}>
      <AmountInput amount={amount} unit={BitcoinUnit.BTC} onChangeText={jest.fn()} onAmountUnitChange={jest.fn()} />
    </ThemeProvider>
  );
  const screen = render(renderAmount('0.000001'));
  expect(screen.getByRole('button', { name: loc._.enter_amount }).props.accessibilityValue).toEqual({ text: '0.000001' });

  screen.rerender(renderAmount('0.5'));
  expect(screen.getByRole('button', { name: loc._.enter_amount }).props.accessibilityValue).toEqual({ text: '0.5' });
  jest.restoreAllMocks();
});
