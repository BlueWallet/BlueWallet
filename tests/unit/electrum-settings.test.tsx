import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Platform, TextInput, View } from 'react-native';
import * as ReactNative from 'react-native';
import DefaultPreference from 'react-native-default-preference';
import * as BlueElectrum from '../../blue_modules/BlueElectrum';
import NativeLocalNetworkPermission from '../../codegen/NativeLocalNetworkPermission';
import AddElectrumServer, { addElectrumServerReducer, initialAddElectrumServerState } from '../../screen/settings/AddElectrumServer';
import ElectrumSettings, { electrumSettingsReducer, initialElectrumSettingsState } from '../../screen/settings/ElectrumSettings';
import { GROUP_IO_BLUEWALLET } from '../../blue_modules/currency';
import loc from '../../loc';
import useScreenMenuActions from '../../hooks/useScreenMenuActions';
import ActionSheet from '../../screen/ActionSheet';
import { registerScreenDevMenu } from '../../components/DevMenu';

const navigation = { setParams: jest.fn(), navigate: jest.fn(), goBack: jest.fn(), dispatch: jest.fn(), setOptions: jest.fn() };
let routeParams: Record<string, unknown> = {};
let mockIsElectrumDisabled = false;
const mockSetIsElectrumDisabled = jest.fn((disabled: boolean) => {
  mockIsElectrumDisabled = disabled;
});
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => navigation,
  useRoute: () => ({ params: routeParams }),
  useLocale: () => ({ direction: 'ltr' }),
  usePreventRemove: jest.fn(),
  useFocusEffect: (effect: () => (() => void) | undefined) => require('react').useEffect(effect, [effect]),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0, top: 0, left: 0, right: 0 }) }));
jest.mock('../../hooks/useScreenMenuActions', () => jest.fn());
jest.mock('../../components/DevMenu', () => ({ registerScreenDevMenu: jest.fn(() => jest.fn()) }));
jest.mock('../../hooks/context/useSettings', () => ({
  useSettings: () => ({
    isElectrumDisabled: mockIsElectrumDisabled,
    isHandOffUseEnabled: false,
    setIsElectrumDisabled: mockSetIsElectrumDisabled,
  }),
}));
jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock('../../blue_modules/currency', () => ({ GROUP_IO_BLUEWALLET: 'electrum-settings-tests' }));
jest.mock('../../blue_modules/BlueElectrum', () => ({
  ELECTRUM_HOST: 'host',
  ELECTRUM_TCP_PORT: 'tcp',
  ELECTRUM_SSL_PORT: 'ssl',
  ELECTRUM_SERVER_HISTORY: 'history',
  suggestedServers: [{ host: 'suggested.example', ssl: 50002 }],
  suppressNetworkErrorAlerts: jest.fn(() => jest.fn()),
  getPreferredServer: jest.fn(async () => undefined),
  getConfig: jest.fn(async () => ({ connected: 0 })),
  subscribeConnectionState: jest.fn(() => jest.fn()),
  getConnectionState: jest.fn(() => 'disconnected'),
  getServerBanner: jest.fn(async () => ''),
  validateConnection: jest.fn(async () => ({ success: true })),
  isDisabled: jest.fn(async () => false),
  setDisabled: jest.fn(async () => undefined),
  forceDisconnect: jest.fn(),
  ensureConnected: jest.fn(async () => true),
  presentResetToDefaultsAlert: jest.fn(),
  connectToRandomSuggestedServer: jest.fn(async () => true),
}));
jest.mock('../../codegen/NativeLocalNetworkPermission', () => ({
  __esModule: true,
  default: { requestLocalNetworkAccess: jest.fn(async () => true) },
}));
jest.mock('../../blue_modules/hapticFeedback', () => ({
  __esModule: true,
  default: jest.fn(),
  HapticFeedbackTypes: {},
  triggerSelectionHapticFeedback: jest.fn(),
}));
jest.mock('../../components/AddressInput', () => ({
  __esModule: true,
  default: (props: any) => <TextInput {...props} value={props.address} ref={props.inputRef} />,
}));
jest.mock('../../components/SegmentedControl', () => 'SegmentedControl');
jest.mock('../../components/DismissKeyboardInputAccessory', () => ({
  DismissKeyboardInputAccessory: () => null,
  DismissKeyboardInputAccessoryViewID: 'accessory',
}));
jest.mock('../../components/HandOffComponent', () => 'HandOffComponent');
jest.mock('../../components/TooltipMenu', () => ({ __esModule: true, default: ({ children }: any) => <View>{children}</View> }));
jest.mock('react-native-gesture-handler', () => ({ Swipeable: ({ children }: any) => <View>{children}</View> }));
jest.mock('../../components/headerMenuOptions', () => ({ createEllipsisHeaderMenuOptions: () => ({}) }));
jest.mock('../../screen/ActionSheet', () => ({ __esModule: true, default: { showActionSheetWithOptions: jest.fn() } }));
jest.mock('../../components/SettingsSection', () => ({
  SettingsSection: ({ children, ...props }: any) => (
    <View {...props} testID={`section-${props.title}`}>
      {children}
    </View>
  ),
  SettingsFootnote: 'Text',
  SettingsScrollView: ({ children, ...props }: any) => <View {...props}>{children}</View>,
  SettingsListItem: (props: any) => <View {...props} testID={props.switch?.testID ?? props.testID} />,
}));

