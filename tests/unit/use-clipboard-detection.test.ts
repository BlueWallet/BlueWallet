import { act, renderHook } from '@testing-library/react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { AppState, AppStateStatus } from 'react-native';

import { readClipboardForDetection } from '../../blue_modules/clipboard';
import useClipboardDetection from '../../hooks/useClipboardDetection';

const mockNavigate = jest.fn();
const mockDispatch = jest.fn();
const mockGoBack = jest.fn();
let mockCurrentRoute = 'DrawerRoot';
const mockNavigation = { navigate: mockNavigate, dispatch: mockDispatch, goBack: mockGoBack };
jest.mock('@react-navigation/native', () => ({
  CommonActions: { setParams: (params: unknown) => ({ type: 'SET_PARAMS', payload: { params } }) },
  useNavigation: () => mockNavigation,
  useNavigationState: (selector: (state: unknown) => unknown) =>
    selector({ index: 0, routes: [{ name: mockCurrentRoute, key: 'route-key' }] }),
}));
jest.mock('../../blue_modules/clipboard', () => ({
  readClipboardForDetection: jest.fn(),
  getLastSeenClipboardHash: jest.fn(async () => undefined),
  setLastSeenClipboardHash: jest.fn(async () => {}),
}));
jest.mock('../../NavigationService', () => ({ navigationRef: {} }));
jest.mock('../../blue_modules/hapticFeedback', () => ({
  __esModule: true,
  default: jest.fn(),
  HapticFeedbackTypes: { ImpactLight: 'impactLight' },
}));
jest.mock('../../blue_modules/environment', () => ({ isDesktop: false }));
jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({ wallets: [{ chain: 'ONCHAIN', isAddressValid: () => true, weOwnAddress: () => false }] }),
}));
const P2WPKH = 'bc1qykcp2x3djgdtdwelxn9z4j2y956npte0a4sref';

let clipboardListener: (() => void) | undefined;
let appStateListener: ((state: AppStateStatus) => void) | undefined;
const removeAppStateListener = jest.fn();
const removeListener = jest.fn();
const flush = async () => {
  await act(async () => {});
};

beforeEach(() => {
  jest.clearAllMocks();
  clipboardListener = undefined;
  appStateListener = undefined;
  (AppState as { currentState: AppStateStatus }).currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    appStateListener = listener as (state: AppStateStatus) => void;
    return { remove: removeAppStateListener } as never;
  });
  jest.spyOn(Clipboard, 'addListener').mockImplementation(listener => {
    clipboardListener = listener;
    return { remove: removeListener } as never;
  });
  jest.mocked(readClipboardForDetection).mockResolvedValue({ content: P2WPKH, pasteBlocked: false });
  mockCurrentRoute = 'DrawerRoot';
});

it('checks the clipboard when enabled and when it changes', async () => {
  const hook = renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(1);
  expect(mockNavigate).toHaveBeenCalledWith('ClipboardDetected', expect.objectContaining({ payload: P2WPKH }));

  act(() => clipboardListener?.());
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
  hook.unmount();
  expect(removeListener).toHaveBeenCalledTimes(1);
});

it('does not subscribe or read when disabled', async () => {
  renderHook(useClipboardDetection, { initialProps: false });
  await flush();
  expect(Clipboard.addListener).not.toHaveBeenCalled();
  expect(readClipboardForDetection).not.toHaveBeenCalled();
});

it('coalesces changes while a read is in flight and unsubscribes on unmount', async () => {
  const hook = renderHook(useClipboardDetection, { initialProps: true });
  act(() => {
    clipboardListener?.();
    clipboardListener?.();
  });
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
  hook.unmount();
  expect(removeListener).toHaveBeenCalledTimes(1);
});

