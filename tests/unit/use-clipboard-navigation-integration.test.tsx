import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { NavigationContainer, createNavigatorFactory, useNavigationBuilder, StackRouter } from '@react-navigation/native';
import { AppState, AppStateStatus, Button, Text, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { getLastSeenClipboardHash, readClipboardForDetection } from '../../blue_modules/clipboard';
import { hashClipboardContent } from '../../blue_modules/clipboardPayment';
import triggerHapticFeedback from '../../blue_modules/hapticFeedback';
import useClipboardDetection from '../../hooks/useClipboardDetection';

jest.mock('../../blue_modules/clipboard', () => ({
  readClipboardForDetection: jest.fn(),
  getLastSeenClipboardHash: jest.fn(async () => undefined),
  setLastSeenClipboardHash: jest.fn(async () => {}),
}));
jest.mock('../../blue_modules/hapticFeedback', () => ({
  __esModule: true,
  default: jest.fn(),
  HapticFeedbackTypes: { ImpactLight: 'impactLight', NotificationWarning: 'notificationWarning' },
}));
jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({ wallets: [{ chain: 'ONCHAIN', isAddressValid: () => true, weOwnAddress: () => false }] }),
}));

const address = 'bc1qykcp2x3djgdtdwelxn9z4j2y956npte0a4sref';
const secondAddress = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
let onChange: (() => void) | undefined;

// Keep all stack routes mounted, as the root native stack does for its drawer screen.
const TestNavigator = ({ children, ...props }: any) => {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(StackRouter, { children, ...props });
  return (
    <NavigationContent>
      {state.routes.map((route, index) => (
        <View key={route.key} accessibilityElementsHidden={index !== state.index}>
          {descriptors[route.key].render()}
        </View>
      ))}
    </NavigationContent>
  );
};
const Stack = createNavigatorFactory(TestNavigator)();
const Drawer = () => {
  useClipboardDetection(true);
  return <Text>Wallets</Text>;
};
const Other = ({ navigation }: any) => (
  <View>
    <Button title="Back to sheet" onPress={() => navigation.goBack()} />
  </View>
);
const ClipboardSheet = ({ navigation, route }: any) => (
  <View>
    <Text>{route.params.payload}</Text>
    <Text testID="sheet-key">{route.key}</Text>
    <Text testID="sheet-revision">{route.params.revision}</Text>
    <Button title="Close sheet" onPress={() => navigation.goBack()} />
    <Button title="Open another screen" onPress={() => navigation.navigate('Other')} />
  </View>
);

it('updates an open sheet when the clipboard changes, including previously seen content', async () => {
  (AppState as { currentState: AppStateStatus }).currentState = 'active';
  jest.spyOn(Clipboard, 'addListener').mockImplementation(listener => {
    onChange = listener;
    return { remove: jest.fn() } as never;
  });
  jest.mocked(readClipboardForDetection).mockResolvedValue({ content: address, pasteBlocked: false });
  const screen = render(
    <NavigationContainer>
      <Stack.Navigator initialRouteName="DrawerRoot">
        <Stack.Screen name="DrawerRoot" component={Drawer} />
        <Stack.Screen name="ClipboardDetected" component={ClipboardSheet} />
        <Stack.Screen name="Other" component={Other} />
      </Stack.Navigator>
    </NavigationContainer>,
  );
  await waitFor(() => expect(screen.getByText(address)).toBeTruthy());
  expect(screen.getByTestId('sheet-revision').props.children).toBe(0);
  expect(triggerHapticFeedback).toHaveBeenCalledWith('impactLight');
  jest.mocked(triggerHapticFeedback).mockClear();
  jest.mocked(getLastSeenClipboardHash).mockResolvedValue(hashClipboardContent(secondAddress));
  jest.mocked(readClipboardForDetection).mockResolvedValue({ content: secondAddress, pasteBlocked: false });
  act(() => onChange?.());
  await waitFor(() => expect(screen.getByText(secondAddress)).toBeTruthy());
  expect(screen.getByTestId('sheet-revision').props.children).toBe(1);
  expect(screen.queryByText(address)).toBeNull();
  expect(screen.getAllByText(secondAddress)).toHaveLength(1);
  expect(triggerHapticFeedback).toHaveBeenCalledTimes(1);
  jest.mocked(readClipboardForDetection).mockResolvedValue({ content: address, pasteBlocked: false });
  act(() => onChange?.());
  await waitFor(() => expect(screen.getByText(address)).toBeTruthy());
  expect(screen.getByTestId('sheet-revision').props.children).toBe(2);
  expect(triggerHapticFeedback).toHaveBeenCalledWith('notificationWarning');
  act(() => onChange?.());
  await act(async () => {});
  expect(triggerHapticFeedback).toHaveBeenCalledTimes(2);
  fireEvent.press(screen.getByText('Close sheet'));
  await waitFor(() => expect(screen.getByText('Wallets')).toBeTruthy());
  expect(screen.queryByText(secondAddress)).toBeNull();
});

