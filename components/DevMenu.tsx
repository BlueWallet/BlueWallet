import React, { useCallback, useEffect, useReducer, useRef } from 'react';
import { DevSettings, Alert, Platform, AlertButton, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useStorage } from '../hooks/context/useStorage';
import { HDSegwitBech32Wallet } from '../class/wallets/hd-segwit-bech32-wallet';
import { WatchOnlyWallet } from '../class/wallets/watch-only-wallet';
import Clipboard from '@react-native-clipboard/clipboard';
import { TWallet } from '../class/wallets/types';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SettingsFootnote, SettingsListItem, SettingsScrollView, SettingsSection, settingsCardContent } from './SettingsSection';
import { useTheme } from './themes';

const screenDevMenus = new Map<string, () => void>();
const screenDevMenuListeners = new Set<() => void>();
const notifyScreenDevMenus = () => screenDevMenuListeners.forEach(listener => listener());

// Screen tools live in the grouped menu rather than registering extra native
// entries. Handlers are released on blur, so inactive screens cannot be changed.
export const registerScreenDevMenu = (title: string, handler: () => void) => {
  if (!__DEV__) return () => {};
  screenDevMenus.set(title, handler);
  notifyScreenDevMenus();
  return () => {
    if (screenDevMenus.get(title) === handler) {
      screenDevMenus.delete(title);
      notifyScreenDevMenus();
    }
  };
};

type DevMenuItem = {
  id: string;
  title: string;
  children?: DevMenuItem[];
  action?: () => void | Promise<void>;
  destructive?: boolean;
};
type DevMenuState = { visible: boolean; path: string[]; revision: number };
type DevMenuAction = { type: 'open' | 'close' | 'back' | 'refresh' } | { type: 'push'; id: string };
const devMenuReducer = (state: DevMenuState, action: DevMenuAction): DevMenuState => {
  switch (action.type) {
    case 'open':
      return { ...state, visible: true, path: [] };
    case 'close':
      return { ...state, visible: false, path: [] };
    case 'back':
      return { ...state, path: state.path.slice(0, -1) };
    case 'push':
      return { ...state, path: [...state.path, action.id] };
    case 'refresh':
      return { ...state, revision: state.revision + 1 };
  }
};

const getRandomLabelFromSecret = (secret: string): string => {
  const words = secret.split(' ');
  const firstWord = words[0];
  const lastWord = words[words.length - 1];
  return `[Developer] ${firstWord} ${lastWord}`;
};

const showAlertWithWalletOptions = (
  wallets: TWallet[],
  title: string,
  message: string,
  onWalletSelected: (wallet: TWallet) => void,
  filterFn?: (wallet: TWallet) => boolean,
) => {
  const filteredWallets = filterFn ? wallets.filter(filterFn) : wallets;

  const showWallet = (index: number) => {
    if (index >= filteredWallets.length) return;
    const wallet = filteredWallets[index];

    if (Platform.OS === 'android') {
      // Android: Use a limited number of buttons since the alert dialog has a limit
      Alert.alert(
        `${title}: ${wallet.getLabel()}`,
        `${message}\n\nSelected Wallet: ${wallet.getLabel()}\n\nWould you like to select this wallet or see the next one?`,
        [
          {
            text: 'Select This Wallet',
            onPress: () => onWalletSelected(wallet),
          },
          {
            text: 'Show Next Wallet',
            onPress: () => showWallet(index + 1),
          },
          {
            text: 'Cancel',
            style: 'cancel',
          },
        ],
        { cancelable: true },
      );
    } else {
      const options: AlertButton[] = filteredWallets.map(w => ({
        text: w.getLabel(),
        onPress: () => onWalletSelected(w),
      }));

      options.push({
        text: 'Cancel',
        style: 'cancel',
      });

      Alert.alert(title, message, options, { cancelable: true });
    }
  };

  if (filteredWallets.length > 0) {
    showWallet(0);
  } else {
    Alert.alert('No wallets available');
  }
};

