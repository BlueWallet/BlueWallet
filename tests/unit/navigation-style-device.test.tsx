import { Platform } from 'react-native';
import { receiveSheetOptions } from '../../components/navigationStyle';

let mockIsIOS26OrHigher = false;
jest.mock('../../blue_modules/environment', () => ({
  isDesktop: false,
  get isIOS26OrHigher() {
    return mockIsIOS26OrHigher;
  },
}));

const options = () =>
  receiveSheetOptions('Amount')({
    barStyle: 'dark-content',
    closeImage: 1,
    colors: { foregroundColor: '#000', lightButton: '#eee' },
  } as any)({
    navigation: { getState: () => ({ index: 0 }), goBack: jest.fn() } as any,
    route: { key: 'amount', name: 'Amount', params: {} },
  });

it.each([false, true])('uses native header items on iOS regardless of iOS 26 (%s)', isIOS26OrHigher => {
  mockIsIOS26OrHigher = isIOS26OrHigher;
  expect(options().unstable_headerRightItems).toBeDefined();
});

it('keeps the regular close control on Android', () => {
  const platform = jest.replaceProperty(Platform, 'OS', 'android');
  try {
    expect(options().headerRight).toBeDefined();
    expect(options().unstable_headerRightItems).toBeUndefined();
  } finally {
    platform.restore();
  }
});

it('clears an inherited header-left control on receive sheets', () => {
  expect(options()).toHaveProperty('headerLeft', undefined);
});
