import { act, renderHook } from '@testing-library/react-native';
import { request, RESULTS } from 'react-native-permissions';
import {
  completeScanQRCode,
  retainScanResult,
  takeScanResult,
  scannerDidMount,
  scannerRemoved,
  scanNavigationFailed,
  useScanQRCode,
} from '../../hooks/useScanQRCode';

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: jest.fn(() => ({ getParent: mockGetParent })),
}));
const mockDispatch = jest.fn();
const mockGetParent = jest.fn<{ dispatch: typeof mockDispatch } | undefined, []>(() => ({ dispatch: mockDispatch }));

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  jest.mocked(request).mockResolvedValue(RESULTS.GRANTED);
});
afterEach(() => jest.useRealTimers());

async function startScan(scan: ReturnType<typeof useScanQRCode>) {
  let promise!: ReturnType<typeof scan>;
  await act(async () => {
    promise = scan({ showFileImportButton: true });
    await Promise.resolve();
  });
  const [action] = mockDispatch.mock.calls[0];
  const {
    payload: { name, params },
    navigationGuardValidated,
  } = action;
  expect(navigationGuardValidated).toBe(true);
  return { promise, name, params, id: params.requestId as string };
}

test('returns a scan once the modal closes without putting data in navigation state', async () => {
  const hook = renderHook(useScanQRCode);
  const { promise, name, params, id } = await startScan(hook.result.current);
  expect(mockGetParent).toHaveBeenCalledWith('RootStack');
  expect(name).toBe('ScanQRCode');
  expect(params).toEqual({ requestId: id, showFileImportButton: true });
  expect(completeScanQRCode(id, 'secret', true)).toBe(true);
  expect(completeScanQRCode(id, 'duplicate', false)).toBe(false);
  const pendingTimers = jest.getTimerCount();
  scannerRemoved(id);
  expect(jest.getTimerCount()).toBe(pendingTimers);
  await expect(promise).resolves.toEqual({ status: 'scanned', data: 'secret', isBBQR: true });
  hook.unmount();
});

test('settles dismissal and rejects another request while scanning', async () => {
  const hook = renderHook(useScanQRCode);
  const { promise, id } = await startScan(hook.result.current);
  await expect(hook.result.current()).resolves.toEqual({ status: 'busy' });
  scannerRemoved(id);
  expect(completeScanQRCode(id, 'late camera frame', true)).toBe(false);
  await expect(promise).resolves.toEqual({ status: 'cancelled' });
  hook.unmount();
});

test('settles when the caller unmounts while the scanner is being opened', async () => {
  const hook = renderHook(useScanQRCode);
  let authorize!: () => void;
  jest.mocked(request).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        authorize = () => resolve(RESULTS.GRANTED);
      }),
  );
  const promise = hook.result.current();
  expect(request).toHaveBeenCalledTimes(1);
  expect(mockDispatch).not.toHaveBeenCalled();
  hook.unmount();

  await act(async () => authorize());
  await expect(promise).resolves.toEqual({ status: 'cancelled' });
  expect(mockDispatch).not.toHaveBeenCalled();
});

test('reports unavailable when the root navigator is absent', async () => {
  mockGetParent.mockReturnValueOnce(undefined);
  const hook = renderHook(useScanQRCode);
  await expect(hook.result.current()).resolves.toEqual({ status: 'unavailable' });
  expect(mockDispatch).not.toHaveBeenCalled();
  hook.unmount();
});

test('reports unavailable when navigation fails', async () => {
  const hook = renderHook(useScanQRCode);
  mockDispatch.mockImplementationOnce(() => {
    throw new Error('navigation failed');
  });
  await expect(hook.result.current()).resolves.toEqual({ status: 'unavailable' });
  hook.unmount();
});

test('settles when requesting camera permission fails before dispatch', async () => {
  const hook = renderHook(useScanQRCode);
  jest.mocked(request).mockRejectedValueOnce(new Error('permission failed'));
  await expect(hook.result.current()).resolves.toEqual({ status: 'unavailable' });
  expect(mockDispatch).not.toHaveBeenCalled();
  hook.unmount();
});

test('dismisses the matching scanner when its caller unmounts', async () => {
  const hook = renderHook(useScanQRCode);
  const { promise, id } = await startScan(hook.result.current);
  const close = jest.fn();
  scannerDidMount(id, close);
  hook.unmount();
  await expect(promise).resolves.toEqual({ status: 'cancelled' });
  expect(close).toHaveBeenCalledTimes(1);
});

test('settles an unhandled navigation action', async () => {
  const hook = renderHook(useScanQRCode);
  const { promise, id } = await startScan(hook.result.current);
  scanNavigationFailed(id);
  await expect(promise).resolves.toEqual({ status: 'unavailable' });
  hook.unmount();
});

test('ignores results and removal events from another request', async () => {
  const hook = renderHook(useScanQRCode);
  const { promise, id } = await startScan(hook.result.current);
  expect(completeScanQRCode('other', 'secret', false)).toBe(false);
  scannerRemoved('other');
  await expect(hook.result.current()).resolves.toEqual({ status: 'busy' });
  scannerRemoved(id);
  await expect(promise).resolves.toEqual({ status: 'cancelled' });
  hook.unmount();
});

test('forwarded scan data can be consumed once and unclaimed data expires', () => {
  const id = retainScanResult('private data');
  expect(takeScanResult(id)).toBe('private data');
  expect(takeScanResult(id)).toBeUndefined();
  const expired = retainScanResult('another secret');
  act(() => jest.advanceTimersByTime(60_000));
  expect(takeScanResult(expired)).toBeUndefined();
});

test('the next scan has its own BBQR metadata and can start immediately', async () => {
  const hook = renderHook(useScanQRCode);
  const first = await startScan(hook.result.current);
  expect(completeScanQRCode(first.id, 'BBQR PSBT', true)).toBe(true);
  scannerRemoved(first.id);
  await expect(first.promise).resolves.toEqual({ status: 'scanned', data: 'BBQR PSBT', isBBQR: true });

  mockDispatch.mockClear();
  const second = await startScan(hook.result.current);
  expect(completeScanQRCode(second.id, 'plain wallet', false)).toBe(true);
  scannerRemoved(second.id);
  await expect(second.promise).resolves.toEqual({ status: 'scanned', data: 'plain wallet', isBBQR: false });
  hook.unmount();
});
