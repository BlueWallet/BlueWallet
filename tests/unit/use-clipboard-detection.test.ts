import Clipboard from '@react-native-clipboard/clipboard';
import { act, renderHook } from '@testing-library/react-native';
import { AppState, AppStateStatus } from 'react-native';

import { isClipboardSheetFocused, readClipboardForDetection } from '../../blue_modules/clipboard';
import { getInitialNotification, waitForLaunchNotificationNavigated } from '../../blue_modules/notifications';
import useClipboardDetection from '../../hooks/useClipboardDetection';
import { navigationRef } from '../../NavigationService';

jest.mock('../../blue_modules/notifications', () => ({
  getInitialNotification: jest.fn(async () => undefined),
  waitForLaunchNotificationNavigated: jest.fn(async () => false),
}));
jest.mock('@react-native-clipboard/clipboard', () => ({ addListener: jest.fn() }));
jest.mock('@react-navigation/native', () => ({
  CommonActions: { navigate: (name: string, params: unknown) => ({ type: 'NAVIGATE', name, params }) },
}));
jest.mock('../../blue_modules/clipboard', () => ({
  readClipboardForDetection: jest.fn(),
  getLastSeenClipboardHash: jest.fn(async () => undefined),
  setLastSeenClipboardHash: jest.fn(async () => {}),
  isClipboardSheetFocused: jest.fn(() => false),
}));
jest.mock('../../blue_modules/hapticFeedback', () => ({
  __esModule: true,
  default: jest.fn(),
  HapticFeedbackTypes: { ImpactLight: 'impactLight' },
}));
jest.mock('../../blue_modules/environment', () => ({ isDesktop: false }));
jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({ wallets: [{ chain: 'ONCHAIN', isAddressValid: () => true, weOwnAddress: () => false }] }),
}));
jest.mock('../../NavigationService', () => ({
  navigationRef: {
    isReady: jest.fn(() => true),
    addListener: jest.fn(),
    getCurrentRoute: jest.fn(() => ({ name: 'WalletsList' })),
    dispatch: jest.fn(),
    goBack: jest.fn(),
  },
}));

const P2WPKH = 'bc1qykcp2x3djgdtdwelxn9z4j2y956npte0a4sref';

const emitAppState = (state: AppStateStatus) => {
  (AppState as { currentState: AppStateStatus }).currentState = state;
};
const flush = () => act(async () => {});
const removeClipboardListener = jest.fn();
let onClipboardChange: () => void;
let onNavigationReady: () => void;
let onNavigationState: () => void;

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(navigationRef.addListener).mockImplementation((_event, listener) => {
    if (_event === 'ready') onNavigationReady = listener as () => void;
    if (_event === 'state') onNavigationState = listener as () => void;
    return jest.fn();
  });
  jest.mocked(getInitialNotification).mockResolvedValue(undefined);
  jest.mocked(waitForLaunchNotificationNavigated).mockResolvedValue(false);
  jest.mocked(Clipboard.addListener).mockImplementation(listener => {
    onClipboardChange = listener;
    return { remove: removeClipboardListener } as unknown as ReturnType<typeof Clipboard.addListener>;
  });
  (AppState as { currentState: AppStateStatus }).currentState = 'active';
  jest.mocked(readClipboardForDetection).mockResolvedValue({ content: P2WPKH, pasteBlocked: false });
  jest.mocked(navigationRef.isReady).mockReturnValue(true);
  jest.mocked(isClipboardSheetFocused).mockReturnValue(false);
  jest.mocked(navigationRef.getCurrentRoute).mockReturnValue({ name: 'WalletsList', key: 'WalletsList' });
});

/** Mirrors what useCompanionListeners does around a background → active cycle. */
const resume = async (hook: ReturnType<typeof renderHook<ReturnType<typeof useClipboardDetection>, boolean>>, skipRead: boolean) => {
  emitAppState('background');
  act(() => hook.result.current.onLeaveForeground('background'));
  emitAppState('active');
  act(() => hook.result.current.onEnterForeground('background', { skipRead }));
  await flush();
};

it('waits for navigation to be ready before reading and presenting the clipboard', async () => {
  jest.mocked(navigationRef.isReady).mockReturnValue(false);
  renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  expect(readClipboardForDetection).not.toHaveBeenCalled();

  jest.mocked(navigationRef.isReady).mockReturnValue(true);
  await act(async () => {
    onNavigationReady();
  });
  expect(navigationRef.dispatch).toHaveBeenCalledWith(expect.objectContaining({ name: 'ClipboardDetected' }));
});

it('presents the Detected sheet after a plain resume', async () => {
  const hook = renderHook(useClipboardDetection, { initialProps: true });
  await flush(); // launch read
  jest.mocked(readClipboardForDetection).mockClear();
  jest.mocked(navigationRef.dispatch).mockClear();

  await resume(hook, false);

  expect(readClipboardForDetection).toHaveBeenCalledTimes(1);
  expect(navigationRef.dispatch).toHaveBeenCalledWith(expect.objectContaining({ name: 'ClipboardDetected' }));
});

it('defers the launch read until the app is active and the companion reports it', async () => {
  (AppState as { currentState: AppStateStatus }).currentState = 'inactive';
  const hook = renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  expect(readClipboardForDetection).not.toHaveBeenCalled();

  emitAppState('active');
  act(() => hook.result.current.onEnterForeground('inactive'));
  await flush();

  expect(readClipboardForDetection).toHaveBeenCalledTimes(1);
  expect(navigationRef.dispatch).toHaveBeenCalledWith(expect.objectContaining({ name: 'ClipboardDetected' }));
});

