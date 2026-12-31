import { LinkingOptions } from '@react-navigation/native';
import { Linking } from 'react-native';
import { canOpenContinuityURL } from './continuityPreference';
import { getInitialHandoffURL, subscribeToHandoff } from './handoffLinking';
import { Chain } from '../models/bitcoinUnits';
import { RootParamList } from './RootParamList';
import { navigationRef } from '../NavigationService';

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
            params: {
              screen: 'ReceiveDetails',
              params: { walletID, address: '' },
            },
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
    const path = url.split(/[?#]/, 1)[0].replace(/^[a-z][a-z0-9+.-]*:/i, '');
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

let pendingInitialActivity: string | null = null;
let deliverInitialActivity: ((url: string) => void) | undefined;
const withTimeout = <T>(promise: Promise<T>, fallback: T): Promise<T> =>
  Promise.race([promise.catch(() => fallback), new Promise<T>(resolve => setTimeout(() => resolve(fallback), 150))]);

const deferInitialActivity = (url: string) => {
  pendingInitialActivity = url;
  if (deliverInitialActivity) {
    const deliver = deliverInitialActivity;
    setTimeout(() => {
      if (deliverInitialActivity === deliver && pendingInitialActivity === url && navigationRef.isReady()) {
        pendingInitialActivity = null;
        deliver(url);
      }
    }, 0);
  }
};

export const flushPendingInitialActivity = () => {
  if (pendingInitialActivity) deferInitialActivity(pendingInitialActivity);
};

export const linking: LinkingOptions<RootParamList> = {
  prefixes: ['bluewallet://', 'https://bluewallet.io', 'bluewallet-handoff://'],
  async getInitialURL() {
    const nativeURL = Linking.getInitialURL();
    const timedOutURL = Symbol('native URL timed out');
    const url = await withTimeout<string | null | typeof timedOutURL>(nativeURL, timedOutURL);
    if (url === timedOutURL) {
      // React Native's initial URL may resolve after navigation has mounted.
      // Do not lose the activity when that happens.
      nativeURL
        .then(filterContinuityURL)
        .then(late => {
          if (late) deferInitialActivity(late);
        })
        .catch(() => {});
    }
    const pending = url && url !== timedOutURL ? filterContinuityURL(url) : getInitialHandoffURL();
    const timedOut = Symbol('timed out');
    const activity = await withTimeout<string | null | typeof timedOut>(pending, timedOut);
    if (activity === timedOut) {
      // A slow preference lookup must not consume and then discard a cold-start activity.
      pending
        .then(late => {
          if (late) deferInitialActivity(late);
        })
        .catch(() => {});
      return null;
    }
    if (activity?.startsWith('bluewallet-handoff://')) {
      deferInitialActivity(activity);
      return null;
    }
    return activity;
  },
  subscribe(listener) {
    let subscribed = true;
    deliverInitialActivity = listener;
    if (pendingInitialActivity) deferInitialActivity(pendingInitialActivity);
    const urlSubscription = Linking.addEventListener('url', ({ url }) => {
      filterContinuityURL(url).then(filtered => {
        if (!subscribed || !filtered) return;
        if (filtered.startsWith('bluewallet-handoff://') && !navigationRef.isReady()) deferInitialActivity(filtered);
        else listener(filtered);
      });
    });
    const unsubscribeHandoff = subscribeToHandoff(url => {
      if (navigationRef.isReady()) listener(url);
      else deferInitialActivity(url);
    });
    return () => {
      subscribed = false;
      if (deliverInitialActivity === listener) deliverInitialActivity = undefined;
      urlSubscription.remove();
      unsubscribeHandoff();
    };
  },
  config: {
    initialRouteName: 'DrawerRoot',
    screens: {
      AppShortcut: ':selectionMode(send|receive|scan)',
      WalletXpub: 'handoff/xpub',
      DrawerRoot: {
        screens: {
          DetailViewStackScreensStack: {
            // DrawerParamList intentionally avoids NavigatorScreenParams to break
            // its type cycle, so React Navigation cannot infer this nested key.
            initialRouteName: 'WalletsList',
            screens: {
              ManageWallets: 'manage-wallets',
              AddressHistory: 'handoff/address',
              ReceiveDetails: {
                path: 'handoff/receive',
                parse: { isCustom: (value: string) => value === 'true', fromContinuity: (value: string) => value === 'true' },
              },
              TransactionStatus: {
                path: 'handoff/transaction',
                parse: { openExplorer: (value: string) => value === 'true', fromContinuity: (value: string) => value === 'true' },
              },
            },
          } as never,
        },
      },
    },
  },
};
