import { DeviceEventEmitter } from 'react-native';
import { createElectrumSettingsOptions, createManageWalletsSearchOptions } from '../../navigation/DetailViewScreensStack';
import { MANAGE_WALLETS_SEARCH_EVENT } from '../../screen/wallets/ManageWallets';

jest.mock('../../screen/wallets/ManageWallets', () => ({
  __esModule: true,
  default: () => null,
  MANAGE_WALLETS_SEARCH_EVENT: 'ManageWalletsHeaderSearch',
}));
jest.mock('../../screen/settings/About', () => () => null);
jest.mock('../../screen/settings/ReleaseNotes', () => () => null);
jest.mock('../../blue_modules/environment', () => ({ isHandset: false, isIOS26OrHigher: false, isDesktop: false }));

const theme = { barStyle: 'dark-content', colors: { foregroundColor: '#000', customHeader: '#fff', background: '#fff' } } as any;

describe('detail stack header actions', () => {
  it('forwards search text and focus without changing route parameters', () => {
    const events: unknown[] = [];
    const listener = DeviceEventEmitter.addListener(MANAGE_WALLETS_SEARCH_EVENT, event => events.push(event));
    const options = createManageWalletsSearchOptions('Search');
    options?.onChangeText?.({ nativeEvent: { text: 'wallet' } } as any);
    options?.onFocus?.({} as any);
    options?.onCancelButtonPress?.({} as any);
    options?.onBlur?.({} as any);
    expect(events).toEqual([
      { type: 'text', text: 'wallet' },
      { type: 'focus', focused: true },
      { type: 'text', text: '' },
      { type: 'focus', focused: false },
    ]);
    listener.remove();
  });

  it('routes a selected Electrum action back to the screen', () => {
    const setParams = jest.fn();
    const navigation = { getState: () => ({ index: 1 }), setParams };
    const route = { params: { headerActions: [{ id: 'server', text: 'Server' }] } };
    const options = createElectrumSettingsOptions(theme, false)({ navigation: navigation as any, route: route as any });
    const item = options.unstable_headerRightItems?.({} as any)[0];
    expect(item?.type).toBe('menu');
    if (item?.type === 'menu') {
      const action = item.menu.items[0];
      if (action.type === 'action') action.onPress();
    }
    expect(setParams).toHaveBeenCalledWith({ headerSelection: 'server' });
    const disabled = createElectrumSettingsOptions(theme, true)({ navigation: navigation as any, route: route as any });
    expect(disabled.unstable_headerRightItems).toBeUndefined();
  });
});