it('closes the sheet if clipboard content is no longer a payment', async () => {
  (AppState as { currentState: AppStateStatus }).currentState = 'active';
  jest.spyOn(Clipboard, 'addListener').mockImplementation(listener => {
    onChange = listener;
    return { remove: jest.fn() } as never;
  });
  jest.mocked(getLastSeenClipboardHash).mockResolvedValue(undefined);
  jest.mocked(readClipboardForDetection).mockResolvedValue({ content: address, pasteBlocked: false });
  const screen = render(
    <NavigationContainer>
      <Stack.Navigator initialRouteName="DrawerRoot">
        <Stack.Screen name="DrawerRoot" component={Drawer} />
        <Stack.Screen name="ClipboardDetected" component={ClipboardSheet} />
        <Stack.Screen name="Other" component={Other} />
      </Stack.Navigator>
    </NavigationContainer>,
  );
  await waitFor(() => expect(screen.getByText(address)).toBeTruthy());
  jest.mocked(triggerHapticFeedback).mockClear();
  jest.mocked(readClipboardForDetection).mockResolvedValue({ content: 'not a payment', pasteBlocked: false });
  act(() => onChange?.());
  await waitFor(() => expect(screen.getByText('Wallets')).toBeTruthy());
  expect(screen.queryByText(address)).toBeNull();
  expect(triggerHapticFeedback).toHaveBeenCalledTimes(1);
  expect(triggerHapticFeedback).toHaveBeenCalledWith('notificationWarning');
});

it('updates the existing detector behind another screen without opening a duplicate', async () => {
  (AppState as { currentState: AppStateStatus }).currentState = 'active';
  jest.spyOn(Clipboard, 'addListener').mockImplementation(listener => {
    onChange = listener;
    return { remove: jest.fn() } as never;
  });
  jest.mocked(getLastSeenClipboardHash).mockResolvedValue(undefined);
  jest.mocked(readClipboardForDetection).mockResolvedValue({ content: address, pasteBlocked: false });
  const screen = render(
    <NavigationContainer>
      <Stack.Navigator initialRouteName="DrawerRoot">
        <Stack.Screen name="DrawerRoot" component={Drawer} />
        <Stack.Screen name="ClipboardDetected" component={ClipboardSheet} />
        <Stack.Screen name="Other" component={Other} />
      </Stack.Navigator>
    </NavigationContainer>,
  );
  await waitFor(() => expect(screen.getByText(address)).toBeTruthy());
  jest.mocked(triggerHapticFeedback).mockClear();
  fireEvent.press(screen.getByText('Open another screen'));
  jest.mocked(readClipboardForDetection).mockResolvedValue({ content: secondAddress, pasteBlocked: false });
  act(() => onChange?.());
  await waitFor(() => expect(readClipboardForDetection).toHaveBeenCalled());
  await act(async () => {});
  expect(screen.getByText('Back to sheet')).toBeTruthy();
  expect(triggerHapticFeedback).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText('Back to sheet'));
  await waitFor(() => expect(screen.getByText(secondAddress)).toBeTruthy());
  expect(screen.getAllByText(secondAddress)).toHaveLength(1);
  fireEvent.press(screen.getByText('Close sheet'));
  await waitFor(() => expect(screen.getByText('Wallets')).toBeTruthy());
});

it('reuses the detector route when repeated clipboard notifications arrive', async () => {
  (AppState as { currentState: AppStateStatus }).currentState = 'active';
  jest.spyOn(Clipboard, 'addListener').mockImplementation(listener => {
    onChange = listener;
    return { remove: jest.fn() } as never;
  });
  jest.mocked(getLastSeenClipboardHash).mockResolvedValue(undefined);
  jest.mocked(readClipboardForDetection).mockResolvedValue({ content: address, pasteBlocked: false });
  const screen = render(
    <NavigationContainer>
      <Stack.Navigator initialRouteName="DrawerRoot">
        <Stack.Screen name="DrawerRoot" component={Drawer} />
        <Stack.Screen name="ClipboardDetected" component={ClipboardSheet} />
        <Stack.Screen name="Other" component={Other} />
      </Stack.Navigator>
    </NavigationContainer>,
  );
  await waitFor(() => expect(screen.getByText(address)).toBeTruthy());
  const key = screen.getByTestId('sheet-key').props.children;
  jest.mocked(readClipboardForDetection).mockResolvedValue({ content: secondAddress, pasteBlocked: false });
  act(() => {
    onChange?.();
    onChange?.();
  });
  await waitFor(() => expect(screen.getByText(secondAddress)).toBeTruthy());
  expect(screen.getByTestId('sheet-key').props.children).toBe(key);
  fireEvent.press(screen.getByText('Close sheet'));
  expect(screen.queryByTestId('sheet-key')).toBeNull();
});
