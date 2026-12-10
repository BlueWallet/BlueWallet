import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';
import loc from '../../loc';
import ClipboardDetected from '../../screen/ClipboardDetected';
import DeeplinkSchemaMatch from '../../class/deeplink-schema-match';
import { setLastSeenClipboardHash } from '../../blue_modules/clipboard';
import { ClipboardPaymentKind } from '../../blue_modules/clipboardPayment';

const goBack = jest.fn();
const replace = jest.fn();
const popTo = jest.fn();
let mockIsFocused = true;
let mockParams: { payload: string; kind: ClipboardPaymentKind; contentHash: string; revision: number } = {
  payload: 'bitcoin:test-address',
  kind: ClipboardPaymentKind.Bitcoin,
  contentHash: 'test-hash',
  revision: 0,
};
jest.mock('../../blue_modules/hapticFeedback', () => ({
  ...jest.requireActual('../../blue_modules/hapticFeedback'),
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    goBack,
    replace,
    popTo,
    getState: () => ({ index: 0, routes: [{ key: 'clipboard-route', params: mockParams }] }),
  }),
  useIsFocused: () => mockIsFocused,
  useRoute: () => ({ key: 'clipboard-route', params: mockParams }),
  useFocusEffect: () => {},
}));
jest.mock('../../NavigationService', () => ({ getCurrentWalletID: jest.fn() }));
jest.mock('../../class/deeplink-schema-match', () => ({
  __esModule: true,
  default: { navigationRouteFor: jest.fn((_input, callback) => callback(['SendDetailsRoot', { address: 'test-address' }])) },
}));
jest.mock('../../blue_modules/clipboard', () => ({
  setLastSeenClipboardHash: jest.fn(async () => {}),
  CLIPBOARD_SHEET_VISIBLE_MIN_HEIGHT: 80,
  setClipboardSheetFocused: jest.fn(),
}));
jest.mock('../../hooks/context/useStorage', () => ({ useStorage: () => ({ wallets: [] }) }));
jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock('../../components/Button', () => 'Button');
jest.mock('../../components/ClipboardDetectedItem', () => 'ClipboardDetectedItem');
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));

beforeEach(() => {
  jest.clearAllMocks();
  mockIsFocused = true;
  mockParams = { payload: 'bitcoin:test-address', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'test-hash', revision: 0 };
});

it('replaces the clipboard sheet with the payment screen in one action', () => {
  const screen = render(<ClipboardDetected />);
  fireEvent.press(screen.getByTestId('ClipboardDetectedUse'));
  expect(replace).toHaveBeenCalledWith('SendDetailsRoot', { address: 'test-address' });
  expect(goBack).not.toHaveBeenCalled();
});

it('routes a nested destination through the drawer when dismissing the sheet', () => {
  jest
    .mocked(DeeplinkSchemaMatch.navigationRouteFor)
    .mockImplementationOnce((_input, callback) => callback(['LnurlAuth', { lnurl: 'lnurl' }]));
  const screen = render(<ClipboardDetected />);
  fireEvent.press(screen.getByTestId('ClipboardDetectedUse'));
  expect(popTo).toHaveBeenCalledWith('DrawerRoot', {
    screen: 'DetailViewStackScreensStack',
    params: { screen: 'LnurlAuth', params: { lnurl: 'lnurl' } },
  });
  expect(goBack).not.toHaveBeenCalled();
});

it('remembers updated clipboard content while the sheet is visible', () => {
  mockParams = { payload: 'bitcoin:first', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'first-hash', revision: 0 };
  const screen = render(<ClipboardDetected />);
  fireEvent(screen.getByTestId('ClipboardDetectedScreen'), 'layout', { nativeEvent: { layout: { height: 300 } } });
  expect(setLastSeenClipboardHash).toHaveBeenCalledWith('first-hash');
  mockParams = { payload: 'bitcoin:second', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'second-hash', revision: 0 };
  screen.rerender(<ClipboardDetected />);
  expect(setLastSeenClipboardHash).toHaveBeenCalledWith('second-hash');
});

it('does not mark a covered sheet update as seen until it regains focus', () => {
  jest.mocked(setLastSeenClipboardHash).mockClear();
  mockIsFocused = true;
  mockParams = { payload: 'bitcoin:first', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'first-hash', revision: 0 };
  const screen = render(<ClipboardDetected />);
  fireEvent(screen.getByTestId('ClipboardDetectedScreen'), 'layout', { nativeEvent: { layout: { height: 300 } } });
  mockIsFocused = false;
  mockParams = { payload: 'bitcoin:second', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'second-hash', revision: 0 };
  screen.rerender(<ClipboardDetected />);
  expect(setLastSeenClipboardHash).not.toHaveBeenCalledWith('second-hash');
  mockIsFocused = true;
  screen.rerender(<ClipboardDetected />);
  expect(setLastSeenClipboardHash).toHaveBeenCalledWith('second-hash');
});

