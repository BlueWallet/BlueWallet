import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import ClipboardDetected from '../../screen/ClipboardDetected';
import DeeplinkSchemaMatch from '../../class/deeplink-schema-match';

const goBack = jest.fn();
const replace = jest.fn();
const popTo = jest.fn();
jest.mock('../../blue_modules/hapticFeedback', () => ({
  ...jest.requireActual('../../blue_modules/hapticFeedback'),
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack, replace, popTo }),
  useRoute: () => ({ params: { payload: 'bitcoin:test-address', contentHash: 'test-hash' } }),
  useFocusEffect: () => {},
}));
jest.mock('../../NavigationService', () => ({ getCurrentWalletID: jest.fn(() => 'on-screen-wallet') }));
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

it('replaces the clipboard sheet with the payment screen', () => {
  const screen = render(<ClipboardDetected />);
  fireEvent.press(screen.getByTestId('ClipboardDetectedUse'));
  expect(replace).toHaveBeenCalledWith('SendDetailsRoot', { address: 'test-address' });
  expect(DeeplinkSchemaMatch.navigationRouteFor).toHaveBeenCalledWith(
    expect.anything(),
    expect.any(Function),
    expect.objectContaining({ preferredWalletID: 'on-screen-wallet' }),
  );
  expect(goBack).not.toHaveBeenCalled();
});

it('returns to the drawer when the payment destination is nested there', () => {
  jest.mocked(DeeplinkSchemaMatch.navigationRouteFor).mockImplementationOnce((_event, complete) => {
    complete(['LnurlAuth', { lnurl: 'lnurl' }]);
  });
  const screen = render(<ClipboardDetected />);
  fireEvent.press(screen.getByTestId('ClipboardDetectedUse'));
  expect(popTo).toHaveBeenCalledWith('DrawerRoot', {
    screen: 'DetailViewStackScreensStack',
    params: { screen: 'LnurlAuth', params: { lnurl: 'lnurl' } },
  });
});
