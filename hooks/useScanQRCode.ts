import { useNavigation } from '@react-navigation/native';
import { useCallback, useEffect, useRef } from 'react';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { DetailViewStackParamList } from '../navigation/DetailViewStackParamList';
import { ROOT_NAVIGATOR_ID } from '../navigation/rootNavigatorId';
import { authorizeScannerNavigation } from '../navigation/navigationGuard';

export type ScanQRCodeResult = { status: 'scanned'; data: string; isBBQR: boolean } | { status: 'cancelled' | 'unavailable' | 'busy' };

type Request = {
  id: string;
  owner: object;
  resolve: (result: ScanQRCodeResult) => void;
  result?: ScanQRCodeResult;
  closeScanner?: () => void;
};

let activeRequest: Request | undefined;
let nextRequestId = 0;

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

function settle(request: Request, result: ScanQRCodeResult) {
  if (activeRequest !== request) return;
  activeRequest = undefined;
  request.result = undefined;
  request.closeScanner = undefined;
  request.resolve(result);
}

/** Called by the scanner when it has decoded a result, before dismissing itself. */
export function completeScanQRCode(id: string, data: string, isBBQR: boolean): boolean {
  if (!activeRequest || activeRequest.id !== id || activeRequest.result) return false;
  activeRequest.result = { status: 'scanned', data, isBBQR };
  return true;
}

/** Registers the scanner dismissal callback. */
export function scannerDidMount(id: string, closeScanner?: () => void): boolean {
  const request = activeRequest;
  if (!request || request.id !== id) return false;
  request.closeScanner = closeScanner;
  return true;
}

export function scanNavigationFailed(id: string) {
  const request = activeRequest;
  if (request?.id === id) settle(request, { status: 'unavailable' });
}

/** Called when the scanner is removed, including gestures and system back. */
export function scannerRemoved(id: string) {
  const request = activeRequest;
  if (request?.id === id) settle(request, request.result ?? { status: 'cancelled' });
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
    ({ showFileImportButton }: { showFileImportButton?: boolean } = {}): Promise<ScanQRCodeResult> => {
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
        const params = showFileImportButton === undefined ? { requestId: request.id } : { requestId: request.id, showFileImportButton };
        authorizeScannerNavigation(params)
          .then(action => {
            if (activeRequest === request) rootNavigation.dispatch(action);
          })
          .catch(() => settle(request, { status: 'unavailable' }));
      });
    },
    [navigation, owner],
  );
}
