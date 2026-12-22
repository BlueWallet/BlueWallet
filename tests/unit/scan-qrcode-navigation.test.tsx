import React from 'react';
import { Button, Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { NavigationContainer, useNavigation } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useScanQRCode } from '../../hooks/useScanQRCode';
import { ROOT_NAVIGATOR_ID } from '../../navigation/rootNavigatorId';

const Root = createNativeStackNavigator();
const Child = createNativeStackNavigator();

function Caller() {
  const scan = useScanQRCode();
  const [status, setStatus] = React.useState('idle');
  return (
    <>
      <Text>{status}</Text>
      <Button title="Open scanner" onPress={() => scan().then(result => setStatus(result.status))} />
    </>
  );
}

function Scanner() {
  const navigation = useNavigation();
  return <Button title="Cancel scanner" onPress={() => navigation.goBack()} />;
}

function ChildStack() {
  return (
    <Child.Navigator>
      <Child.Screen name="Caller" component={Caller} />
    </Child.Navigator>
  );
}

function App({ nested }: { nested: boolean }) {
  return (
    <NavigationContainer>
      <Root.Navigator id={ROOT_NAVIGATOR_ID} screenOptions={{ animation: 'none' }}>
        <Root.Screen name="Home" component={nested ? ChildStack : Caller} />
        <Root.Screen name="ScanQRCode" component={Scanner} />
      </Root.Navigator>
    </NavigationContainer>
  );
}

test.each([false, true])('opens the root scanner from a caller (nested: %s)', async nested => {
  const view = render(<App nested={nested} />);
  await act(async () => {
    fireEvent.press(screen.getByText('Open scanner'));
  });
  expect(screen.getByText('Cancel scanner')).toBeVisible();
  view.unmount();
});

test('returns unavailable when the root navigator is not mounted', async () => {
  render(
    <NavigationContainer>
      <Root.Navigator id="DifferentRoot" screenOptions={{ animation: 'none' }}>
        <Root.Screen name="Home" component={Caller} />
      </Root.Navigator>
    </NavigationContainer>,
  );
  await act(async () => {
    fireEvent.press(screen.getByText('Open scanner'));
  });
  expect(screen.getByText('unavailable')).toBeVisible();
});
