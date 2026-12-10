import { act, renderHook } from '@testing-library/react-native';
import {
  completeScanQRCode,
  getScanWasBBQR,
  resetScanWasBBQR,
  retainScanResult,
  takeScanResult,
  scannerDidMount,
  scheduleScannerSettlement,
  scannerTransitionEnded,
  scanNavigationFailed,
  isScanRequestActive,
  useScanQRCode,
} from '../../hooks/useScanQRCode';

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: jest.fn(() => ({ getParent: mockGetParent })),
}));
const mockNavigate = jest.fn();
const mockGetParent = jest.fn<{ navigate: typeof mockNavigate } | undefined, []>(() => ({ navigate: mockNavigate }));

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  resetScanWasBBQR();
});
afterEach(() => jest.useRealTimers());

async function startScan(scan: ReturnType<typeof useScanQRCode>) {
  let promise!: ReturnType<typeof scan>;
  await act(async () => {
    promise = scan({ showFileImportButton: true });
    await Promise.resolve();
  });
  const [name, params] = mockNavigate.mock.calls[0];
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
  expect(getScanWasBBQR()).toBe(false);
  scannerTransitionEnded(id);
  await expect(promise).resolves.toEqual({ status: 'scanned', data: 'secret', isBBQR: true });
  expect(getScanWasBBQR()).toBe(true);
  hook.unmount();
});

test('settles dismissal and rejects another request while scanning', async () => {
  const hook = renderHook(useScanQRCode);
  const { promise, id } = await startScan(hook.result.current);
  await expect(hook.result.current()).resolves.toEqual({ status: 'busy' });
  scheduleScannerSettlement(id);
  act(() => jest.runAllTimers());
  await expect(promise).resolves.toEqual({ status: 'cancelled' });
  hook.unmount();
});

test('settles when the caller unmounts while the scanner is being opened', async () => {
  const hook = renderHook(useScanQRCode);
  const { promise, id } = await startScan(hook.result.current);
  expect(isScanRequestActive(id)).toBe(true);
  hook.unmount();
  await expect(promise).resolves.toEqual({ status: 'cancelled' });
  expect(isScanRequestActive(id)).toBe(false);
});

test('reports unavailable when the root navigator is absent', async () => {
  mockGetParent.mockReturnValueOnce(undefined);
  const hook = renderHook(useScanQRCode);
  await expect(hook.result.current()).resolves.toEqual({ status: 'unavailable' });
  expect(mockNavigate).not.toHaveBeenCalled();
  hook.unmount();
});

test('reports unavailable when navigation fails', async () => {
  const hook = renderHook(useScanQRCode);
  mockNavigate.mockImplementationOnce(() => {
    throw new Error('navigation failed');
  });
  await expect(hook.result.current()).resolves.toEqual({ status: 'unavailable' });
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

test('ignores results and transition events from another request', async () => {
  const hook = renderHook(useScanQRCode);
  const { promise, id } = await startScan(hook.result.current);
  expect(completeScanQRCode('other', 'secret', false)).toBe(false);
  scannerTransitionEnded('other');
  await expect(hook.result.current()).resolves.toEqual({ status: 'busy' });
  scannerTransitionEnded(id);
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

test('a scanner remount cancels the teardown fallback', async () => {
  const hook = renderHook(useScanQRCode);
  const { promise, id } = await startScan(hook.result.current);
  scheduleScannerSettlement(id);
  scannerDidMount(id);
  act(() => jest.runAllTimers());
  await expect(hook.result.current()).resolves.toEqual({ status: 'busy' });
  scannerTransitionEnded(id);
  await expect(promise).resolves.toEqual({ status: 'cancelled' });
  hook.unmount();
});
