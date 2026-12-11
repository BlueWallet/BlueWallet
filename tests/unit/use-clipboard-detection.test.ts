import { act, renderHook } from '@testing-library/react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { AppState, AppStateStatus } from 'react-native';

import { getLastSeenClipboardHash, readClipboardForDetection, setLastSeenClipboardHash } from '../../blue_modules/clipboard';
import { hashClipboardContent } from '../../blue_modules/clipboardPayment';
import triggerHapticFeedback from '../../blue_modules/hapticFeedback';
import useClipboardDetection from '../../hooks/useClipboardDetection';

const mockNavigate = jest.fn();
const mockDispatch = jest.fn();
const mockGoBack = jest.fn();
let mockCurrentRoute = 'DrawerRoot';
const mockGetState = () => ({ index: 0, routes: [{ name: mockCurrentRoute, key: 'route-key', params: { revision: 0 } }] });
const mockNavigation = { navigate: mockNavigate, dispatch: mockDispatch, goBack: mockGoBack, getState: mockGetState };
jest.mock('@react-navigation/native', () => ({
  CommonActions: { setParams: (params: unknown) => ({ type: 'SET_PARAMS', payload: { params } }) },
  useNavigation: () => mockNavigation,
  useNavigationState: (selector: (state: unknown) => unknown) => selector(mockGetState()),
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
  HapticFeedbackTypes: { ImpactLight: 'impactLight', NotificationWarning: 'notificationWarning' },
}));
jest.mock('../../blue_modules/environment', () => ({ isDesktop: false }));
jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({ wallets: [{ chain: 'ONCHAIN', isAddressValid: () => true, weOwnAddress: () => false }] }),
}));
const P2WPKH = 'bc1qykcp2x3djgdtdwelxn9z4j2y956npte0a4sref';

let clipboardListener: (() => void) | undefined;
let appStateListener: ReturnType<typeof useClipboardDetection> | undefined;
const renderClipboardDetection = (enabled: boolean) => {
  const hook = renderHook(useClipboardDetection, { initialProps: enabled });
  appStateListener = hook.result.current;
  return hook;
};
const removeListener = jest.fn();
const flush = async () => {
  await act(async () => {});
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getLastSeenClipboardHash).mockResolvedValue(undefined);
  clipboardListener = undefined;
  appStateListener = undefined;
  (AppState as { currentState: AppStateStatus }).currentState = 'active';
  jest.spyOn(Clipboard, 'addListener').mockImplementation(listener => {
    clipboardListener = listener;
    return { remove: removeListener } as never;
  });
  jest.mocked(readClipboardForDetection).mockResolvedValue({ content: P2WPKH, pasteBlocked: false });
  mockCurrentRoute = 'DrawerRoot';
});

it('checks the clipboard when enabled and when it changes', async () => {
  const hook = renderClipboardDetection(true);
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
  renderClipboardDetection(false);
  await flush();
  expect(Clipboard.addListener).not.toHaveBeenCalled();
  expect(readClipboardForDetection).not.toHaveBeenCalled();
});

it('coalesces changes while a read is in flight and unsubscribes on unmount', async () => {
  const hook = renderClipboardDetection(true);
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
  renderClipboardDetection(true);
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
  renderClipboardDetection(true);
  await flush();
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(triggerHapticFeedback).toHaveBeenCalledWith('notificationWarning');
  expect(mockDispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'SET_PARAMS',
      source: 'route-key',
      payload: { params: expect.objectContaining({ payload: P2WPKH }) },
    }),
  );
});

it('defers reads while inactive until the app becomes active', async () => {
  (AppState as { currentState: AppStateStatus }).currentState = 'inactive';
  renderClipboardDetection(true);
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
  renderClipboardDetection(true);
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

it('rechecks on activation when a successful read finished while inactive', async () => {
  let finishRead!: (value: { content: string; pasteBlocked: boolean }) => void;
  jest.mocked(readClipboardForDetection).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finishRead = resolve;
      }),
  );
  renderClipboardDetection(true);
  act(() => appStateListener?.('inactive'));
  await act(async () => finishRead({ content: P2WPKH, pasteBlocked: false }));
  expect(mockNavigate).not.toHaveBeenCalled();

  act(() => appStateListener?.('active'));
  await flush();
  expect(mockNavigate).toHaveBeenCalledWith('ClipboardDetected', expect.objectContaining({ payload: P2WPKH }));
});

it('retries a blocked paste once on activation without polling', async () => {
  jest.mocked(readClipboardForDetection).mockResolvedValue({ content: undefined, pasteBlocked: true });
  renderClipboardDetection(true);
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(1);
  act(() => {
    appStateListener?.('inactive');
    appStateListener?.('active');
  });
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
  act(() => {
    appStateListener?.('inactive');
    appStateListener?.('active');
  });
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
});

