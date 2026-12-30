import AsyncStorage from '@react-native-async-storage/async-storage';
import { isReadClipboardAllowed } from '../../blue_modules/clipboard';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));
jest.mock('@react-native-clipboard/clipboard', () => ({}));

beforeEach(() => jest.clearAllMocks());

it('defaults clipboard reading to off when no preference is saved', async () => {
  jest.mocked(AsyncStorage.getItem).mockResolvedValue(null);
  expect(await isReadClipboardAllowed()).toBe(false);
  expect(AsyncStorage.setItem).toHaveBeenCalledWith('ClipboardReadAllowed', 'false');
});

it.each([
  ['true', true],
  ['false', false],
])('preserves the saved preference %s', async (stored, expected) => {
  jest.mocked(AsyncStorage.getItem).mockResolvedValue(stored as string);
  expect(await isReadClipboardAllowed()).toBe(expected);
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
});
