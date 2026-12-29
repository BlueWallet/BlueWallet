import React from 'react';
import { getWalletListHeaderRightItems } from '../../navigation/helpers/getWalletListHeaderRightItems';
import AddWalletButton from '../../components/AddWalletButton';
import SettingsButton from '../../components/icons/SettingsButton';

jest.mock('../../components/AddWalletButton', () => 'AddWalletButton');
jest.mock('../../components/icons/SettingsButton', () => 'SettingsButton');

it.each([
  [false, false, [AddWalletButton, SettingsButton]],
  [true, false, [SettingsButton]],
  [false, true, [AddWalletButton]],
  [true, true, []],
])('returns the same controls for drawer open %s and desktop %s', (isDrawerOpen, isDesktop, expected) => {
  const items = getWalletListHeaderRightItems({
    isDrawerOpen,
    isDesktop,
    onAddWallet: jest.fn(),
    onSettings: jest.fn(),
    onManageWallets: jest.fn(),
  });
  expect(items.map(item => (item.type === 'custom' && React.isValidElement(item.element) ? item.element.type : undefined))).toEqual(
    expected,
  );
});
