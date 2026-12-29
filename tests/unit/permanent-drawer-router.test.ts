import { DrawerActions, DrawerRouter } from '@react-navigation/native';
import { permanentDrawerRouter } from '../../navigation/permanentDrawerRouter';

it('does not consume Back or close the sidebar when its route is focused', () => {
  const router = DrawerRouter({ defaultStatus: 'closed' });
  const overrides = permanentDrawerRouter(router);
  const options = { routeNames: ['Detail'], routeParamList: { Detail: undefined }, routeGetIdList: {} };
  const initial = router.getInitialState(options);
  const open = router.getStateForAction(initial, DrawerActions.openDrawer(), options)!;
  if (open.stale !== false) throw new Error('Expected a complete drawer state');
  expect(open.history).toContainEqual({ type: 'drawer', status: 'open' });
  expect(overrides.getStateForRouteFocus(open, open.routes[0].key)).toBe(open);
  expect(overrides.getStateForAction(open, { type: 'GO_BACK' }, options)).toBeNull();
});