it('requires the updated payment to be reviewed before it can be used', () => {
  mockIsFocused = true;
  mockParams = { payload: 'bitcoin:first', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'first-hash', revision: 0 };
  const screen = render(<ClipboardDetected />);
  const originalUse = screen.getByTestId('ClipboardDetectedUse').props.onPress;
  mockParams = { payload: 'bitcoin:second', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'second-hash', revision: 0 };
  act(() => originalUse());
  expect(goBack).not.toHaveBeenCalled();
  screen.rerender(<ClipboardDetected />);
  expect(screen.queryByTestId('ClipboardDetectedUse')).toBeNull();
  expect(screen.getByTestId('ClipboardDetectedItem').props.disabled).toBe(true);
  expect(DeeplinkSchemaMatch.navigationRouteFor).not.toHaveBeenCalled();
  fireEvent.press(screen.getByTestId('ClipboardDetectedReview'));
  expect(screen.getByTestId('ClipboardDetectedUse')).toBeTruthy();
  expect(screen.getByTestId('ClipboardDetectedItem').props.disabled).toBe(false);
  fireEvent.press(screen.getByTestId('ClipboardDetectedUse'));
  expect(DeeplinkSchemaMatch.navigationRouteFor).toHaveBeenCalledWith({ url: 'bitcoin:second' }, expect.any(Function), expect.any(Object));
});

it('does not acknowledge a second change using a stale review action', () => {
  mockIsFocused = true;
  mockParams = { payload: 'bitcoin:first', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'first-hash', revision: 0 };
  const screen = render(<ClipboardDetected />);
  mockParams = { payload: 'bitcoin:second', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'second-hash', revision: 0 };
  screen.rerender(<ClipboardDetected />);
  const reviewSecond = screen.getByTestId('ClipboardDetectedReview').props.onPress;
  mockParams = { payload: 'bitcoin:third', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'third-hash', revision: 0 };
  act(() => reviewSecond());
  screen.rerender(<ClipboardDetected />);
  expect(screen.queryByTestId('ClipboardDetectedUse')).toBeNull();
  expect(screen.getByTestId('ClipboardDetectedReview')).toBeTruthy();
});

it('requires review when the payload changes even if the hash is unchanged', () => {
  mockParams = { payload: 'bitcoin:first', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'same-hash', revision: 0 };
  const screen = render(<ClipboardDetected />);
  mockParams = { payload: 'bitcoin:second', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'same-hash', revision: 0 };
  screen.rerender(<ClipboardDetected />);
  expect(screen.queryByTestId('ClipboardDetectedUse')).toBeNull();
  expect(screen.getByTestId('ClipboardDetectedReview')).toBeTruthy();
});

it('requires review if the clipboard changes back to an earlier payment', () => {
  mockParams = { payload: 'bitcoin:first', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'first-hash', revision: 0 };
  const screen = render(<ClipboardDetected />);
  const originalUse = screen.getByTestId('ClipboardDetectedUse').props.onPress;
  mockParams = { payload: 'bitcoin:second', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'second-hash', revision: 1 };
  screen.rerender(<ClipboardDetected />);
  mockParams = { payload: 'bitcoin:first', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'first-hash', revision: 2 };
  act(() => originalUse());
  expect(goBack).not.toHaveBeenCalled();
  screen.rerender(<ClipboardDetected />);
  expect(screen.queryByTestId('ClipboardDetectedUse')).toBeNull();
  fireEvent.press(screen.getByTestId('ClipboardDetectedReview'));
  expect(screen.getByTestId('ClipboardDetectedUse')).toBeTruthy();
});

describe.each(['ios', 'android'] as const)('clipboard announcements on %s', platform => {
  const originalPlatform = Platform.OS;
  let announce: jest.SpyInstance;

  beforeEach(() => {
    Platform.OS = platform;
    announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  });
  afterEach(() => {
    Platform.OS = originalPlatform;
    announce.mockRestore();
  });

  it('announces each changed payment once, without speaking the payload', () => {
    mockParams = { payload: 'bitcoin:first', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'first-hash', revision: 0 };
    const screen = render(<ClipboardDetected />);
    expect(announce).not.toHaveBeenCalled();
    mockParams = { payload: 'bitcoin:second', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'second-hash', revision: 0 };
    screen.rerender(<ClipboardDetected />);
    screen.rerender(<ClipboardDetected />);
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith(loc.wallets.clipboard_changed);
    mockParams = { payload: 'bitcoin:third', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'third-hash', revision: 0 };
    screen.rerender(<ClipboardDetected />);
    expect(announce).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(announce.mock.calls)).not.toContain('bitcoin:');
    fireEvent.press(screen.getByTestId('ClipboardDetectedReview'));
    expect(announce).toHaveBeenLastCalledWith(loc.wallets.clipboard_review_complete);
  });

  it('defers announcing a covered update until the sheet is focused', () => {
    mockParams = { payload: 'bitcoin:first', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'first-hash', revision: 0 };
    const screen = render(<ClipboardDetected />);
    mockIsFocused = false;
    mockParams = { payload: 'bitcoin:second', kind: ClipboardPaymentKind.Bitcoin, contentHash: 'second-hash', revision: 0 };
    screen.rerender(<ClipboardDetected />);
    expect(announce).not.toHaveBeenCalled();
    mockIsFocused = true;
    screen.rerender(<ClipboardDetected />);
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(loc.wallets.clipboard_changed);
  });
});