describe('Electrum settings state transitions', () => {
  it('keeps SSL selected when clearing and replacing the port', () => {
    let state = addElectrumServerReducer(initialAddElectrumServerState, { type: 'portChanged', text: '50002' });
    state = addElectrumServerReducer(state, { type: 'portChanged', text: '' });
    state = addElectrumServerReducer(state, { type: 'portChanged', text: '50001' });
    expect(state).toMatchObject({ portText: '50001', useSsl: true });
  });

  it('preserves invalid port text for correction instead of silently coercing it', () => {
    const state = addElectrumServerReducer(initialAddElectrumServerState, { type: 'portChanged', text: '5e3' });
    expect(state.portText).toBe('5e3');
  });

  it('protects the endpoint being validated from edits and keeps the form dirty until saved', () => {
    let state = addElectrumServerReducer(initialAddElectrumServerState, {
      type: 'applyServer',
      server: { host: 'test.example', ssl: 50002 },
    });
    state = addElectrumServerReducer(state, { type: 'validationStarted' });
    expect(addElectrumServerReducer(state, { type: 'hostChanged', text: 'different.example' })).toBe(state);
    expect(addElectrumServerReducer(state, { type: 'protocolChanged', useSsl: false })).toBe(state);
    expect(state.didSave).toBe(false);
    expect(addElectrumServerReducer(state, { type: 'saved' })).toMatchObject({ didSave: true, isValidating: false });
  });

  it('expands suggestions and clears both favorite transports atomically when removing a favorite', () => {
    const state = electrumSettingsReducer(
      { ...initialElectrumSettingsState, host: 'test.example', sslPort: 50002, isSuggestedExpanded: false, showSuggestedServers: false },
      { type: 'favoriteRemoved', history: [] },
    );
    expect(state).toMatchObject({ host: '', port: undefined, sslPort: undefined, isSuggestedExpanded: true, showSuggestedServers: true });
  });

  it('never collapses suggestions after reloading without a favorite', () => {
    const state = electrumSettingsReducer(
      { ...initialElectrumSettingsState, isSuggestedExpanded: false },
      { type: 'loaded', history: [], config: {}, showSuggested: true },
    );
    expect(state.isSuggestedExpanded).toBe(true);
  });
});