it('detects content when the app becomes active after a blocked paste', async () => {
  jest
    .mocked(readClipboardForDetection)
    .mockResolvedValueOnce({ content: undefined, pasteBlocked: true })
    .mockResolvedValueOnce({ content: P2WPKH, pasteBlocked: false });
  renderClipboardDetection(true);
  await flush();
  expect(mockNavigate).not.toHaveBeenCalled();
  act(() => {
    appStateListener?.('inactive');
    appStateListener?.('active');
  });
  await flush();
  expect(mockNavigate).toHaveBeenCalledWith('ClipboardDetected', expect.objectContaining({ payload: P2WPKH }));
});

it('retries a blocked in-flight read after an activation transition', async () => {
  let finishRead!: (value: { content: string | undefined; pasteBlocked: boolean }) => void;
  jest
    .mocked(readClipboardForDetection)
    .mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finishRead = resolve;
        }),
    )
    .mockResolvedValueOnce({ content: P2WPKH, pasteBlocked: false });
  renderClipboardDetection(true);
  await flush();
  act(() => {
    appStateListener?.('inactive');
    appStateListener?.('active');
  });
  await act(async () => {
    finishRead({ content: undefined, pasteBlocked: true });
  });
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
  expect(mockNavigate).toHaveBeenCalledWith('ClipboardDetected', expect.objectContaining({ payload: P2WPKH }));
});

it('starts a read immediately after a clipboard event', async () => {
  renderClipboardDetection(true);
  await flush();
  act(() => clipboardListener?.());
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
});

it('checks on resume when native clipboard notifications are unavailable', async () => {
  jest.mocked(Clipboard.addListener).mockImplementationOnce(() => {
    throw new Error('unsupported');
  });
  renderClipboardDetection(true);
  await flush();
  act(() => {
    appStateListener?.('background');
    appStateListener?.('active');
  });
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
});

it('skips a notification resume and reads again on the next ordinary resume', async () => {
  jest.mocked(readClipboardForDetection).mockResolvedValueOnce({ content: undefined, pasteBlocked: false });
  renderClipboardDetection(true);
  await flush();

  act(() => {
    appStateListener?.('background');
    clipboardListener?.();
  });
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(1);
  act(() => appStateListener?.('active', true));
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(1);
  expect(mockNavigate).not.toHaveBeenCalled();

  act(() => {
    appStateListener?.('background');
    appStateListener?.('active');
  });
  await flush();
  expect(mockNavigate).toHaveBeenCalledWith('ClipboardDetected', expect.objectContaining({ payload: P2WPKH }));
});

it('does not rewrite the last-seen hash when clipboard content is unchanged', async () => {
  jest.mocked(getLastSeenClipboardHash).mockResolvedValue(hashClipboardContent(P2WPKH));
  renderClipboardDetection(true);
  await flush();
  expect(setLastSeenClipboardHash).not.toHaveBeenCalled();
  expect(mockNavigate).not.toHaveBeenCalled();
});

it('checks newly changed content after a blocked paste exhausted its retry', async () => {
  jest
    .mocked(readClipboardForDetection)
    .mockResolvedValueOnce({ content: undefined, pasteBlocked: true })
    .mockResolvedValueOnce({ content: undefined, pasteBlocked: true })
    .mockResolvedValueOnce({ content: P2WPKH, pasteBlocked: false });
  renderClipboardDetection(true);
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(1);
  act(() => {
    appStateListener?.('inactive');
    appStateListener?.('active');
  });
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
  act(() => clipboardListener?.());
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(3);
  expect(mockNavigate).toHaveBeenCalledWith('ClipboardDetected', expect.objectContaining({ payload: P2WPKH }));
});

it('rechecks after a real background transition during a pending read', async () => {
  let finishRead!: (value: { content: string | undefined; pasteBlocked: boolean }) => void;
  jest
    .mocked(readClipboardForDetection)
    .mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finishRead = resolve;
        }),
    )
    .mockResolvedValueOnce({ content: P2WPKH, pasteBlocked: false });
  renderClipboardDetection(true);
  await flush();
  act(() => {
    appStateListener?.('background');
    appStateListener?.('active');
  });
  await act(async () => {
    finishRead({ content: 'old text', pasteBlocked: false });
  });
  await flush();
  expect(readClipboardForDetection).toHaveBeenCalledTimes(2);
  expect(mockNavigate).toHaveBeenCalledWith('ClipboardDetected', expect.objectContaining({ payload: P2WPKH }));
});
