import { receiveSheetOptions } from '../../components/navigationStyle';

let mockIsPhone = false;
let mockIsIOS26OrHigher = false;
jest.mock('../../blue_modules/environment', () => ({
  isDesktop: false,
  get isIOS26OrHigher() {
    return mockIsIOS26OrHigher;
  },
  get isPhone() {
    return mockIsPhone;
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

it('keeps the classic close control on iPad and Mac when the sidebar is closed', () => {
  mockIsPhone = false;
  expect(options().headerRight).toBeDefined();
  expect(options().unstable_headerRightItems).toBeUndefined();
});

it.each([false, true])('uses native header items on iPhones regardless of iOS 26 (%s)', isIOS26OrHigher => {
  mockIsPhone = true;
  mockIsIOS26OrHigher = isIOS26OrHigher;
  expect(options().unstable_headerRightItems).toBeDefined();
});

it('clears an inherited header-left control on receive sheets', () => {
  expect(options()).toHaveProperty('headerLeft', undefined);
});
