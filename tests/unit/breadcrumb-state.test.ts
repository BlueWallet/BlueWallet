import { getFocusedRoutePath } from '../../navigation/breadcrumbState';
import type { NavigationState, PartialState } from '@react-navigation/native';

describe('focused navigation breadcrumb path', () => {
  it('includes only focused route names, excluding params and other routes', () => {
    const state: PartialState<NavigationState> = {
      index: 1,
      routes: [
        { name: 'Other', params: { walletID: 'private' } },
        {
          name: 'DrawerRoot',
          params: { secret: 'private' },
          state: { index: 1, routes: [{ name: 'WalletsList' }, { name: 'SendDetails', params: { address: 'private' } }] },
        },
      ],
    };
    expect(getFocusedRoutePath(state)).toEqual(['DrawerRoot', 'SendDetails']);
  });

  it('handles missing and partially restored navigation state', () => {
    expect(getFocusedRoutePath(undefined)).toEqual([]);
    expect(getFocusedRoutePath({ routes: [{ name: 'WalletsList' }] })).toEqual(['WalletsList']);
  });
});
