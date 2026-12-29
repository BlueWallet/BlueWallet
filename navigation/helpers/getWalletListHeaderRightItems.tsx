import React from 'react';
import type { NativeStackHeaderItem } from '@react-navigation/native-stack';
import AddWalletButton from '../../components/AddWalletButton';
import SettingsButton from '../../components/icons/SettingsButton';

type WalletListHeaderRightItemsOptions = {
  isDrawerOpen: boolean;
  isDesktop: boolean;
  onAddWallet: () => void;
  onSettings: () => void;
  onManageWallets: () => void;
};

export const getWalletListHeaderRightItems = ({
  isDrawerOpen,
  isDesktop,
  onAddWallet,
  onSettings,
  onManageWallets,
}: WalletListHeaderRightItemsOptions): NativeStackHeaderItem[] => {
  const items: NativeStackHeaderItem[] = [];
  if (!isDrawerOpen) {
    items.push({ type: 'custom', element: <AddWalletButton onPress={onAddWallet} />, hidesSharedBackground: true });
  }
  if (!isDesktop) {
    items.push({
      type: 'custom',
      element: <SettingsButton onPress={onSettings} onManageWalletPress={onManageWallets} />,
      hidesSharedBackground: true,
    });
  }
  return items;
};
