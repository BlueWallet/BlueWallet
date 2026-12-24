import { getDrawerStatusFromState } from '@react-navigation/drawer';
import type { DrawerNavigationState, NavigationState, ParamListBase, PartialState } from '@react-navigation/native';

type NavigationWithParent = {
  getState(): NavigationState;
  getParent(): NavigationWithParent | undefined;
};

/** The drawer is a child of the root stack, including when a modal covers it. */
export const isDrawerOpen = (navigation: NavigationWithParent): boolean => {
  let root = navigation;
  let parent = root.getParent();
  while (parent) {
    root = parent;
    parent = root.getParent();
  }

  const drawerState: NavigationState | PartialState<NavigationState> | undefined = root
    .getState()
    .routes.find(route => route.name === 'DrawerRoot')?.state;

  // Before the drawer has mounted there is no drawer state to inspect.
  if (drawerState?.type !== 'drawer' || !('history' in drawerState) || !drawerState.history) return false;

  return getDrawerStatusFromState(drawerState as DrawerNavigationState<ParamListBase>) === 'open';
};
