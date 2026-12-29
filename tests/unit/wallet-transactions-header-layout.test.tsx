import React from 'react';
import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import getWalletTransactionsOptions from '../../navigation/helpers/getWalletTransactionsOptions';

jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: { foregroundColor: '#000' } }) }));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 1024, height: 768, scale: 1, fontScale: 1 }),
}));

it.each([false, true])('reserves space for the drawer toggle when available: %s', canToggleDrawer => {
  const options = getWalletTransactionsOptions({
    route: { key: 'wallet', name: 'WalletTransactions', params: { walletID: 'a', headerWalletLabel: 'My wallet', headerIsScrolled: true } },
    screenWidth: 1024,
    canToggleDrawer,
    headerTintColor: '#000',
    dark: false,
  });
  const HeaderTitle = options.headerTitle as React.ComponentType;
  render(<HeaderTitle />);
  const titleArea = screen.getByTestId('WalletTransactionsTitleArea');
  expect(StyleSheet.flatten(titleArea?.props.style)).toEqual(expect.objectContaining({ left: canToggleDrawer ? 96 : 40, right: 96 }));
});
