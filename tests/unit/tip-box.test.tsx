import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import TipBox from '../../components/TipBox';
import loc from '../../loc';

jest.mock('@react-navigation/native', () => ({ useLocale: () => ({ direction: 'ltr' }) }));
jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: {} }) }));

describe('TipBox dismissal', () => {
  it('keeps existing tips non-dismissible unless a dismissal handler is provided', () => {
    const screen = render(<TipBox number="1" title="Check the connection" description="Check Wi-Fi." />);
    expect(screen.getByRole('header', { name: 'Check the connection' })).toBeTruthy();
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('names each close button after its tip and dismisses only the selected tip', () => {
    const dismissNetwork = jest.fn();
    const dismissVPN = jest.fn();
    const screen = render(
      <>
        <TipBox title="Network" description="Check Wi-Fi." onDismiss={dismissNetwork} />
        <TipBox title="VPN" description="Check the VPN." onDismiss={dismissVPN} />
      </>,
    );
    fireEvent.press(screen.getByRole('button', { name: `${loc._.close}: VPN` }));
    expect(dismissVPN).toHaveBeenCalledTimes(1);
    expect(dismissNetwork).not.toHaveBeenCalled();
  });

  it('supports dismissing a tip without a title', () => {
    const onDismiss = jest.fn();
    const screen = render(<TipBox description="Check your connection." onDismiss={onDismiss} />);
    fireEvent.press(screen.getByRole('button', { name: loc._.close }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Check your connection.')).toBeTruthy();
  });
});