describe('Add Electrum Server behavior', () => {
  afterEach(() => jest.restoreAllMocks());
  beforeEach(async () => {
    jest.clearAllMocks();
    routeParams = {};
    await DefaultPreference.setName(GROUP_IO_BLUEWALLET);
    await DefaultPreference.clear(BlueElectrum.ELECTRUM_SERVER_HISTORY);
    jest.mocked(BlueElectrum.validateConnection).mockResolvedValue({ success: true });
    jest.mocked(BlueElectrum.getPreferredServer).mockResolvedValue(undefined);
    jest.mocked(BlueElectrum.isDisabled).mockResolvedValue(false);
  });

  async function openForm(server?: { host: string; ssl?: number; tcp?: number }) {
    routeParams = server ? { server } : {};
    const screen = render(<AddElectrumServer />);
    await waitFor(() => expect(screen.getByTestId('HostInput').props.editable).toBe(true));
    return screen;
  }

  function confirm() {
    const params = navigation.setParams.mock.calls.at(-1)?.[0];
    expect(navigation.setOptions).not.toHaveBeenCalled();
    expect(params.unstable_headerRightItems()[0].disabled).toBe(false);
    act(() => {
      params.unstable_headerRightItems()[0].onPress();
    });
  }

  it('does not allow setting a favorite without a complete valid endpoint', async () => {
    const screen = await openForm();
    expect(screen.getByTestId('SetServerAsFavoriteSwitch').props.switch.disabled).toBe(true);
    fireEvent.changeText(screen.getByTestId('HostInput'), 'example.com');
    fireEvent.changeText(screen.getByTestId('PortInput'), '50001');
    expect(screen.getByTestId('SetServerAsFavoriteSwitch').props.switch.disabled).toBe(false);
    fireEvent.changeText(screen.getByTestId('PortInput'), '70000');
    expect(screen.getByTestId('SetServerAsFavoriteSwitch').props.switch.disabled).toBe(true);
  });

  it('normalizes duplicate history and prevents saving a server that already exists', async () => {
    await DefaultPreference.set(BlueElectrum.ELECTRUM_SERVER_HISTORY, JSON.stringify([{ host: 'EXAMPLE.COM', tcp: 50001 }, null]));
    const screen = await openForm({ host: 'example.com', tcp: 50001 });
    const params = navigation.setParams.mock.calls.at(-1)?.[0];
    expect(params.unstable_headerRightItems()[0].disabled).toBe(true);
    expect(BlueElectrum.validateConnection).not.toHaveBeenCalled();
    expect(screen.queryByText(loc.settings.electrum_network_tip_title)).toBeNull();
  });

  it('dismisses after saving even while the main connection is still reconnecting', async () => {
    jest.mocked(BlueElectrum.ensureConnected).mockReturnValueOnce(new Promise(() => {}));
    await openForm({ host: 'example.com', tcp: 50001 });
    confirm();
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalledTimes(1));
    expect(await DefaultPreference.get(BlueElectrum.ELECTRUM_HOST)).toBe('example.com');
    expect(JSON.parse(String(await DefaultPreference.get(BlueElectrum.ELECTRUM_SERVER_HISTORY)))).toEqual([
      { host: 'example.com', tcp: 50001 },
    ]);
  });

  it('requests local network permission before contacting a local server', async () => {
    await openForm({ host: 'umbrel.local', tcp: 50001 });
    confirm();
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(jest.mocked(NativeLocalNetworkPermission!.requestLocalNetworkAccess).mock.invocationCallOrder[0]).toBeLessThan(
      jest.mocked(BlueElectrum.validateConnection).mock.invocationCallOrder[0],
    );
  });

  it('does not contact a local server when Apple local network access is denied', async () => {
    jest.mocked(NativeLocalNetworkPermission!.requestLocalNetworkAccess).mockResolvedValueOnce(false);
    const screen = await openForm({ host: 'umbrel.local', tcp: 50001 });
    confirm();
    await waitFor(() => expect(screen.getByTestId('HostInput').props.editable).toBe(true));
    expect(BlueElectrum.validateConnection).not.toHaveBeenCalled();
    expect(navigation.goBack).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Open Settings' })).toBeTruthy();
  });

  it('does not use Apple local network permission when saving on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await openForm({ host: 'umbrel.local', tcp: 50001 });
    confirm();
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(NativeLocalNetworkPermission!.requestLocalNetworkAccess).not.toHaveBeenCalled();
    expect(BlueElectrum.validateConnection).toHaveBeenCalledWith('umbrel.local', 50001, undefined);
  });

  it('preserves offline mode when setting a favorite', async () => {
    jest.mocked(BlueElectrum.isDisabled).mockResolvedValueOnce(true);
    await openForm({ host: 'example.com', tcp: 50001 });
    confirm();
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(BlueElectrum.ensureConnected).not.toHaveBeenCalled();
    expect(BlueElectrum.forceDisconnect).not.toHaveBeenCalled();
  });

  it('shows the actual validation error and unlocks the form after failure', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions');
    jest.mocked(BlueElectrum.validateConnection).mockResolvedValueOnce({ success: false, error: 'Connection refused on port 50001' });
    const screen = await openForm({ host: 'example.com', tcp: 50001 });
    confirm();
    await waitFor(() => expect(screen.getByText('Connection refused on port 50001')).toBeTruthy());
    expect(navigation.goBack).not.toHaveBeenCalled();
    expect(screen.getByTestId('HostInput').props.editable).toBe(true);
    expect(announce).toHaveBeenCalledWith(expect.stringContaining('Connection refused on port 50001'), { queue: true });
    expect(screen.getByRole('header', { name: loc.settings.electrum_network_tip_title })).toBeTruthy();
    expect(screen.getByRole('header', { name: loc.settings.electrum_vpn_tip_title })).toBeTruthy();
    // Compare visible content and input order without serializing input refs.
    const renderedContent = JSON.stringify(screen.toJSON(), (key, value) => (key === 'props' ? { testID: value.testID } : value));
    expect(renderedContent.indexOf('Connection refused on port 50001')).toBeLessThan(
      renderedContent.indexOf(loc.settings.electrum_network_tip_title),
    );
    expect(renderedContent.indexOf(loc.settings.electrum_vpn_tip_title)).toBeLessThan(renderedContent.indexOf('HostInput'));
    fireEvent.changeText(screen.getByTestId('HostInput'), 'another.example');
    expect(screen.queryByText(loc.settings.electrum_network_tip_title)).toBeNull();
    expect(screen.queryByText(loc.settings.electrum_vpn_tip_title)).toBeNull();
  });

  it('shows local-server failures with network tips without suggesting that granted permission was denied', async () => {
    jest.mocked(BlueElectrum.validateConnection).mockResolvedValueOnce({ success: false, error: 'Connection timed out' });
    const screen = await openForm({ host: 'umbrel.local', tcp: 50001 });
    expect(screen.queryByText(loc.settings.electrum_network_tip_title)).toBeNull();
    confirm();
    await waitFor(() => expect(screen.getByText('Connection timed out')).toBeTruthy());
    expect(screen.getByText(loc.settings.electrum_vpn_tip_connection)).toBeTruthy();
    expect(screen.queryByRole('button', { name: loc.send.open_settings })).toBeNull();
    expect(screen.queryByText(loc.settings.electrum_local_server_unavailable)).toBeNull();
  });

  it('dismisses each error tip independently and shows tips again for a new failed attempt', async () => {
    jest.mocked(BlueElectrum.validateConnection).mockResolvedValue({ success: false, error: 'Connection timed out' });
    const screen = await openForm({ host: 'example.com', tcp: 50001 });
    confirm();
    await waitFor(() => expect(screen.getByText('Connection timed out')).toBeTruthy());
    fireEvent.press(screen.getByRole('button', { name: `${loc._.close}: ${loc.settings.electrum_network_tip_title}` }));
    expect(screen.queryByText(loc.settings.electrum_network_tip_title)).toBeNull();
    expect(screen.getByText(loc.settings.electrum_vpn_tip_title)).toBeTruthy();
    expect(screen.getByText('Connection timed out')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: `${loc._.close}: ${loc.settings.electrum_vpn_tip_title}` }));
    expect(screen.queryByText(loc.settings.electrum_vpn_tip_title)).toBeNull();
    expect(screen.getByTestId('HostInput').props.address).toBe('example.com');
    confirm();
    await waitFor(() => expect(screen.getByText(loc.settings.electrum_network_tip_title)).toBeTruthy());
    expect(screen.getByText(loc.settings.electrum_vpn_tip_title)).toBeTruthy();
  });

  it('keeps the address input single-line when validation makes it read-only', async () => {
    let finishValidation!: (value: { success: boolean; error?: string }) => void;
    jest.mocked(BlueElectrum.validateConnection).mockReturnValueOnce(
      new Promise(resolve => {
        finishValidation = resolve;
      }),
    );
    routeParams = { server: { host: 'example.com', tcp: 50001 } };
    const screen = render(<AddElectrumServer />);
    expect(screen.getByTestId('HostInput').props.multiline).toBe(false);
    await waitFor(() => expect(screen.getByTestId('HostInput').props.editable).toBe(true));
    confirm();
    await waitFor(() => expect(screen.getByTestId('HostInput').props.editable).toBe(false));
    expect(screen.getByTestId('HostInput').props.multiline).toBe(false);
    await act(async () => {
      finishValidation({ success: false, error: 'Connection refused' });
    });
    expect(screen.getByTestId('HostInput').props.editable).toBe(true);
    expect(screen.getByTestId('HostInput').props.multiline).toBe(false);
  });

  it('uses separate keyboard accessories for each input and each form instance', async () => {
    const first = await openForm();
    const hostAccessory = first.getByTestId('HostInput').props.inputAccessoryViewID;
    expect(hostAccessory).not.toBe(first.getByTestId('PortInput').props.inputAccessoryViewID);
    first.unmount();
    const reopened = await openForm();
    expect(reopened.getByTestId('HostInput').props.inputAccessoryViewID).not.toBe(hostAccessory);
  });

  it('rechecks persisted history after validation so stale form state cannot add duplicates', async () => {
    jest.mocked(BlueElectrum.validateConnection).mockImplementationOnce(async () => {
      await DefaultPreference.set(BlueElectrum.ELECTRUM_SERVER_HISTORY, JSON.stringify([{ host: 'example.com', tcp: 50001 }]));
      return { success: true };
    });
    await openForm({ host: 'example.com', tcp: 50001 });
    confirm();
    await waitFor(() => expect(BlueElectrum.validateConnection).toHaveBeenCalled());
    await act(async () => {});
    expect(navigation.goBack).not.toHaveBeenCalled();
    expect(BlueElectrum.forceDisconnect).not.toHaveBeenCalled();
  });
});

