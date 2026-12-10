import { useNavigation } from '@react-navigation/native';
import { useCallback, useEffect, useRef } from 'react';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { DetailViewStackParamList } from '../navigation/DetailViewStackParamList';
import { ROOT_NAVIGATOR_ID } from '../navigation/rootNavigatorId';

export type ScanQRCodeResult = { status: 'scanned'; data: string; isBBQR: boolean } | { status: 'cancelled' | 'unavailable' | 'busy' };

type Request = {
  id: string;
  owner: object;
  resolve: (result: ScanQRCodeResult) => void;
  result?: ScanQRCodeResult;
  closeScanner?: () => void;
  fallback?: ReturnType<typeof setTimeout>;
};

let activeRequest: Request | undefined;
let nextRequestId = 0;
let scanWasBBQR = false;

// Some scan consumers hand a result from a sheet back to a screen in another
// navigator. Keep the value out of route params and discard unclaimed results.
const forwardedResults = new Map<string, { data: string; expiry: ReturnType<typeof setTimeout> }>();
export function retainScanResult(data: string): string {
  const id = String(++nextRequestId);
  const expiry = setTimeout(() => forwardedResults.delete(id), 60_000);
  forwardedResults.set(id, { data, expiry });
  return id;
}
export function takeScanResult(id: string): string | undefined {
  const result = forwardedResults.get(id);
  if (!result) return undefined;
  clearTimeout(result.expiry);
  forwardedResults.delete(id);
  return result.data;
}

// This preference belongs to the wallet-import workflow and is reset when it starts.
export const getScanWasBBQR = () => scanWasBBQR;
export const resetScanWasBBQR = () => {
  scanWasBBQR = false;
};

function settle(request: Request, result: ScanQRCodeResult) {
  if (activeRequest !== request) return;
  activeRequest = undefined;
  if (request.fallback) clearTimeout(request.fallback);
  request.result = undefined;
  if (result.status === 'scanned') scanWasBBQR ||= result.isBBQR;
  request.resolve(result);
}

/** Called by the scanner when it has decoded a result, before dismissing itself. */
export function completeScanQRCode(id: string, data: string, isBBQR: boolean): boolean {
  if (!activeRequest || activeRequest.id !== id || activeRequest.result) return false;
  activeRequest.result = { status: 'scanned', data, isBBQR };
  return true;
}

/** Called when the native dismissal transition finishes. */
export function scannerTransitionEnded(id: string) {
  const request = activeRequest;
  if (request && request.id === id) settle(request, request.result ?? { status: 'cancelled' });
}

/** Cancels a pending teardown fallback if the scanner mounts again. */
export function scannerDidMount(id: string, closeScanner?: () => void): boolean {
  const request = activeRequest;
  if (!request || request.id !== id) return false;
  if (request.fallback) clearTimeout(request.fallback);
  request.fallback = undefined;
  request.closeScanner = closeScanner;
  return true;
}

export function isScanRequestActive(id: string): boolean {
  return activeRequest?.id === id;
}

export function scanNavigationFailed(id: string) {
  const request = activeRequest;
  if (request?.id === id) settle(request, { status: 'unavailable' });
}

/** Called when the scanner is removed, including gestures and system back. */
export function scheduleScannerSettlement(id: string) {
  const request = activeRequest;
  if (!request || request.id !== id) return;
  // Native stack can unmount before emitting transitionEnd (or be reset without one).
  // Keep a fallback so the request always settles on teardown.
  if (request.fallback) clearTimeout(request.fallback);
  request.fallback = setTimeout(() => settle(request, request.result ?? { status: 'cancelled' }), 1000);
}

export function useScanQRCode() {
  const navigation = useNavigation();
  const owner = useRef({}).current;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const request = activeRequest;
      if (!request || request.owner !== owner) return;
      // Close through the scanner's own navigation object if it has mounted.
      const closeScanner = request.closeScanner;
      settle(request, { status: 'cancelled' });
      closeScanner?.();
    };
  }, [owner]);

  return useCallback(
    (options: { showFileImportButton?: boolean } = {}): Promise<ScanQRCodeResult> => {
      if (!mounted.current) return Promise.resolve({ status: 'unavailable' });
      if (activeRequest) return Promise.resolve({ status: 'busy' });
      const rootNavigation = navigation.getParent<NativeStackNavigationProp<DetailViewStackParamList> | undefined>(ROOT_NAVIGATOR_ID);
      if (!rootNavigation) return Promise.resolve({ status: 'unavailable' });

      return new Promise(resolve => {
        const request: Request = {
          id: String(++nextRequestId),
          owner,
          resolve,
        };
        activeRequest = request;
        try {
          rootNavigation.navigate('ScanQRCode', { requestId: request.id, ...options });
        } catch {
          settle(request, { status: 'unavailable' });
        }
      });
    },
    [navigation, owner],
  );
}
