import {
  CommonActions,
  createNavigationContainerRef,
  NavigationAction,
  NavigationState,
  PartialState,
  StackActions,
} from '@react-navigation/native';

export const navigationRef = createNavigationContainerRef();

export function getCurrentWalletID(): string | undefined {
  if (!navigationRef.isReady()) return undefined;
  let state: NavigationState | PartialState<NavigationState> | undefined = navigationRef.getRootState();
  let index = state?.index ?? 0;
  // These root sheets sit above the navigator that owns the selected wallet.
  while (index > 0 && ['ScanQRCode', 'ClipboardDetected'].includes(state?.routes[index]?.name ?? '')) index--;
  while (state?.routes[index]?.state) {
    state = state.routes[index].state;
    index = state?.index ?? 0;
  }
  // A picker can cover the route that owns the wallet.
  for (let i = index; i >= 0; i--) {
    const walletID = (state?.routes[i]?.params as { walletID?: unknown } | undefined)?.walletID;
    if (typeof walletID === 'string') return walletID;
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
