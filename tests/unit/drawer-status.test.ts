import { isDrawerOpen } from '../../navigation/drawerStatus';

jest.mock('react-native-drawer-layout', () => ({ Drawer: () => null }));

const navigationFor = (drawerState?: object) => {
  const root = {
    getParent: () => undefined,
    getState: () => ({
      index: 1,
      routes: [{ name: 'DrawerRoot', state: drawerState }, { name: 'AddWalletRoot' }],
    }),
  };
  return { getParent: () => root, getState: () => ({}) } as unknown as Parameters<typeof isDrawerOpen>[0];
};

describe('drawer status for shared screen options', () => {
  it('reads the open and closed drawer behind a root modal', () => {
    expect(isDrawerOpen(navigationFor({ type: 'drawer', history: [{ type: 'drawer', status: 'open' }] }))).toBe(true);
    expect(isDrawerOpen(navigationFor({ type: 'drawer', history: [] }))).toBe(false);
  });

  it('respects the drawer default and explicit changes to it', () => {
    expect(isDrawerOpen(navigationFor({ type: 'drawer', default: 'open', history: [] }))).toBe(true);
    expect(isDrawerOpen(navigationFor({ type: 'drawer', default: 'open', history: [{ type: 'drawer', status: 'closed' }] }))).toBe(false);
  });

  it('treats an unmounted or incomplete drawer as closed', () => {
    expect(isDrawerOpen(navigationFor())).toBe(false);
    expect(isDrawerOpen(navigationFor({ type: 'drawer' }))).toBe(false);
  });
});
