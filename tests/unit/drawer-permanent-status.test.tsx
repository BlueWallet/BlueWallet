import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createNavigationContainerRef, NavigationContainer, useNavigation } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { getDrawerStatusFromState } from '@react-navigation/drawer';
import DrawerRoot from '../../navigation/DrawerRoot';

let mockWindowWidth = 1024;
let mockDrawerMountCount = 0;
let mockIsPhone = false;
const mockDimensionListeners = new Set<() => void>();
jest.mock('@react-native-async-storage/async-storage');
jest.mock('../../blue_modules/environment', () => ({
  get isPhone() {
    return mockIsPhone;
  },
  isDesktop: false,
  isIOS26OrHigher: false,
}));

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: function useMockWindowDimensions() {
    return {
      width: React.useSyncExternalStore(
        callback => {
          mockDimensionListeners.add(callback);
          return () => {
            mockDimensionListeners.delete(callback);
          };
        },
        () => mockWindowWidth,
      ),
      height: 600,
      scale: 1,
      fontScale: 1,
    };
  },
}));
jest.mock('../../hooks/useCompanionListeners', () => () => {});
jest.mock('../../screen/wallets/DrawerList', () => () => {
  React.useEffect(() => {
    mockDrawerMountCount++;
  }, []);
  return <Text testID="MockDrawerContent">Drawer content</Text>;
});
jest.mock('react-native-drawer-layout', () => ({
  Drawer: ({
    children,
    drawerType,
    drawerStyle,
    open,
    onOpen,
    onClose,
    renderDrawerContent,
  }: {
    children: React.ReactNode;
    drawerType: string;
    drawerStyle: any;
    open: boolean;
    onOpen: () => void;
    onClose: () => void;
    renderDrawerContent: () => React.ReactNode;
  }) => {
    const width = StyleSheet.flatten(drawerStyle)?.width;
    React.useLayoutEffect(() => {
      if (open) onOpen();
      else onClose();
    }, [open, width, onOpen, onClose]);
    return (
      <>
        <Text>{`drawer:${drawerType}:${open ? 'open' : 'closed'}:${width}`}</Text>
        {renderDrawerContent()}
        {children}
      </>
    );
  },
}));
jest.mock('../../navigation/DetailViewScreensStack', () => {
  const { Button, Text: MockText } = require('react-native');
  const { useNavigation: useMockNavigation } = require('@react-navigation/native');
  const { useDrawerStatus } = require('@react-navigation/drawer');
  const { createNativeStackNavigator: createStack } = require('@react-navigation/native-stack');
  const Stack = createStack();
  const Wallet = ({
    onCloseDrawer,
    onOpenDrawer,
    canToggleDrawer,
  }: {
    onCloseDrawer: () => void;
    onOpenDrawer: () => void;
    canToggleDrawer: boolean;
  }) => {
    const navigation = useMockNavigation();
    const status = useDrawerStatus();
    return (
      <>
        <MockText>{`status:${status}`}</MockText>
        <MockText>{`canToggleDrawer:${canToggleDrawer}`}</MockText>
        <Button title="Close drawer" onPress={() => navigation.closeDrawer()} />
        <Button title="Close sidebar" onPress={onCloseDrawer} />
        <Button title="Open sidebar" onPress={onOpenDrawer} />
        <Button title="Open drawer" onPress={() => navigation.openDrawer()} />
        <Button title="Show modal" onPress={() => navigation.navigate('Modal')} />
        <Button title="Receive" onPress={() => navigation.navigate('ReceiveDetails')} />
      </>
    );
  };
  const Receive = () => {
    const navigation = useMockNavigation();
    return <Button title="Receive options" onPress={() => navigation.navigate('ReceiveCustomAmount')} />;
  };
  const Amount = () => <MockText>Receive amount</MockText>;
  return ({
    onCloseDrawer,
    onOpenDrawer,
    canToggleDrawer,
  }: {
    onCloseDrawer: () => void;
    onOpenDrawer: () => void;
    canToggleDrawer: boolean;
  }) => (
    <Stack.Navigator>
      <Stack.Screen name="Wallet">
        {() => <Wallet onCloseDrawer={onCloseDrawer} onOpenDrawer={onOpenDrawer} canToggleDrawer={canToggleDrawer} />}
      </Stack.Screen>
      <Stack.Screen name="ReceiveDetails" component={Receive} options={{ presentation: 'modal' }} />
      <Stack.Screen name="ReceiveCustomAmount" component={Amount} options={{ presentation: 'formSheet' }} />
    </Stack.Navigator>
  );
});

