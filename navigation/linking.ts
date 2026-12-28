import { LinkingOptions } from '@react-navigation/native';
import { Linking } from 'react-native';
import { canOpenContinuityURL } from './continuityPreference';
import { getInitialHandoffURL, subscribeToHandoff } from './handoffLinking';
import { Chain } from '../models/bitcoinUnits';
import { RootParamList } from './RootParamList';

export type ShortcutWalletSelectionMode = 'send' | 'receive' | 'scan';

type ShortcutWallet = {
  chain: Chain;
  allowSend: () => boolean;
  allowReceive: () => boolean;
};

export const isShortcutWalletCompatible = (selectionMode: ShortcutWalletSelectionMode, wallet: ShortcutWallet) => {
  if (selectionMode === 'send') return wallet.chain === Chain.ONCHAIN && wallet.allowSend();
  if (selectionMode === 'receive') return wallet.allowReceive();
  return wallet.allowSend();
};

export const getCompatibleShortcutWallets = <T extends ShortcutWallet>(selectionMode: ShortcutWalletSelectionMode, wallets: readonly T[]) =>
  wallets.filter(wallet => isShortcutWalletCompatible(selectionMode, wallet));

export const getShortcutWalletDestination = (selectionMode: ShortcutWalletSelectionMode, chain: Chain, walletID: string) => {
  if (selectionMode === 'send') {
    return {
      name: 'SendDetailsRoot',
      params: { screen: 'SendDetails', params: { walletID } },
    };
  }

  if (selectionMode === 'receive') {
    return chain === Chain.ONCHAIN
      ? {
          name: 'DrawerRoot',
          params: {
            screen: 'DetailViewStackScreensStack',
            params: { screen: 'ReceiveDetails', params: { walletID, address: '' } },
          },
        }
      : {
          name: 'LNDCreateInvoiceRoot',
          params: { screen: 'LNDCreateInvoice', params: { walletID } },
        };
  }

  return chain === Chain.ONCHAIN
    ? {
        name: 'SendDetailsRoot',
        params: {
          screen: 'SendDetails',
          params: { walletID, openScanner: true },
        },
      }
    : {
        name: 'ScanLNDInvoiceRoot',
        params: {
          screen: 'ScanLNDInvoice',
          params: {
            walletID,
            uri: undefined,
            openScanner: true,
          },
        },
      };
};

// Incoming Android activities arrive as internal URLs. Check the preference on the
// asynchronous navigation path instead of reading SharedPreferences on the UI thread.
export const filterContinuityURL = async (url: string | null): Promise<string | null> => {
  if (!url) return null;
  if (!url.startsWith('bluewallet-handoff://')) {
    // These paths are registered for internal activities, not public deep links.
    // Decode before checking so encoded path separators cannot bypass the guard.
    const path = url.split(/[?#]/, 1)[0];
    try {
      if (
        decodeURIComponent(path)
          .split('/')
          .some(segment => segment.toLowerCase() === 'handoff')
      )
        return null;
    } catch {
      return null;
    }
    return url;
  }
  try {
    return (await canOpenContinuityURL()) ? url : null;
  } catch {
    return null;
  }
};

export const linking: LinkingOptions<RootParamList> = {
  prefixes: ['bluewallet://', 'https://bluewallet.io', 'bluewallet-handoff://'],
  async getInitialURL() {
    const url = await Linking.getInitialURL();
    return url ? await filterContinuityURL(url) : await getInitialHandoffURL();
  },
  subscribe(listener) {
    let subscribed = true;
    const urlSubscription = Linking.addEventListener('url', ({ url }) => {
      filterContinuityURL(url).then(filtered => {
        if (subscribed && filtered) listener(filtered);
      });
    });
    const unsubscribeHandoff = subscribeToHandoff(listener);
    return () => {
      subscribed = false;
      urlSubscription.remove();
      unsubscribeHandoff();
    };
  },
  config: {
    initialRouteName: 'DrawerRoot',
    screens: {
      AppShortcut: ':selectionMode(send|receive|scan)',
      DrawerRoot: {
        screens: {
          DetailViewStackScreensStack: {
            // DrawerParamList intentionally avoids NavigatorScreenParams to break
            // its type cycle, so React Navigation cannot infer this nested key.
            initialRouteName: 'WalletsList',
            screens: {
              ManageWallets: 'manage-wallets',
              ReceiveDetails: { path: 'handoff/receive', parse: { isCustom: (value: string) => value === 'true' } },
              WalletXpub: 'handoff/xpub',
              TransactionStatus: 'handoff/transaction',
            },
          } as never,
        },
      },
    },
  },
};