describe('Electrum settings lifecycle', () => {
  afterEach(() => jest.restoreAllMocks());
  beforeEach(async () => {
    jest.clearAllMocks();
    routeParams = {};
    await DefaultPreference.setName(GROUP_IO_BLUEWALLET);
    await DefaultPreference.clear(BlueElectrum.ELECTRUM_SERVER_HISTORY);
    jest.mocked(BlueElectrum.getPreferredServer).mockResolvedValue(undefined);
    mockIsElectrumDisabled = false;
    jest.mocked(BlueElectrum.getConnectionState).mockReturnValue('disconnected');
    jest.mocked(BlueElectrum.getConfig).mockResolvedValue({ connected: 0, host: undefined, port: undefined, serverName: false });
  });

  function search(text: string) {
    const options = navigation.setParams.mock.calls.find(([params]) => params.onSearchTextChange)?.[0];
    expect(options).toBeDefined();
    act(() => options.onSearchTextChange(text));
    return options;
  }

  function useNativeAlertAnchor() {
    jest.spyOn(ReactNative.FlatList.prototype, 'getScrollableNode').mockReturnValue(42);
  }

  function openDeveloperControls() {
    const open = jest.mocked(registerScreenDevMenu).mock.calls.at(-1)![1];
    act(() => open());
  }

  it('previews connection, favorite and history states without saving or connecting, and restores live data', async () => {
    useNativeAlertAnchor();
    const liveHistory = [{ host: 'live.example', tcp: 50001 }];
    await DefaultPreference.set(BlueElectrum.ELECTRUM_SERVER_HISTORY, JSON.stringify(liveHistory));
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false));
    openDeveloperControls();
    fireEvent.press(screen.getByTestId('ElectrumDevConnection-connected'));
    act(() => screen.getByTestId('ElectrumDevFavorite').props.switch.onValueChange(true));
    fireEvent.press(screen.getByTestId('ElectrumDevHistory-custom'));
    fireEvent.press(screen.getByTestId('ElectrumDevMenuClose'));
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.value).toBe(true);
    expect(screen.getByTestId('FavoriteElectrumServer-favorite.preview.example-50002')).toBeTruthy();
    expect(screen.getByTestId('ElectrumServer-saved.preview.example-50002')).toBeTruthy();
    expect(screen.queryByTestId('ElectrumServer-live.example-50001')).toBeNull();
    const listener = jest.mocked(BlueElectrum.subscribeConnectionState).mock.calls.at(-1)![0];
    await act(async () => listener('disconnected'));
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.value).toBe(true);
    const handlers = jest.mocked(useScreenMenuActions).mock.calls.at(-1)![0];
    await act(async () => handlers.removeFavoriteElectrumServer?.());
    expect(BlueElectrum.setDisabled).not.toHaveBeenCalled();
    expect(BlueElectrum.validateConnection).not.toHaveBeenCalled();
    expect(BlueElectrum.getServerBanner).not.toHaveBeenCalled();
    expect(BlueElectrum.ensureConnected).not.toHaveBeenCalled();
    expect(DefaultPreference.setMultiple).not.toHaveBeenCalled();
    expect(JSON.parse(String(await DefaultPreference.get(BlueElectrum.ELECTRUM_SERVER_HISTORY)))).toEqual(liveHistory);
    openDeveloperControls();
    fireEvent.press(screen.getByTestId('ElectrumDevReset'));
    expect(screen.queryByTestId('ElectrumDevMenu')).toBeNull();
    expect(screen.queryByTestId('FavoriteElectrumServer-favorite.preview.example-50002')).toBeNull();
    expect(screen.getByTestId('ElectrumServer-live.example-50001')).toBeTruthy();
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.value).toBe(false);
  });

  it('can preview offline and loading screens without changing the offline preference', async () => {
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false));
    openDeveloperControls();
    fireEvent.press(screen.getByTestId('ElectrumDevConnection-disabled'));
    fireEvent.press(screen.getByTestId('ElectrumDevMenuClose'));
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.subtitle).toBe(loc.settings.electrum_offline_mode);
    expect(screen.queryByTestId('ElectrumServer-suggested.example-50002')).toBeNull();
    expect(mockSetIsElectrumDisabled).not.toHaveBeenCalled();
    openDeveloperControls();
    fireEvent.press(screen.getByTestId('ElectrumDevConnection-disconnected'));
    act(() => screen.getByTestId('ElectrumDevLoading').props.switch.onValueChange(true));
    fireEvent.press(screen.getByTestId('ElectrumDevMenuClose'));
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(true);
    openDeveloperControls();
    fireEvent.press(screen.getByTestId('ElectrumDevReset'));
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false);
  });

  it('shows only Connection while offline and restores server sections when connections are enabled', async () => {
    mockIsElectrumDisabled = true;
    jest.mocked(BlueElectrum.getPreferredServer).mockResolvedValue({ host: 'favorite.example', tcp: 50001 });
    await DefaultPreference.set(BlueElectrum.ELECTRUM_SERVER_HISTORY, JSON.stringify([{ host: 'saved.example', ssl: 50002 }]));
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false));
    expect(screen.getByTestId(`section-${loc.settings.electrum_connection_menu}`)).toBeTruthy();
    expect(screen.queryByTestId(`section-${loc.settings.electrum_favorite_server}`)).toBeNull();
    expect(screen.queryByTestId(`section-${loc._.suggested}`)).toBeNull();
    expect(screen.queryByTestId(`section-${loc.settings.electrum_server_history}`)).toBeNull();
    expect(navigation.setParams.mock.calls.filter(([params]) => 'hasServerHistory' in params).at(-1)![0].hasServerHistory).toBe(false);
    expect(jest.mocked(useScreenMenuActions).mock.calls.at(-1)![0].toggleSuggestedElectrumServers).toBeUndefined();
    await act(async () => screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.onValueChange(true));
    expect(screen.getByTestId('FavoriteElectrumServer-favorite.example-50001')).toBeTruthy();
    expect(screen.getByTestId('ElectrumServer-suggested.example-50002')).toBeTruthy();
    expect(screen.getByTestId('ElectrumServer-saved.example-50002')).toBeTruthy();
    expect(navigation.setParams.mock.calls.filter(([params]) => 'hasServerHistory' in params).at(-1)![0].hasServerHistory).toBe(true);
  });

  it('clears an active search when entering offline mode without showing an empty search section', async () => {
    await DefaultPreference.set(BlueElectrum.ELECTRUM_SERVER_HISTORY, JSON.stringify([{ host: 'saved.example', ssl: 50002 }]));
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false));
    search('no-match');
    expect(screen.getByText(loc.wallets.no_results_found)).toBeTruthy();
    await act(async () => screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.onValueChange(false));
    expect(screen.queryByText(loc.wallets.no_results_found)).toBeNull();
    expect(screen.queryByTestId('ElectrumServer-saved.example-50002')).toBeNull();
    await act(async () => screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.onValueChange(true));
    expect(screen.getByTestId('ElectrumServer-saved.example-50002')).toBeTruthy();
    expect(screen.getByTestId('ElectrumServer-suggested.example-50002')).toBeTruthy();
  });

  it('tapping a suggested server opens an anchored confirmation and saves the selected favorite', async () => {
    useNativeAlertAnchor();
    const candidate = { host: 'suggested.example', ssl: 50002 };
    await DefaultPreference.clear(BlueElectrum.ELECTRUM_HOST);
    jest
      .mocked(BlueElectrum.getPreferredServer)
      .mockImplementation(async () =>
        (await DefaultPreference.get(BlueElectrum.ELECTRUM_HOST)) === candidate.host ? candidate : undefined,
      );
    jest.mocked(BlueElectrum.isDisabled).mockResolvedValue(false);
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false));
    const row = screen.getByTestId('ElectrumServer-suggested.example-50002');
    expect(row.props.titleSelectable).toBe(false);
    expect(row.props.subtitleSelectable).toBe(false);
    fireEvent.press(row);
    expect(ActionSheet.showActionSheetWithOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        anchor: 42,
        title: loc.settings.electrum_favorite_server,
        cancelButtonIndex: 1,
      }),
      expect.any(Function),
    );
    expect(BlueElectrum.validateConnection).not.toHaveBeenCalled();
    const confirm = jest.mocked(ActionSheet.showActionSheetWithOptions).mock.calls.at(-1)![1];
    await act(async () => confirm(0));
    await waitFor(() => expect(screen.getByTestId('FavoriteElectrumServer-suggested.example-50002')).toBeTruthy());
    expect(BlueElectrum.validateConnection).toHaveBeenCalledWith(candidate.host, undefined, 50002);
    expect(await DefaultPreference.get(BlueElectrum.ELECTRUM_HOST)).toBe(candidate.host);
    expect(await DefaultPreference.get(BlueElectrum.ELECTRUM_SSL_PORT)).toBe('50002');
    expect(BlueElectrum.ensureConnected).toHaveBeenCalled();
  });

  it('cancelling suggested-server selection leaves the favorite and connection unchanged', async () => {
    useNativeAlertAnchor();
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false));
    fireEvent.press(screen.getByTestId('ElectrumServer-suggested.example-50002'));
    const cancel = jest.mocked(ActionSheet.showActionSheetWithOptions).mock.calls.at(-1)![1];
    await act(async () => cancel(1));
    expect(BlueElectrum.validateConnection).not.toHaveBeenCalled();
    expect(BlueElectrum.forceDisconnect).not.toHaveBeenCalled();
    expect(BlueElectrum.ensureConnected).not.toHaveBeenCalled();
  });

  it('keeps search hidden when only suggested servers are available', async () => {
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false));
    const searchParams = navigation.setParams.mock.calls.filter(([params]) => 'hasServerHistory' in params).at(-1)![0];
    expect(searchParams.hasServerHistory).toBe(false);
    expect(screen.getByTestId('ElectrumServer-suggested.example-50002')).toBeTruthy();
  });

  it('keeps search hidden when saved history only contains hardcoded servers', async () => {
    await DefaultPreference.set(BlueElectrum.ELECTRUM_SERVER_HISTORY, JSON.stringify([{ host: 'SUGGESTED.EXAMPLE', ssl: 50002 }]));
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false));
    expect(screen.getByTestId('ElectrumServer-suggested.example-50002')).toBeTruthy();
    const searchParams = navigation.setParams.mock.calls.filter(([params]) => 'hasServerHistory' in params).at(-1)![0];
    expect(searchParams.hasServerHistory).toBe(false);
  });

  it('removes search and clears its filter when the last custom server is deleted while hardcoded history remains', async () => {
    const suggested = { host: 'suggested.example', ssl: 50002 };
    await DefaultPreference.set(BlueElectrum.ELECTRUM_SERVER_HISTORY, JSON.stringify([{ host: 'saved.example', tcp: 50001 }, suggested]));
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumServer-saved.example-50001')).toBeTruthy());
    const hasSearch = () => navigation.setParams.mock.calls.filter(([params]) => 'hasServerHistory' in params).at(-1)![0].hasServerHistory;
    expect(hasSearch()).toBe(true);
    search('saved.example');
    expect(screen.queryByTestId('ElectrumServer-suggested.example-50002')).toBeNull();
    await act(async () => {
      fireEvent(screen.getByTestId('ElectrumServer-saved.example-50001'), 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
    });
    await waitFor(() => expect(hasSearch()).toBe(false));
    expect(screen.getByTestId('ElectrumServer-suggested.example-50002')).toBeTruthy();
    expect(JSON.parse(String(await DefaultPreference.get(BlueElectrum.ELECTRUM_SERVER_HISTORY)))).toEqual([suggested]);
  });

  it('hides the connected endpoint from suggestions and restores it after disconnecting', async () => {
    jest.mocked(BlueElectrum.getConnectionState).mockReturnValue('connected');
    jest.mocked(BlueElectrum.getConfig).mockResolvedValue({
      connected: 1,
      host: 'SUGGESTED.EXAMPLE',
      port: '50002',
      serverName: false,
    });
    const screen = render(<ElectrumSettings />);
    await waitFor(() =>
      expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.subtitle).toContain(loc.settings.electrum_connected),
    );
    expect(screen.queryByTestId('ElectrumServer-suggested.example-50002')).toBeNull();
    expect(screen.queryByTestId(`section-${loc._.suggested}`)).toBeNull();
    const listener = jest.mocked(BlueElectrum.subscribeConnectionState).mock.calls.at(-1)![0];
    await act(async () => listener('disconnected'));
    expect(screen.getByTestId('ElectrumServer-suggested.example-50002')).toBeTruthy();
  });

  it('keeps the switch off while connecting, then tracks connection and loss events', async () => {
    jest.mocked(BlueElectrum.getConnectionState).mockReturnValue('connecting');
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false));
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.title).toBe(loc.settings.electrum_server_connection);
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.subtitle).toBe(loc.settings.electrum_connecting);
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.value).toBe(false);
    const listener = jest.mocked(BlueElectrum.subscribeConnectionState).mock.calls.at(-1)![0];
    await act(async () => listener('connected'));
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.value).toBe(true);
    await act(async () => listener('disconnected'));
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.value).toBe(false);
    expect(BlueElectrum.setDisabled).not.toHaveBeenCalled();
  });

  it.each([
    ['connected', false, loc.settings.electrum_connected_description],
    ['connecting', false, loc.settings.electrum_connecting_description],
    ['disconnected', false, loc.settings.electrum_disconnected_description],
    ['disabled', true, loc.settings.electrum_offline_description],
  ] as const)('explains the %s state without changing the switch label', async (connection, offline, description) => {
    mockIsElectrumDisabled = offline;
    jest.mocked(BlueElectrum.getConnectionState).mockReturnValue(connection);
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false));
    const control = screen.getByTestId('ElectrumConnectionEnabledSwitch');
    expect(control.props.title).toBe(loc.settings.electrum_server_connection);
    expect(control.props.switch.value).toBe(connection === 'connected');
    expect(control.props.switch.accessibilityLabel).toContain(control.props.subtitle);
    expect(screen.getByText(description)).toBeTruthy();
    expect(Boolean(screen.queryByTestId('ElectrumStayOffline'))).toBe(!offline && connection !== 'connected');
  });

  it.each(['connecting', 'disconnected'] as const)('can explicitly stay offline while %s', async connection => {
    jest.mocked(BlueElectrum.getConnectionState).mockReturnValue(connection);
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false));
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.title).toBe(loc.settings.electrum_server_connection);
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.value).toBe(false);
    await act(async () => fireEvent.press(screen.getByTestId('ElectrumStayOffline')));
    expect(BlueElectrum.setDisabled).toHaveBeenCalledWith(true);
    expect(mockSetIsElectrumDisabled).toHaveBeenCalledWith(true);
    expect(BlueElectrum.ensureConnected).not.toHaveBeenCalled();
    expect(screen.queryByTestId('ElectrumStayOffline')).toBeNull();
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.subtitle).toBe(loc.settings.electrum_offline_mode);
    expect(screen.getByText(loc.settings.electrum_offline_description)).toBeTruthy();
    expect(screen.queryByTestId('ElectrumServer-suggested.example-50002')).toBeNull();
  });

  it('stays off after a failed connection without enabling offline mode automatically', async () => {
    jest.mocked(BlueElectrum.ensureConnected).mockResolvedValueOnce(false);
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false));
    await act(async () => screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.onValueChange(true));
    expect(BlueElectrum.ensureConnected).toHaveBeenCalledTimes(1);
    expect(BlueElectrum.setDisabled).toHaveBeenCalledWith(false);
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.value).toBe(false);
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.subtitle).toBe(loc.settings.electrum_connected_not);
  });

  it('uses the wallets-list mask icon and stays off when offline mode overrides stale connected state', async () => {
    mockIsElectrumDisabled = true;
    jest.mocked(BlueElectrum.getConnectionState).mockReturnValue('connected');
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false));
    const control = screen.getByTestId('ElectrumConnectionEnabledSwitch');
    expect(control.props.switch.value).toBe(false);
    expect(control.props.title).toBe(loc.settings.electrum_server_connection);
    expect(control.props.subtitle).toBe(loc.settings.electrum_offline_mode);
    expect(control.props.leftAvatar.props.children.props).toMatchObject({ name: 'mask', type: 'font-awesome-6' });
    expect(control.props.leftAvatar.props.children.props.color).toBe('#ffffff');
    expect(ReactNative.StyleSheet.flatten(control.props.leftAvatar.props.style).backgroundColor).toBe('#000000');
  });

  it('resumes connecting without waiting for the network, so the user can turn it off again', async () => {
    mockIsElectrumDisabled = true;
    const pendingConnection = new Promise<boolean>(() => {});
    jest.mocked(BlueElectrum.ensureConnected).mockReturnValueOnce(pendingConnection);
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false));
    await act(async () => screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.onValueChange(true));
    expect(BlueElectrum.setDisabled).toHaveBeenCalledWith(false);
    expect(BlueElectrum.ensureConnected).toHaveBeenCalledTimes(1);
    const listener = jest.mocked(BlueElectrum.subscribeConnectionState).mock.calls.at(-1)![0];
    await act(async () => listener('connecting'));
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false);
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.value).toBe(false);
    await act(async () => listener('connected'));
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.value).toBe(true);
    await act(async () => screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.onValueChange(false));
    expect(BlueElectrum.setDisabled).toHaveBeenLastCalledWith(true);
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.value).toBe(false);
  });

  it('enables offline mode when turning off an active connection and hides its details', async () => {
    jest.mocked(BlueElectrum.getConnectionState).mockReturnValue('connected');
    jest.mocked(BlueElectrum.getConfig).mockResolvedValue({ connected: 1, host: 'example.com', port: '50002', serverName: false });
    const screen = render(<ElectrumSettings />);
    await waitFor(() =>
      expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.subtitle).toContain(loc.settings.electrum_connected),
    );
    const control = screen.getByTestId('ElectrumConnectionEnabledSwitch');
    expect(control.props.switch.value).toBe(true);
    await act(async () => control.props.switch.onValueChange(false));
    expect(BlueElectrum.setDisabled).toHaveBeenCalledWith(true);
    expect(mockSetIsElectrumDisabled).toHaveBeenCalledWith(true);
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.subtitle).toBe(loc.settings.electrum_offline_mode);
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.value).toBe(false);
    expect(screen.getByText(loc.settings.electrum_offline_description)).toBeTruthy();
    expect(screen.queryByTestId('ElectrumStayOffline')).toBeNull();
  });

  it('updates connection status from events and hides server information when disconnected', async () => {
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false));
    const listener = jest.mocked(BlueElectrum.subscribeConnectionState).mock.calls.at(-1)![0];
    jest.mocked(BlueElectrum.getConfig).mockResolvedValue({ connected: 1, host: 'example.com', port: '50002', serverName: false });
    await act(async () => listener('connected'));
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.title).toBe(loc.settings.electrum_server_connection);
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.subtitle).toBe(
      `${loc.settings.electrum_connected}\nexample.com:50002`,
    );
    await act(async () => listener('disconnected'));
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.title).toBe(loc.settings.electrum_server_connection);
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.subtitle).toBe(loc.settings.electrum_connected_not);
    expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.value).toBe(false);
  });

  it('keeps the native menu checkmark aligned with the live connection', async () => {
    jest.mocked(BlueElectrum.getConnectionState).mockReturnValue('connected');
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumConnectionEnabledSwitch').props.switch.disabled).toBe(false));
    let [handlers, , states] = jest.mocked(useScreenMenuActions).mock.calls.at(-1)!;
    expect(states?.toggleElectrumConnection).toEqual({ checked: true, disabled: false });
    await act(async () => handlers.toggleElectrumConnection?.());
    expect(BlueElectrum.setDisabled).toHaveBeenLastCalledWith(true);
    const listener = jest.mocked(BlueElectrum.subscribeConnectionState).mock.calls.at(-1)![0];
    await act(async () => listener('disabled'));
    [handlers, , states] = jest.mocked(useScreenMenuActions).mock.calls.at(-1)!;
    expect(states?.toggleElectrumConnection).toEqual({ checked: false, disabled: false });
    await act(async () => handlers.toggleElectrumConnection?.());
    expect(BlueElectrum.setDisabled).toHaveBeenLastCalledWith(false);
    expect(BlueElectrum.ensureConnected).toHaveBeenCalledTimes(1);
    await act(async () => listener('connecting'));
    expect(jest.mocked(useScreenMenuActions).mock.calls.at(-1)![2]?.toggleElectrumConnection?.checked).toBe(false);
  });

  it('searches host, transport and port together, and restores rows when cancelled', async () => {
    await DefaultPreference.set(
      BlueElectrum.ELECTRUM_SERVER_HISTORY,
      JSON.stringify([
        { host: 'saved.example', tcp: 50001 },
        { host: 'other.example', ssl: 443 },
      ]),
    );
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('ElectrumServer-saved.example-50001')).toBeTruthy());
    const options = search('  SAVED tcp 50001  ');
    expect(screen.getByTestId('ElectrumServer-saved.example-50001')).toBeTruthy();
    expect(screen.queryByTestId('ElectrumServer-other.example-443')).toBeNull();
    expect(screen.queryByTestId('ElectrumServer-suggested.example-50002')).toBeNull();
    search('saved.example:50001:t');
    expect(screen.getByTestId('ElectrumServer-saved.example-50001')).toBeTruthy();
    search('no-match');
    expect(screen.queryByTestId('ElectrumServer-saved.example-50001')).toBeNull();
    expect(screen.getByText(loc.wallets.no_results_found)).toBeTruthy();
    act(() => options.onSearchCancel());
    expect(screen.getByTestId('ElectrumServer-saved.example-50001')).toBeTruthy();
    expect(screen.getByTestId('ElectrumServer-other.example-443')).toBeTruthy();
    expect(navigation.setOptions).not.toHaveBeenCalled();
  });

  it('searches the favorite and temporarily expands suggestions without changing their collapsed state', async () => {
    jest.mocked(BlueElectrum.getPreferredServer).mockResolvedValue({ host: 'favorite.example', tcp: 50001 });
    const screen = render(<ElectrumSettings />);
    await waitFor(() => expect(screen.getByTestId('FavoriteElectrumServer-favorite.example-50001')).toBeTruthy());
    fireEvent(screen.getByTestId(`section-${loc._.suggested}`), 'headerPress');
    expect(screen.queryByTestId('ElectrumServer-suggested.example-50002')).toBeNull();
    search('FAVORITE');
    expect(screen.getByTestId('FavoriteElectrumServer-favorite.example-50001')).toBeTruthy();
    search('suggested');
    expect(screen.queryByTestId('FavoriteElectrumServer-favorite.example-50001')).toBeNull();
    expect(screen.getByTestId('ElectrumServer-suggested.example-50002')).toBeTruthy();
    const options = search('');
    expect(screen.queryByTestId('ElectrumServer-suggested.example-50002')).toBeNull();
    search('suggested');
    act(() => options.onSearchCancel());
    expect(screen.queryByTestId('ElectrumServer-suggested.example-50002')).toBeNull();
  });

  it('loads corrupt history, refreshes on connection events, and unsubscribes when unmounted', async () => {
    jest.useFakeTimers();
    const unsubscribe = jest.fn();
    jest.mocked(BlueElectrum.subscribeConnectionState).mockReturnValueOnce(unsubscribe);
    await DefaultPreference.setName(GROUP_IO_BLUEWALLET);
    await DefaultPreference.set(BlueElectrum.ELECTRUM_SERVER_HISTORY, '{broken');
    const screen = render(<ElectrumSettings />);
    await act(async () => {});
    const countBeforeEvent = jest.mocked(BlueElectrum.getConfig).mock.calls.length;
    const listener = jest.mocked(BlueElectrum.subscribeConnectionState).mock.calls.at(-1)![0];
    await act(async () => {
      listener('connected');
    });
    expect(BlueElectrum.getConfig).toHaveBeenCalledTimes(countBeforeEvent + 1);
    screen.unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    const count = jest.mocked(BlueElectrum.getConfig).mock.calls.length;
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(BlueElectrum.getConfig).toHaveBeenCalledTimes(count);
    jest.useRealTimers();
  });
});