it('tracks app window width while another root screen is focused', async () => {
  const Root = createNativeStackNavigator();
  const navigationRef = createNavigationContainerRef();
  const Modal = () => {
    const navigation = useNavigation();
    const { Button } = require('react-native');
    return <Button title="Dismiss modal" onPress={() => navigation.goBack()} />;
  };
  render(
    <NavigationContainer ref={navigationRef}>
      <Root.Navigator>
        <Root.Screen name="DrawerRoot" component={DrawerRoot} />
        <Root.Screen name="Modal" component={Modal} />
      </Root.Navigator>
    </NavigationContainer>,
  );
  await waitFor(() => expect(screen.getByText('status:open')).toBeTruthy());
  fireEvent.press(screen.getByText('Show modal'));
  expect(navigationRef.getCurrentRoute()?.name).toBe('Modal');

  act(() => {
    mockWindowWidth = 390;
    mockDimensionListeners.forEach(listener => listener());
  });
  const drawerState = navigationRef.getRootState()?.routes.find(route => route.name === 'DrawerRoot')?.state;
  expect(getDrawerStatusFromState(drawerState as Parameters<typeof getDrawerStatusFromState>[0])).toBe('closed');

  act(() => {
    mockWindowWidth = 1024;
    mockDimensionListeners.forEach(listener => listener());
  });
  const resizedState = navigationRef.getRootState()?.routes.find(route => route.name === 'DrawerRoot')?.state;
  expect(getDrawerStatusFromState(resizedState as Parameters<typeof getDrawerStatusFromState>[0])).toBe('open');
  expect(navigationRef.getCurrentRoute()?.name).toBe('Modal');
});

beforeEach(async () => {
  await AsyncStorage.clear();
});

afterEach(async () => {
  await act(async () => {});
  mockWindowWidth = 1024;
  mockDrawerMountCount = 0;
  mockIsPhone = false;
});

it('keeps the sidebar closed on a wide landscape phone', async () => {
  mockIsPhone = true;
  mockWindowWidth = 852;
  render(
    <NavigationContainer>
      <DrawerRoot />
    </NavigationContainer>,
  );
  await act(async () => {});
  expect(screen.getByText('status:closed')).toBeTruthy();
  expect(screen.getByText('canToggleDrawer:false')).toBeTruthy();
});

it('restores the manual sidebar preference after resizing and remounting', async () => {
  const result = render(
    <NavigationContainer>
      <DrawerRoot />
    </NavigationContainer>,
  );
  await act(async () => {});
  fireEvent.press(screen.getByText('Close sidebar'));
  await waitFor(async () => expect(await AsyncStorage.getItem('DrawerSidebarManuallyClosed')).toBe('true'));
  act(() => {
    mockWindowWidth = 743;
    mockDimensionListeners.forEach(listener => listener());
  });
  act(() => {
    mockWindowWidth = 744;
    mockDimensionListeners.forEach(listener => listener());
  });
  expect(screen.getByText('status:closed')).toBeTruthy();
  result.unmount();
  render(
    <NavigationContainer>
      <DrawerRoot />
    </NavigationContainer>,
  );
  await waitFor(() => expect(screen.getByText('status:closed')).toBeTruthy());
  fireEvent.press(screen.getByText('Open sidebar'));
  await waitFor(async () => expect(await AsyncStorage.getItem('DrawerSidebarManuallyClosed')).toBe('false'));
});

it('does not overwrite a new user choice with a delayed saved preference', async () => {
  let resolvePreference: (value: string | null) => void = () => {};
  (AsyncStorage.getItem as jest.Mock).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        resolvePreference = resolve;
      }),
  );
  render(
    <NavigationContainer>
      <DrawerRoot />
    </NavigationContainer>,
  );
  fireEvent.press(screen.getByText('Close sidebar'));
  await act(async () => resolvePreference('false'));
  expect(screen.getByText('status:closed')).toBeTruthy();
});

it('keeps the sidebar closed until the saved preference has loaded', async () => {
  let resolvePreference: (value: string | null) => void = () => {};
  (AsyncStorage.getItem as jest.Mock).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        resolvePreference = resolve;
      }),
  );
  render(
    <NavigationContainer>
      <DrawerRoot />
    </NavigationContainer>,
  );
  expect(screen.getByText('status:closed')).toBeTruthy();
  await act(async () => resolvePreference('true'));
  expect(screen.getByText('status:closed')).toBeTruthy();
});

it('keeps the wide drawer open when a close action is dispatched', async () => {
  render(
    <NavigationContainer>
      <DrawerRoot />
    </NavigationContainer>,
  );
  await waitFor(() => expect(screen.getByText('drawer:permanent:open:320')).toBeTruthy());
  expect(screen.getByText('status:open')).toBeTruthy();

  fireEvent.press(screen.getByText('Close drawer'));
  expect(screen.getByText('drawer:permanent:open:320')).toBeTruthy();
  expect(screen.getByText('status:open')).toBeTruthy();
});

it('closes and opens the drawer when the window crosses the width breakpoint', async () => {
  render(
    <NavigationContainer>
      <DrawerRoot />
    </NavigationContainer>,
  );
  await waitFor(() => expect(screen.getByText('status:open')).toBeTruthy());
  act(() => {
    mockWindowWidth = 743;
    mockDimensionListeners.forEach(listener => listener());
  });
  expect(screen.getByText('drawer:permanent:closed:0')).toBeTruthy();
  expect(screen.getByText('canToggleDrawer:false')).toBeTruthy();

  act(() => {
    mockWindowWidth = 744;
    mockDimensionListeners.forEach(listener => listener());
  });
  expect(screen.getByText('drawer:permanent:open:320')).toBeTruthy();
  expect(screen.getByText('canToggleDrawer:true')).toBeTruthy();
});