it('reads the latest clipboard content when it changes during a pending read', async () => {
  let finishRead!: (value: { content: string; pasteBlocked: boolean }) => void;
  jest
    .mocked(readClipboardForDetection)
    .mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finishRead = resolve;
        }),
    )
    .mockResolvedValueOnce({ content: P2WPKH, pasteBlocked: false });
  renderHook(useClipboardDetection, { initialProps: true });
  await flush();

  act(() => clipboardListener?.());
  await flush();
  await act(async () => {
    finishRead({ content: 'old content', pasteBlocked: false });
  });
  await flush();

  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
  expect(mockNavigate).toHaveBeenCalledWith('ClipboardDetected', expect.objectContaining({ payload: P2WPKH }));
});

it('updates the current clipboard sheet when new payment data is read', async () => {
  mockCurrentRoute = 'ClipboardDetected';
  renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(mockDispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'SET_PARAMS',
      source: 'route-key',
      payload: { params: expect.objectContaining({ payload: P2WPKH }) },
    }),
  );
});

it('checks again when returning from another split view app without a clipboard event', async () => {
  jest
    .mocked(readClipboardForDetection)
    .mockResolvedValueOnce({ content: 'ordinary text', pasteBlocked: false })
    .mockResolvedValueOnce({ content: P2WPKH, pasteBlocked: false });
  const hook = renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  expect(mockNavigate).not.toHaveBeenCalled();
  act(() => appStateListener?.('inactive'));
  act(() => appStateListener?.('active'));
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
  expect(mockNavigate).toHaveBeenCalledWith('ClipboardDetected', expect.objectContaining({ payload: P2WPKH }));
  hook.unmount();
  expect(removeAppStateListener).toHaveBeenCalled();
});

it('defers reads while inactive until the app becomes active', async () => {
  (AppState as { currentState: AppStateStatus }).currentState = 'inactive';
  renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  expect(readClipboardForDetection).not.toHaveBeenCalled();
  act(() => appStateListener?.('active'));
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(1);
});

it('does not schedule another read for a paste prompt while a read is in flight', async () => {
  let finishRead!: (value: { content: string; pasteBlocked: boolean }) => void;
  jest.mocked(readClipboardForDetection).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finishRead = resolve;
      }),
  );
  renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  act(() => {
    appStateListener?.('inactive');
    appStateListener?.('active');
  });
  await act(async () => {
    finishRead({ content: P2WPKH, pasteBlocked: false });
  });
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(1);
  expect(mockNavigate).toHaveBeenCalledWith('ClipboardDetected', expect.objectContaining({ payload: P2WPKH }));
});

it('retries a blocked paste at most once after the app becomes active', async () => {
  jest.mocked(readClipboardForDetection).mockResolvedValue({ content: undefined, pasteBlocked: true });
  renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  act(() => {
    appStateListener?.('inactive');
    appStateListener?.('active');
  });
  await flush();
  act(() => {
    appStateListener?.('inactive');
    appStateListener?.('active');
  });
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
});

it('detects content after a blocked paste is allowed', async () => {
  jest
    .mocked(readClipboardForDetection)
    .mockResolvedValueOnce({ content: undefined, pasteBlocked: true })
    .mockResolvedValueOnce({ content: P2WPKH, pasteBlocked: false });
  renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  act(() => {
    appStateListener?.('inactive');
    appStateListener?.('active');
  });
  await flush();
  expect(mockNavigate).toHaveBeenCalledWith('ClipboardDetected', expect.objectContaining({ payload: P2WPKH }));
});

it('starts a read immediately after a clipboard event', async () => {
  renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  act(() => clipboardListener?.());
  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
  await flush();
});

it('checks on activation when native clipboard notifications are unavailable', async () => {
  jest.mocked(Clipboard.addListener).mockImplementationOnce(() => {
    throw new Error('unsupported');
  });
  renderHook(useClipboardDetection, { initialProps: true });
  await flush();
  act(() => {
    appStateListener?.('inactive');
    appStateListener?.('active');
  });
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
});
