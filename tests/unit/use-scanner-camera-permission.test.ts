import { act, renderHook, waitFor } from '@testing-library/react-native';
import { AppState, AppStateStatus } from 'react-native';
import { check, RESULTS } from 'react-native-permissions';
import { useScannerCameraPermission } from '../../hooks/useScannerCameraPermission';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual('react').useEffect(effect, [effect]),
}));

afterEach(() => jest.restoreAllMocks());

it('refreshes permission after returning to the app and removes the listener on cleanup', async () => {
  let onAppStateChange!: (state: AppStateStatus) => void;
  const remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    onAppStateChange = listener;
    return { remove };
  });
  jest.mocked(check).mockResolvedValueOnce(RESULTS.DENIED).mockResolvedValueOnce(RESULTS.GRANTED);
  const hook = renderHook(useScannerCameraPermission);
  await waitFor(() => expect(hook.result.current).toBe(false));

  await act(async () => {
    onAppStateChange('background');
    onAppStateChange('active');
  });
  expect(check).toHaveBeenCalledTimes(2);
  expect(hook.result.current).toBe(true);
  hook.unmount();
  expect(remove).toHaveBeenCalledTimes(1);
});
