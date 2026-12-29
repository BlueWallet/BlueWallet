import type { NavigationState, PartialState } from '@react-navigation/native';
/* eslint-disable @typescript-eslint/no-use-before-define */

type State = NavigationState | PartialState<NavigationState>;

// These screens inherit the wallet from the route they cover when they have no wallet parameter.
const inheritedWalletRoutes = new Set([
  'ReceiveCustomAmount',
  'ReceiveMoreOptions',
  'ReceiveAddressLabel',
  'SendDetailsRoot',
  'AztecoRedeemRoot',
  'ScanLNDInvoiceRoot',
  'LNDCreateInvoiceRoot',
  'ScanQRCode',
]);

export function activeWalletID(state: State | undefined): string | undefined {
  if (!state?.routes.length) return undefined;
  const index = state.index ?? 0;
  const route = state.routes[index];
  if (!route) return undefined;
  const walletID = routeWalletID(route);
  if (walletID !== undefined) return walletID;
  if (!inheritedWalletRoutes.has(route.name)) return undefined;
  for (let previous = index - 1; previous >= 0; previous--) {
    const candidate = routeWalletID(state.routes[previous]);
    if (candidate !== undefined) return candidate;
  }
  return undefined;
}

function routeWalletID(route: State['routes'][number]): string | undefined {
  const params = route.params as { walletID?: unknown; fromWalletID?: unknown; selectedWalletID?: unknown } | undefined;
  const walletID = params?.walletID ?? params?.fromWalletID ?? params?.selectedWalletID;
  const childWalletID = activeWalletID(route.state);
  if (childWalletID !== undefined) return childWalletID;
  if (typeof walletID === 'string') return walletID;
  return undefined;
}