const DevMenu: React.FC = () => {
  const { wallets, addWallet } = useStorage();
  const { colors } = useTheme();
  const [state, dispatch] = useReducer(devMenuReducer, { visible: false, path: [], revision: 0 });
  const pendingAction = useRef<DevMenuItem['action']>(undefined);
  const finishDismissal = useCallback(() => {
    const action = pendingAction.current;
    pendingAction.current = undefined;
    if (action)
      Promise.resolve()
        .then(action)
        .catch(error => Alert.alert('Developer Action Failed', String(error)));
  }, []);

  useEffect(() => {
    if (!__DEV__) return;
    DevSettings.addMenuItem('BlueWallet Developer Tools', () => dispatch({ type: 'open' }));
    const refresh = () => dispatch({ type: 'refresh' });
    screenDevMenuListeners.add(refresh);
    return () => {
      screenDevMenuListeners.delete(refresh);
      pendingAction.current = undefined;
    };
  }, []);

  const copyWalletValue = (kind: 'secret' | 'id' | 'xpub') => {
    const titles = { secret: 'Copy Wallet Secret', id: 'Copy Wallet ID', xpub: 'Copy Wallet Xpub' };
    showAlertWithWalletOptions(
      wallets,
      titles[kind],
      'Select the wallet to copy from',
      wallet => {
        const value = kind === 'secret' ? wallet.getSecret() : kind === 'id' ? wallet.getID() : wallet.getXpub();
        if (!value) {
          Alert.alert('This wallet does not have the selected value.');
          return;
        }
        Clipboard.setString(value);
        Alert.alert('Copied to clipboard');
      },
      kind === 'xpub' ? wallet => typeof wallet.getXpub === 'function' : undefined,
    );
  };

  const items: DevMenuItem[] = [
    {
      id: 'wallets',
      title: 'Wallets',
      children: [
        {
          id: 'add-wallet',
          title: 'Add New Wallet',
          action: async () => {
            const wallet = new HDSegwitBech32Wallet();
            await wallet.generate();
            const label = getRandomLabelFromSecret(wallet.getSecret());
            wallet.setLabel(label);
            addWallet(wallet);
            Clipboard.setString(wallet.getSecret());
            Alert.alert('New Wallet created!', `Wallet secret copied to clipboard.\nLabel: ${label}`);
          },
        },
        {
          id: 'copy',
          title: 'Copy',
          children: [
            { id: 'copy-secret', title: 'Wallet Secret', action: () => copyWalletValue('secret') },
            { id: 'copy-id', title: 'Wallet ID', action: () => copyWalletValue('id') },
            { id: 'copy-xpub', title: 'Wallet Xpub', action: () => copyWalletValue('xpub') },
          ],
        },
        {
          id: 'maintenance',
          title: 'Maintenance',
          children: [
            {
              id: 'purge-transactions',
              title: 'Purge Wallet Transactions',
              destructive: true,
              action: () => {
                showAlertWithWalletOptions(wallets, 'Purge Wallet Transactions', 'Select the wallet to purge transactions', wallet => {
                  if (wallet.type === HDSegwitBech32Wallet.type) {
                    wallet._txs_by_external_index = {};
                    wallet._txs_by_internal_index = {};
                  }
                  if (wallet.type === WatchOnlyWallet.type && wallet._hdWalletInstance) {
                    wallet._hdWalletInstance._txs_by_external_index = {};
                    wallet._hdWalletInstance._txs_by_internal_index = {};
                  }
                  Alert.alert('Transactions purged successfully!');
                });
              },
            },
          ],
        },
      ],
    },
    {
      id: 'screens',
      title: 'Screens',
      children: Array.from(screenDevMenus, ([title, handler]) => ({
        id: title,
        title,
        action: () => {
          if (screenDevMenus.get(title) === handler) handler();
        },
      })),
    },
    { id: 'app', title: 'App', children: [{ id: 'reload', title: 'Reload App', action: () => DevSettings.reload() }] },
  ];
  let currentItems = items;
  let title = 'Developer Tools';
  for (const id of state.path) {
    const parent = currentItems.find(item => item.id === id);
    if (!parent?.children) break;
    title = parent.title;
    currentItems = parent.children;
  }
  const close = () => dispatch({ type: 'close' });
  const back = () => dispatch({ type: state.path.length ? 'back' : 'close' });
  const select = (item: DevMenuItem) => {
    if (item.children) {
      dispatch({ type: 'push', id: item.id });
      return;
    }
    pendingAction.current = item.action;
    close();
    // iOS waits for onDismiss so a screen tool can safely present its own sheet.
    if (Platform.OS !== 'ios') requestAnimationFrame(finishDismissal);
  };

  if (!__DEV__) return null;
  return (
    <Modal
      visible={state.visible}
      animationType="none"
      presentationStyle="pageSheet"
      onRequestClose={back}
      onDismiss={finishDismissal}
      testID="BlueWalletDevMenu"
    >
      <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]} onAccessibilityEscape={back}>
        <View style={styles.header}>
          {state.path.length ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={() => dispatch({ type: 'back' })}
              style={styles.headerButton}
              testID="DevMenuBack"
            >
              <Text style={{ color: colors.primary }}>Back</Text>
            </Pressable>
          ) : (
            <View style={styles.headerButton} />
          )}
          <Text accessibilityRole="header" style={[styles.title, { color: colors.foregroundColor }]}>
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close developer tools"
            onPress={close}
            style={styles.headerButton}
            testID="DevMenuClose"
          >
            <Text style={{ color: colors.primary }}>Close</Text>
          </Pressable>
        </View>
        <SettingsScrollView testID="DevMenuOptions">
          {currentItems.length ? (
            <SettingsSection>
              {currentItems.map(item => (
                <SettingsListItem
                  key={item.id}
                  title={item.title}
                  testID={`DevMenu-${item.id}`}
                  chevron={Boolean(item.children)}
                  titleStyle={item.destructive ? { color: colors.redText } : undefined}
                  onPress={() => select(item)}
                />
              ))}
            </SettingsSection>
          ) : (
            <SettingsFootnote style={settingsCardContent}>Open a supported screen to access its UI controls.</SettingsFootnote>
          )}
        </SettingsScrollView>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 52 },
  headerButton: { minWidth: 52, minHeight: 44, justifyContent: 'center' },
  title: { flex: 1, fontSize: 20, fontWeight: '600', textAlign: 'center' },
});

export default DevMenu;