it('reopens the drawer after the user closes it', () => {
  render(
    <NavigationContainer>
      <DrawerRoot />
    </NavigationContainer>,
  );
  fireEvent.press(screen.getByText('Close sidebar'));
  expect(screen.getByText('status:closed')).toBeTruthy();
  fireEvent.press(screen.getByText('Open sidebar'));
  expect(screen.getByText('status:open')).toBeTruthy();
  fireEvent.press(screen.getByText('Close drawer'));
  expect(screen.getByText('status:open')).toBeTruthy();
});

it('keeps drawer content mounted and hidden from accessibility while closed', async () => {
  render(
    <NavigationContainer>
      <DrawerRoot />
    </NavigationContainer>,
  );
  await waitFor(() => expect(screen.getByTestId('MockDrawerContent')).toBeTruthy());
  expect(mockDrawerMountCount).toBe(1);
  fireEvent.press(screen.getByText('Close sidebar'));
  expect(screen.queryByTestId('MockDrawerContent')).toBeNull();
  expect(screen.getByTestId('MockDrawerContent', { includeHiddenElements: true })).toBeTruthy();
  fireEvent.press(screen.getByText('Open sidebar'));
  expect(screen.getByTestId('MockDrawerContent')).toBeTruthy();
  expect(mockDrawerMountCount).toBe(1);
});

it('keeps the narrow drawer closed when open actions are dispatched', () => {
  mockWindowWidth = 390;
  render(
    <NavigationContainer>
      <DrawerRoot />
    </NavigationContainer>,
  );
  expect(screen.getByText('drawer:permanent:closed:0')).toBeTruthy();

  for (let i = 0; i < 3; i++) {
    fireEvent.press(screen.getByText('Open drawer'));
    expect(screen.getByText('drawer:permanent:closed:0')).toBeTruthy();
  }
});

it('lets the user close the wide drawer and keeps it closed when opening receive', () => {
  const navigationRef = createNavigationContainerRef();
  render(
    <NavigationContainer ref={navigationRef}>
      <DrawerRoot />
    </NavigationContainer>,
  );
  fireEvent.press(screen.getByText('Close sidebar'));
  expect(getDrawerStatusFromState(navigationRef.getRootState() as Parameters<typeof getDrawerStatusFromState>[0])).toBe('closed');
  fireEvent.press(screen.getByText('Receive'));
  expect(navigationRef.getCurrentRoute()?.name).toBe('ReceiveDetails');
  expect(getDrawerStatusFromState(navigationRef.getRootState() as Parameters<typeof getDrawerStatusFromState>[0])).toBe('closed');
});

it('keeps the wide drawer open when navigating through receive modals', async () => {
  mockWindowWidth = 390;
  const navigationRef = createNavigationContainerRef();
  render(
    <NavigationContainer ref={navigationRef}>
      <DrawerRoot />
    </NavigationContainer>,
  );
  act(() => {
    mockWindowWidth = 1024;
    mockDimensionListeners.forEach(listener => listener());
  });
  await waitFor(() =>
    expect(getDrawerStatusFromState(navigationRef.getRootState() as Parameters<typeof getDrawerStatusFromState>[0])).toBe('open'),
  );
  fireEvent.press(screen.getByText('Receive'));
  expect(navigationRef.getCurrentRoute()?.name).toBe('ReceiveDetails');
  expect(getDrawerStatusFromState(navigationRef.getRootState() as Parameters<typeof getDrawerStatusFromState>[0])).toBe('open');
  fireEvent.press(screen.getByText('Receive options'));
  expect(navigationRef.getCurrentRoute()?.name).toBe('ReceiveCustomAmount');
  expect(getDrawerStatusFromState(navigationRef.getRootState() as Parameters<typeof getDrawerStatusFromState>[0])).toBe('open');
});

it('keeps the narrow drawer closed when navigating through receive modals', () => {
  mockWindowWidth = 390;
  const navigationRef = createNavigationContainerRef();
  render(
    <NavigationContainer ref={navigationRef}>
      <DrawerRoot />
    </NavigationContainer>,
  );
  fireEvent.press(screen.getByText('Receive'));
  expect(navigationRef.getCurrentRoute()?.name).toBe('ReceiveDetails');
  expect(getDrawerStatusFromState(navigationRef.getRootState() as Parameters<typeof getDrawerStatusFromState>[0])).toBe('closed');
  fireEvent.press(screen.getByText('Receive options'));
  expect(navigationRef.getCurrentRoute()?.name).toBe('ReceiveCustomAmount');
  expect(getDrawerStatusFromState(navigationRef.getRootState() as Parameters<typeof getDrawerStatusFromState>[0])).toBe('closed');
});
