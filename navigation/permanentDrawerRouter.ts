import type { DrawerNavigationState, NavigationAction, ParamListBase, Router } from '@react-navigation/native';

/** A permanent sidebar must not consume Back or close when its only route is focused. */
export const permanentDrawerRouter = <State extends DrawerNavigationState<ParamListBase>, Action extends NavigationAction>(
  router: Router<State, Action>,
) => ({
  getStateForRouteFocus: (state: State, key: string) =>
    state.routes[state.index]?.key === key ? state : router.getStateForRouteFocus(state, key),
  getStateForAction: (...args: Parameters<typeof router.getStateForAction>) => {
    const [state, action] = args;
    if (action.type === 'GO_BACK' && state.routes.length === 1) return null;
    return router.getStateForAction(...args);
  },
});
