import type { NavigationState, PartialState } from '@react-navigation/native';

export function getFocusedRoutePath(rootState: NavigationState | PartialState<NavigationState> | undefined): string[] {
  const path: string[] = [];
  let state = rootState;
  while (state) {
    const route = state.routes[state.index ?? 0];
    if (!route) break;
    path.push(route.name);
    state = route.state;
  }
  return path;
}