it('does not read the clipboard on resume when a push notification was handled', async () => {
  const hook = renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  jest.mocked(readClipboardForDetection).mockClear();
  jest.mocked(navigationRef.dispatch).mockClear();

  await resume(hook, true);

  expect(readClipboardForDetection).not.toHaveBeenCalled();
  expect(navigationRef.dispatch).not.toHaveBeenCalled();
});

it('keeps a blocked read pending across activations', async () => {
  jest.mocked(readClipboardForDetection).mockResolvedValue({ content: undefined, pasteBlocked: true });
  const hook = renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(1);

  for (let activation = 0; activation < 2; activation++) {
    act(() => hook.result.current.onLeaveForeground('inactive'));
    act(() => hook.result.current.onEnterForeground('inactive'));
    await flush();
  }
  expect(readClipboardForDetection).toHaveBeenCalledTimes(3);
});

it('handles activation arriving before the blocked read resolves', async () => {
  let finishRead!: (result: { content: undefined; pasteBlocked: boolean }) => void;
  jest.mocked(readClipboardForDetection).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finishRead = resolve;
      }),
  );
  const hook = renderHook(useClipboardDetection, { initialProps: true });

  await flush();
  act(() => hook.result.current.onLeaveForeground('inactive'));
  act(() => hook.result.current.onEnterForeground('inactive'));
  await act(async () => finishRead({ content: undefined, pasteBlocked: true }));

  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
  expect(navigationRef.dispatch).toHaveBeenCalledWith(expect.objectContaining({ name: 'ClipboardDetected' }));
});

it('checks for a payment on a native clipboard event and unsubscribes on unmount', async () => {
  jest.mocked(readClipboardForDetection).mockResolvedValueOnce({ content: undefined, pasteBlocked: false });
  const hook = renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  expect(navigationRef.dispatch).not.toHaveBeenCalled();

  act(onClipboardChange);
  await flush();

  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
  expect(navigationRef.dispatch).toHaveBeenCalledWith(expect.objectContaining({ name: 'ClipboardDetected' }));
  hook.unmount();
  expect(removeClipboardListener).toHaveBeenCalledTimes(1);
});

it('discards a stale read and checks the latest clipboard after a native change', async () => {
  let finishRead!: (result: { content: string; pasteBlocked: boolean }) => void;
  jest
    .mocked(readClipboardForDetection)
    .mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finishRead = resolve;
        }),
    )
    .mockResolvedValueOnce({ content: 'ordinary text', pasteBlocked: false });
  renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  act(onClipboardChange);
  await act(async () => finishRead({ content: P2WPKH, pasteBlocked: false }));

  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
  expect(navigationRef.dispatch).not.toHaveBeenCalled();
});

it('skips the launch read only when the launch notification actually navigated', async () => {
  jest.mocked(waitForLaunchNotificationNavigated).mockResolvedValueOnce(true);
  renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  expect(readClipboardForDetection).not.toHaveBeenCalled();
  expect(navigationRef.dispatch).not.toHaveBeenCalled();
});

it('still reads the clipboard when a launch notification payload does not navigate', async () => {
  jest.mocked(getInitialNotification).mockResolvedValueOnce({} as Awaited<ReturnType<typeof getInitialNotification>>);
  jest.mocked(waitForLaunchNotificationNavigated).mockResolvedValueOnce(false);
  renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(1);
  expect(navigationRef.dispatch).toHaveBeenCalledWith(expect.objectContaining({ name: 'ClipboardDetected' }));
});

it('retries a blocked paste while remaining active', async () => {
  jest.useFakeTimers();
  jest.mocked(readClipboardForDetection).mockResolvedValueOnce({ content: undefined, pasteBlocked: true });
  renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(1);

  await act(async () => {
    await jest.advanceTimersByTimeAsync(800);
  });
  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
  expect(navigationRef.dispatch).toHaveBeenCalledWith(expect.objectContaining({ name: 'ClipboardDetected' }));
  jest.useRealTimers();
});

it('cancels an in-flight clipboard offer when a notification-open event arrives late', async () => {
  let finishRead!: (result: { content: string; pasteBlocked: boolean }) => void;
  jest.mocked(readClipboardForDetection).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finishRead = resolve;
      }),
  );
  const hook = renderHook(useClipboardDetection, { initialProps: true });
  await flush();

  act(() => hook.result.current.onNotificationOpened());
  await act(async () => finishRead({ content: P2WPKH, pasteBlocked: false }));

  expect(navigationRef.dispatch).not.toHaveBeenCalled();
});

it('dismisses a clipboard sheet before handling a notification tap', async () => {
  const hook = renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  jest.mocked(navigationRef.getCurrentRoute).mockReturnValue({ name: 'ClipboardDetected', key: 'ClipboardDetected' });

  act(() => hook.result.current.onNotificationOpened());

  expect(navigationRef.goBack).toHaveBeenCalledTimes(1);
});

it('checks a new clipboard value after the focused sheet closes', async () => {
  renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  jest.mocked(navigationRef.dispatch).mockClear();
  jest.mocked(isClipboardSheetFocused).mockReturnValue(true);
  jest.mocked(navigationRef.getCurrentRoute).mockReturnValue({ name: 'ClipboardDetected', key: 'ClipboardDetected' });
  act(onClipboardChange);
  await flush();
  expect(navigationRef.dispatch).not.toHaveBeenCalled();

  jest.mocked(isClipboardSheetFocused).mockReturnValue(false);
  jest.mocked(navigationRef.getCurrentRoute).mockReturnValue({ name: 'WalletsList', key: 'WalletsList' });
  act(onNavigationState);
  await flush();
  expect(navigationRef.dispatch).toHaveBeenCalledWith(expect.objectContaining({ name: 'ClipboardDetected' }));
});
