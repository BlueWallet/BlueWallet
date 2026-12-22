import React from 'react';
import { Pressable } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import WalletsAddMultisigProvideMnemonicsSheet from '../../screen/wallets/WalletsAddMultisigProvideMnemonicsSheet';

const mockDispatch = jest.fn();
const mockGoBack = jest.fn();
let mockBeforeRemove: (() => void) | undefined;
const mockNavigation = {
  dispatch: mockDispatch,
  goBack: mockGoBack,
  addListener: jest.fn((_name: string, callback: () => void) => {
    mockBeforeRemove = callback;
    return () => {
      mockBeforeRemove = undefined;
    };
  }),
};
const mockRetainScanResult = jest.fn((_data: string) => 'scan-result-id');
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: {} }),
}));
jest.mock('../../hooks/useScanQRCode', () => ({ retainScanResult: (data: string) => mockRetainScanResult(data) }));
jest.mock('../../hooks/useKeyboard', () => ({ useKeyboard: () => ({ isVisible: false }) }));
jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock('../../components/SheetHeader', () => ({
  __esModule: true,
  default: ({ onClose }: { onClose: () => void }) => <Pressable testID="close-sheet" onPress={onClose} />,
  useSheetBottomPadding: () => 0,
}));
jest.mock('../../components/AddressInputScanButton', () => ({ AddressInputScanButton: 'AddressInputScanButton' }));
jest.mock('../../components/BlueFormLabel', () => 'BlueFormLabel');
jest.mock('../../components/BlueFormMultiInput', () => 'BlueFormMultiInput');
jest.mock('../../components/BlueTextCentered', () => 'BlueTextCentered');
jest.mock('../../components/BlueSpacing', () => ({ BlueSpacing20: 'BlueSpacing20' }));
jest.mock('../../components/Button', () => 'Button');
jest.mock('../../components/SheetKeyboardForm', () => 'SheetKeyboardForm');
jest.mock('../../components/DismissKeyboardInputAccessory', () => ({ DismissKeyboardInputAccessoryViewID: 'accessory' }));
jest.mock('../../components/DoneAndDismissKeyboardInputAccessory', () => ({
  DoneAndDismissKeyboardInputAccessoryViewID: 'accessory',
  DoneAndDismissKeyboardInputAccessory: 'DoneAndDismissKeyboardInputAccessory',
}));

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

test('closing the sheet cancels a pending scan import', () => {
  const view = render(<WalletsAddMultisigProvideMnemonicsSheet />);
  fireEvent(view.getByTestId('ScanOrOpenFile'), 'onChangeText', 'scanned seed');
  fireEvent.press(view.getByTestId('close-sheet'));
  act(() => jest.runAllTimers());
  expect(mockGoBack).toHaveBeenCalledTimes(1);
  expect(mockRetainScanResult).not.toHaveBeenCalled();
  expect(mockDispatch).not.toHaveBeenCalled();
});

test('a navigation removal cancels a pending scan import', () => {
  const view = render(<WalletsAddMultisigProvideMnemonicsSheet />);
  fireEvent(view.getByTestId('ScanOrOpenFile'), 'onChangeText', 'scanned seed');
  act(() => mockBeforeRemove?.());
  act(() => jest.runAllTimers());
  expect(mockRetainScanResult).not.toHaveBeenCalled();
  expect(mockDispatch).not.toHaveBeenCalled();
});

test('unmounting the sheet cancels a pending scan import', () => {
  const view = render(<WalletsAddMultisigProvideMnemonicsSheet />);
  fireEvent(view.getByTestId('ScanOrOpenFile'), 'onChangeText', 'scanned seed');
  view.unmount();
  act(() => jest.runAllTimers());
  expect(mockRetainScanResult).not.toHaveBeenCalled();
  expect(mockDispatch).not.toHaveBeenCalled();
});

test('an active sheet still forwards a scanned value', () => {
  const view = render(<WalletsAddMultisigProvideMnemonicsSheet />);
  fireEvent(view.getByTestId('ScanOrOpenFile'), 'onChangeText', 'scanned seed', true);
  act(() => jest.advanceTimersByTime(500));
  expect(mockRetainScanResult).toHaveBeenCalledWith('scanned seed');
  expect(mockDispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'POP_TO',
      payload: expect.objectContaining({ params: expect.objectContaining({ scanWasBBQR: true }) }),
    }),
  );
});
