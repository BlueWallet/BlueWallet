import {
  CommonActions,
  createNavigationContainerRef,
  NavigationAction,
  NavigationState,
  PartialState,
  StackActions,
} from '@react-navigation/native';

export const navigationRef = createNavigationContainerRef();

type WalletRoute = { params?: object; state?: NavigationState | PartialState<NavigationState> };

function walletIDFromParams(params: unknown): string | undefined {
  if (!params || typeof params !== 'object') return undefined;
  const { walletID, params: nestedParams } = params as { walletID?: unknown; params?: unknown };
  if (typeof walletID === 'string') return walletID;
  return walletIDFromParams(nestedParams);
}

function walletIDFromState(state: NavigationState | PartialState<NavigationState> | undefined): string | undefined {
  if (!state) return undefined;
  const focusedRoute = state.routes[state.index ?? 0];
  if (focusedRoute?.state) {
    const walletID = walletIDFromState(focusedRoute.state);
    if (walletID) return walletID;
  }
  for (let i = state.index ?? 0; i >= 0; i--) {
    const route = state.routes[i] as WalletRoute;
    // Prefer mounted state to the potentially stale nested navigation params.
    if (i !== (state.index ?? 0) && route.state) {
      const walletID = walletIDFromState(route.state);
      if (walletID) return walletID;
    }
    const params = route.params as { walletID?: unknown } | undefined;
    if (typeof params?.walletID === 'string') return params.walletID;
    if (!route.state) {
      const walletID = walletIDFromParams(route.params);
      if (walletID) return walletID;
    }
  }
  return undefined;
}

export function getCurrentWalletID(): string | undefined {
  if (!navigationRef.isReady()) return undefined;
  const root = navigationRef.getRootState();
  if (!root) return undefined;
  const focused = root.routes[root.index ?? 0];
  if (focused?.name !== 'ScanQRCode') {
    // Preserve the focused navigator's wallet selection for ordinary screens.
    let state: NavigationState | PartialState<NavigationState> = root;
    while (state.routes[state.index ?? 0]?.state) state = state.routes[state.index ?? 0].state!;
    for (let i = state.index ?? 0; i >= 0; i--) {
      const walletID = (state.routes[i]?.params as { walletID?: unknown } | undefined)?.walletID;
      if (typeof walletID === 'string') return walletID;
    }
    return undefined;
  }
  // The root modal covers a prior route whose active child stack still owns the wallet.
  for (let i = (root.index ?? 0) - 1; i >= 0; i--) {
    const route = root.routes[i] as WalletRoute;
    const walletID = walletIDFromState(route.state);
    if (walletID) return walletID;
    const params = route.params as { walletID?: unknown } | undefined;
    if (typeof params?.walletID === 'string') return params.walletID;
    if (!route.state) {
      const nestedWalletID = walletIDFromParams(route.params);
      if (nestedWalletID) return nestedWalletID;
    }
  }
  return undefined;
}

export function dispatch(action: NavigationAction) {
  if (navigationRef.isReady()) {
    navigationRef.current?.dispatch(action);
  }
}

export function reset() {
  if (navigationRef.isReady()) {
    navigationRef.current?.reset({
      index: 0,
      routes: [{ name: 'UnlockWithScreen' }],
    });
  }
}

export function popToTop() {
  if (navigationRef.isReady()) {
    navigationRef.current?.dispatch(StackActions.popToTop());
  }
}

export function pop() {
  if (navigationRef.isReady()) {
    navigationRef.current?.dispatch(StackActions.pop());
  }
}

export function navigateToWalletsList() {
  if (navigationRef.isReady()) {
    navigationRef.dispatch(
      CommonActions.reset({
        index: 0,
        routes: [
          {
            name: 'DrawerRoot',
            state: {
              routes: [
                {
                  name: 'DetailViewStackScreensStack',
                  state: {
                    routes: [{ name: 'WalletsList' }],
                  },
                },
              ],
            },
          },
        ],
      }),
    );
  }
}
