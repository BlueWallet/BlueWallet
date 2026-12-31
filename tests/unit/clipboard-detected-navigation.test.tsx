import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import ClipboardDetected from '../../screen/ClipboardDetected';
import DeeplinkSchemaMatch from '../../class/deeplink-schema-match';

const goBack = jest.fn();
const dispatch = jest.fn();
jest.mock('../../blue_modules/hapticFeedback', () => ({
  ...jest.requireActual('../../blue_modules/hapticFeedback'),
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ goBack, dispatch }),
  useRoute: () => ({ params: { payload: 'bitcoin:test-address', contentHash: 'test-hash' } }),
  useFocusEffect: () => {},
}));
jest.mock('../../NavigationService', () => ({
  getCurrentWalletID: jest.fn(() => 'on-screen-wallet'),
  navigationRef: { isReady: () => true, getRootState: () => ({ key: 'root' }) },
}));
jest.mock('../../navigation/navigationGuard', () => ({
  findNavigatorKeyForRoute: jest.fn(() => 'detail-stack-key'),
}));
jest.mock('../../class/deeplink-schema-match', () => ({
  __esModule: true,
  default: { navigationRouteFor: jest.fn((_input, callback) => callback(['SendDetailsRoot', { address: 'test-address' }])) },
}));
jest.mock('../../blue_modules/clipboard', () => ({
  setLastSeenClipboardHash: jest.fn(async () => {}),
  setClipboardSheetFocused: jest.fn(),
}));
jest.mock('../../hooks/context/useStorage', () => ({ useStorage: () => ({ wallets: [] }) }));
jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock('../../components/Button', () => 'Button');
jest.mock('../../components/ClipboardDetectedItem', () => 'ClipboardDetectedItem');
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));

it('pops the sheet and opens payment with a guarded navigate', () => {
  const screen = render(<ClipboardDetected />);
  fireEvent.press(screen.getByTestId('ClipboardDetectedUse'));
  expect(goBack).toHaveBeenCalled();
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
    type: 'NAVIGATE',
    payload: expect.objectContaining({ name: 'SendDetailsRoot', params: { address: 'test-address' } }),
  }));
  expect(DeeplinkSchemaMatch.navigationRouteFor).toHaveBeenCalledWith(
    expect.anything(),
    expect.any(Function),
    expect.objectContaining({ preferredWalletID: 'on-screen-wallet' }),
  );
});

it('opens a drawer destination in its existing navigator instead of pushing DrawerRoot', () => {
  jest.mocked(DeeplinkSchemaMatch.navigationRouteFor).mockImplementationOnce((_event, complete) => {
    complete(['LnurlAuth', { lnurl: 'lnurl' }]);
  });
  const screen = render(<ClipboardDetected />);
  fireEvent.press(screen.getByTestId('ClipboardDetectedUse'));
  expect(goBack).toHaveBeenCalled();
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
    type: 'NAVIGATE',
    payload: expect.objectContaining({ name: 'LnurlAuth', params: { lnurl: 'lnurl' } }),
    target: 'detail-stack-key',
  }));
  expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({
    payload: expect.objectContaining({ name: 'DrawerRoot' }),
  }));
});
