import React from 'react';
import { act, render } from '@testing-library/react-native';
import {
  CommonActions,
  createNavigationContainerRef,
  createNavigatorFactory,
  NavigationContainer,
  StackRouter,
  useNavigationBuilder,
} from '@react-navigation/native';
import WalletsAddMultisigProvideMnemonicsSheet from '../../screen/wallets/WalletsAddMultisigProvideMnemonicsSheet';
import { findNavigatorKeyForRoute } from '../../navigation/navigationGuard';

let mockScanProps: { beforePress: () => void; onChangeText: (text: string) => void };
let mockNestedNavigator: any;
let mockRootNavigator: any;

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

// Use React Navigation's real router and event scoping; only the native transition is simulated.
function TestNavigator({ initialRouteName, children }: any) {
  const { state, navigation, descriptors, NavigationContent } = useNavigationBuilder(StackRouter, { initialRouteName, children });
  React.useEffect(() => {
    if (state.routeNames.includes('WalletsAddMultisigProvideMnemonicsSheet')) mockNestedNavigator = navigation;
    if (state.routeNames.includes('AddWalletRoot')) mockRootNavigator = navigation;
  }, [navigation, state.routeNames]);
  return (
    <NavigationContent>
      {state.routes.map(route => (
        <React.Fragment key={route.key}>{descriptors[route.key].render()}</React.Fragment>
      ))}
    </NavigationContent>
  );
}
const TestStack = createNavigatorFactory(TestNavigator)();
const Empty = () => null;
const AddWalletStack = () => (
  <TestStack.Navigator initialRouteName="WalletsAddMultisigProvideMnemonicsSheet">
    <TestStack.Screen name="WalletsAddMultisigStep2" component={Empty} />
    <TestStack.Screen
      name="WalletsAddMultisigProvideMnemonicsSheet"
      component={WalletsAddMultisigProvideMnemonicsSheet}
      initialParams={{}}
    />
    <TestStack.Screen name="ScanQRCode" component={Empty} />
  </TestStack.Navigator>
);

it('waits for the focused add-wallet stack transition after its scanner closes', () => {
  const ref = createNavigationContainerRef<any>();
  render(
    <NavigationContainer ref={ref}>
      <TestStack.Navigator initialRouteName="AddWalletRoot">
        <TestStack.Screen name="AddWalletRoot" component={AddWalletStack} />
        <TestStack.Screen name="ScanQRCode" component={Empty} />
      </TestStack.Navigator>
    </NavigationContainer>,
  );
  const rootBefore = ref.getRootState();
  if (!rootBefore) throw new Error('Navigation container did not initialize');
  const nestedBefore = rootBefore.routes[0].state!;
  const sheetKey = nestedBefore.routes[nestedBefore.index ?? 0].key;
  const target = findNavigatorKeyForRoute(rootBefore, 'ScanQRCode');
  expect(target).toBe(nestedBefore.key);
  expect(target).not.toBe(rootBefore.key);

  act(() => mockScanProps.beforePress());
  act(() => ref.dispatch({ ...CommonActions.navigate('ScanQRCode'), target }));
  expect(ref.getCurrentRoute()?.name).toBe('ScanQRCode');
  act(() => ref.goBack());
  act(() => mockScanProps.onChangeText('scanned key'));
  expect(ref.getCurrentRoute()?.name).toBe('WalletsAddMultisigProvideMnemonicsSheet');

  act(() => mockRootNavigator.emit({ type: 'transitionEnd', target: rootBefore.routes[0].key, data: { closing: false } }));
  expect(ref.getCurrentRoute()?.name).toBe('WalletsAddMultisigProvideMnemonicsSheet');
  act(() => mockNestedNavigator.emit({ type: 'transitionEnd', target: sheetKey, data: { closing: false } }));
  expect(ref.getCurrentRoute()).toEqual(
    expect.objectContaining({
      name: 'WalletsAddMultisigStep2',
      params: expect.objectContaining({ onBarScanned: { data: 'scanned key' } }),
    }),
  );
});
