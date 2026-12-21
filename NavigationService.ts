import {
  CommonActions,
  createNavigationContainerRef,
  NavigationAction,
  NavigationState,
  PartialState,
  StackActions,
} from '@react-navigation/native';

export const navigationRef = createNavigationContainerRef();

// Android can start the activity, and the app with it, again with the JS runtime alive: the old tree checks this to know it is replaced
export const appStarts = { count: 0 };

export function getCurrentWalletID(): string | undefined {
  if (!navigationRef.isReady()) return undefined;
  let state: NavigationState | PartialState<NavigationState> | undefined = navigationRef.getRootState();
  let index = state?.index ?? 0;
  // The scanner is a root modal above the navigator that owns the wallet.
  if (state?.routes[index]?.name === 'ScanQRCode') index--;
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
