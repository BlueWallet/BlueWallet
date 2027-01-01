import React, { useEffect, useLayoutEffect, useState } from 'react';
import { Image, StyleSheet, TouchableOpacity, View } from 'react-native';
import { StackActions, useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as bitcoin from 'bitcoinjs-lib';
import { isHandset, isIOS26OrHigher } from '../blue_modules/environment';
import { WalletDescriptor } from '../class/wallet-descriptor';
import { WatchOnlyWallet } from '../class/wallets/watch-only-wallet';
import { MultisigHDWallet } from '../class/wallets/multisig-hd-wallet';
import { multisigIdentity, publicHandoffData } from '../helpers/publicHandoffData';
import { TWallet } from '../class/wallets/types';
import HeaderRightButton from '../components/HeaderRightButton';
import { useTheme } from '../components/themes';
import { useStorage } from './context/useStorage';
import loc from '../loc';
import { RootParamList } from '../navigation/RootParamList';
import { Chain } from '../models/bitcoinUnits';

type ViewedWallet = { kind: 'address' | 'xpub'; value?: string };

export function publicWalletImportText(xpub: string, fingerprint?: string, path?: string, scriptType?: string): string {
  if (!/^[xyz]pub/.test(xpub) || !fingerprint || !/^[0-9a-fA-F]{8}$/.test(fingerprint) || !path || !/^m(?:\/[0-9]+['hH]?)+$/.test(path)) {
    return xpub;
  }
  if (scriptType === 'p2tr' || scriptType === 'p2wpkh' || scriptType === 'p2sh(p2wpkh)' || scriptType === 'p2pkh') {
    try {
      return WalletDescriptor.getDescriptor(fingerprint, path.replace(/[hH]/g, "'"), xpub, scriptType);
    } catch (_) {
      return xpub;
    }
  }
  return `[${fingerprint}/${path.slice(2)}]${xpub}`;
}

export function isImportableViewedWallet({ kind, value }: ViewedWallet, wallets: readonly TWallet[]): boolean {
  if (!value) return false;
  try {
    if (kind === 'address') {
      bitcoin.address.toOutputScript(value);
      return !wallets.some(wallet => wallet.chain === Chain.ONCHAIN && wallet.weOwnAddress(value));
    }

    const publicData = publicHandoffData(value);
    if (!publicData) return false;
    if (publicData.includes('Policy:') || publicData.includes('sortedmulti(')) {
      const candidate = new MultisigHDWallet().setSecret(publicData);
      const identity = multisigIdentity(candidate);
      return !wallets.some(wallet => wallet instanceof MultisigHDWallet && multisigIdentity(wallet) === identity);
    }
    const candidate = new WatchOnlyWallet().setSecret(publicData);
    if (!candidate.isHd() || !candidate.valid()) return false;
    const key = WalletDescriptor.normalizeToXpub(candidate.getSecret());
    return !wallets.some(wallet => {
      const walletKey = wallet instanceof WatchOnlyWallet ? wallet.getSecret() : wallet.getXpub?.();
      return typeof walletKey === 'string' && walletKey.length > 0 && WalletDescriptor.normalizeToXpub(walletKey) === key;
    });
  } catch (_) {
    // If ownership cannot be established, avoid offering a duplicate import.
    return false;
  }
}

export default function useImportViewedWallet(kind: ViewedWallet['kind'], value?: string) {
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>();
  const { wallets } = useStorage();
  const theme = useTheme();
  const [canImport, setCanImport] = useState(false);

  useEffect(() => {
    setCanImport(false);
    const task = requestIdleCallback(() => setCanImport(isImportableViewedWallet({ kind, value }, wallets)), { timeout: 500 });
    return () => cancelIdleCallback(task);
  }, [kind, value, wallets]);

  useLayoutEffect(() => {
    const onImport = () => {
      if (!value || !isImportableViewedWallet({ kind, value }, wallets)) return;
      // A fresh import stack cannot retain a draft from an earlier import.
      navigation.dispatch(
        StackActions.push('AddWalletRoot', {
          screen: 'ImportWallet',
          params: { initialImportText: value },
        }),
      );
    };
    const onClose = () => navigation.goBack();
    if (isIOS26OrHigher && isHandset) {
      navigation.setOptions({
        unstable_headerRightItems: () => [
          ...(canImport
            ? [
                {
                  type: 'button' as const,
                  label: loc.wallets.add_import_wallet,
                  icon: { type: 'sfSymbol' as const, name: 'plus' as const },
                  identifier: 'ImportViewedWallet',
                  onPress: onImport,
                },
              ]
            : []),
          {
            type: 'button',
            label: loc._.close,
            icon: { type: 'sfSymbol', name: 'xmark' },
            identifier: 'NavigationCloseButton',
            onPress: onClose,
          },
        ],
      });
    } else {
      navigation.setOptions({
        headerRight: () => (
          <View style={styles.header}>
            {canImport && (
              <HeaderRightButton title={loc.wallets.add_import_wallet} disabled={false} onPress={onImport} testID="ImportViewedWallet" />
            )}
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={loc._.close}
              onPress={onClose}
              testID="NavigationCloseButton"
              style={styles.close}
            >
              <Image source={theme.closeImage} />
            </TouchableOpacity>
          </View>
        ),
      });
    }
  }, [canImport, kind, navigation, theme.closeImage, value, wallets]);
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center' },
  close: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
