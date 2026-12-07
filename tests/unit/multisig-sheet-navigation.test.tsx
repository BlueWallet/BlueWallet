import React from 'react';
import { act, render } from '@testing-library/react-native';
import { StackActions } from '@react-navigation/native';
import WalletsAddMultisigProvideMnemonicsSheet from '../../screen/wallets/WalletsAddMultisigProvideMnemonicsSheet';

const mockDispatch = jest.fn();
const mockListeners: Record<string, ((event: any) => void) | undefined> = {};
const mockParent = {
  addListener: jest.fn((name: string, callback: (event: any) => void) => {
    mockListeners[name] = callback;
    return () => {
      delete mockListeners[name];
    };
  }),
};
const mockNavigation = { dispatch: mockDispatch, goBack: jest.fn(), getParent: () => mockParent };
let mockScanProps: { beforePress: () => void; onChangeText: (text: string) => void };

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: {} }),
}));
jest.mock('../../components/AddressInputScanButton', () => ({
  AddressInputScanButton: (props: typeof mockScanProps) => {
    mockScanProps = props;
    return null;
  },
}));
jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock('../../hooks/useKeyboard', () => ({ useKeyboard: () => ({ isVisible: false }) }));
jest.mock('../../components/SheetHeader', () => ({ __esModule: true, default: () => null, useSheetBottomPadding: () => 0 }));
jest.mock('../../components/SheetKeyboardForm', () => ({ children }: { children: React.ReactNode }) => <>{children}</>);
jest.mock('../../components/BlueFormLabel', () => 'BlueFormLabel');
jest.mock('../../components/BlueFormMultiInput', () => 'BlueFormMultiInput');
jest.mock('../../components/BlueTextCentered', () => 'BlueTextCentered');
jest.mock('../../components/Button', () => 'Button');
jest.mock('../../components/DoneAndDismissKeyboardInputAccessory', () => ({ DoneAndDismissKeyboardInputAccessory: () => null }));

beforeEach(() => {
  jest.clearAllMocks();
  for (const key of Object.keys(mockListeners)) delete mockListeners[key];
});

it('waits for the add-wallet screen to finish returning from the scanner', () => {
  render(<WalletsAddMultisigProvideMnemonicsSheet />);
  act(() => mockScanProps.beforePress());
  act(() => mockListeners.blur?.({}));
  act(() => mockScanProps.onChangeText('scanned key'));
  expect(mockDispatch).not.toHaveBeenCalled();
  act(() => mockListeners.transitionEnd?.({ data: { closing: true } }));
  expect(mockDispatch).not.toHaveBeenCalled();
  act(() => mockListeners.transitionEnd?.({ data: { closing: false } }));
  expect(mockDispatch).toHaveBeenCalledWith(
    StackActions.popTo('WalletsAddMultisigStep2', { onBarScanned: { data: 'scanned key' } }, { merge: true }),
  );
  act(() => mockListeners.transitionEnd?.({ data: { closing: false } }));
  expect(mockDispatch).toHaveBeenCalledTimes(1);
});

it('does not navigate on scanner cancellation and handles a later file import immediately', () => {
  render(<WalletsAddMultisigProvideMnemonicsSheet />);
  act(() => mockScanProps.beforePress());
  act(() => mockListeners.blur?.({}));
  act(() => mockListeners.transitionEnd?.({ data: { closing: false } }));
  expect(mockDispatch).not.toHaveBeenCalled();
  act(() => mockScanProps.onChangeText('file key'));
  expect(mockDispatch).toHaveBeenCalledWith(
    StackActions.popTo('WalletsAddMultisigStep2', { onBarScanned: { data: 'file key' } }, { merge: true }),
  );
});

it('handles a scan result delivered after the return transition', () => {
  render(<WalletsAddMultisigProvideMnemonicsSheet />);
  act(() => mockScanProps.beforePress());
  act(() => mockListeners.blur?.({}));
  act(() => mockListeners.transitionEnd?.({ data: { closing: false } }));
  act(() => mockScanProps.onChangeText('late key'));
  expect(mockDispatch).toHaveBeenCalledTimes(1);
});

it('handles a file result when the scanner never opened', () => {
  render(<WalletsAddMultisigProvideMnemonicsSheet />);
  act(() => mockScanProps.beforePress());
  act(() => mockScanProps.onChangeText('file key'));
  expect(mockDispatch).toHaveBeenCalledTimes(1);
});
