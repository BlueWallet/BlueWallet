import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createNavigationContainerRef, DrawerActions, DrawerRouter, NavigationContainer, useNavigation } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { getDrawerStatusFromState } from '@react-navigation/drawer';
import DrawerRoot, { permanentDrawerRouter } from '../../navigation/DrawerRoot';

let mockWindowWidth = 1024;
let mockWindowHeight = 600;
let mockDrawerMountCount = 0;
const mockDimensionListeners = new Set<() => void>();
jest.mock('@react-native-async-storage/async-storage');
jest.mock('../../blue_modules/environment', () => ({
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
      height: mockWindowHeight,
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
        <Text testID="DrawerBorders">{`${StyleSheet.flatten(drawerStyle)?.borderLeftWidth}:${StyleSheet.flatten(drawerStyle)?.borderRightWidth}`}</Text>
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
  const Wallet = ({ onToggleDrawer, canToggleDrawer }: { onToggleDrawer: () => void; canToggleDrawer: boolean }) => {
    const navigation = useMockNavigation();
    const drawerStatus = useDrawerStatus();
    return (
      <>
        <MockText>{`status:${drawerStatus}`}</MockText>
        <MockText>{`canToggleDrawer:${canToggleDrawer}`}</MockText>
        <Button title="Close drawer" onPress={() => navigation.closeDrawer()} />
        <Button
          title="Close sidebar"
          onPress={() => {
            onToggleDrawer();
            navigation.toggleDrawer();
          }}
        />
        <Button
          title="Open sidebar"
          onPress={() => {
            onToggleDrawer();
            navigation.toggleDrawer();
          }}
        />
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
  return ({ onToggleDrawer, canToggleDrawer }: { onToggleDrawer: () => void; canToggleDrawer: boolean }) => (
    <Stack.Navigator>
      <Stack.Screen name="Wallet">{() => <Wallet onToggleDrawer={onToggleDrawer} canToggleDrawer={canToggleDrawer} />}</Stack.Screen>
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
  mockWindowHeight = 600;
  mockDrawerMountCount = 0;
});

it('keeps the drawer closed and unmounted below the minimum window width', async () => {
  mockWindowWidth = 743;
  const readsBefore = (AsyncStorage.getItem as jest.Mock).mock.calls.length;
  render(
    <NavigationContainer>
      <DrawerRoot />
    </NavigationContainer>,
  );
  await act(async () => {});
  expect(screen.getByText('status:closed')).toBeTruthy();
  expect(screen.getByText('canToggleDrawer:false')).toBeTruthy();
  expect((AsyncStorage.getItem as jest.Mock).mock.calls.length).toBe(readsBefore);
  expect(mockDrawerMountCount).toBe(0);
});

it('opens the drawer at the minimum window width regardless of height', async () => {
  mockWindowWidth = 744;
  mockWindowHeight = 390;
  render(
    <NavigationContainer>
      <DrawerRoot />
    </NavigationContainer>,
  );
  await waitFor(() => expect(screen.getByText('status:open')).toBeTruthy());
  expect(screen.getByText('canToggleDrawer:true')).toBeTruthy();
});

it('loads the preference when the window widens and closes when it narrows', async () => {
  mockWindowWidth = 390;
  render(
    <NavigationContainer>
      <DrawerRoot />
    </NavigationContainer>,
  );
  expect(screen.getByText('status:closed')).toBeTruthy();
  act(() => {
    mockWindowWidth = 800;
    mockWindowHeight = 800;
    mockDimensionListeners.forEach(listener => listener());
  });
  await waitFor(() => expect(screen.getByText('status:open')).toBeTruthy());
  act(() => {
    mockWindowWidth = 390;
    mockWindowHeight = 600;
    mockDimensionListeners.forEach(listener => listener());
  });
  await waitFor(() => expect(screen.getByText('status:closed')).toBeTruthy());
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

it.each([
  ['true', 'closed'],
  ['false', 'open'],
])('waits for saved preference %s before showing the %s layout', async (preference, status) => {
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
  expect(screen.queryByText('status:closed')).toBeNull();
  expect(screen.queryByText('status:open')).toBeNull();
  await act(async () => resolvePreference(preference));
  expect(screen.getByText(`status:${status}`)).toBeTruthy();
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

it('does not add a Back destination for the open permanent sidebar', async () => {
  const navigationRef = createNavigationContainerRef();
  render(
    <NavigationContainer ref={navigationRef}>
      <DrawerRoot />
    </NavigationContainer>,
  );
  await waitFor(() => expect(screen.getByText('status:open')).toBeTruthy());
  expect(navigationRef.canGoBack()).toBe(false);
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
  expect(screen.getByTestId('DrawerBorders').props.children).toBe('0:0');
  expect(screen.getByText('canToggleDrawer:false')).toBeTruthy();

  act(() => {
    mockWindowWidth = 744;
    mockDimensionListeners.forEach(listener => listener());
  });
  expect(screen.getByText('drawer:permanent:open:320')).toBeTruthy();
  expect(screen.getByText('canToggleDrawer:true')).toBeTruthy();
});

it('reopens the drawer after the user closes it', async () => {
  render(
    <NavigationContainer>
      <DrawerRoot />
    </NavigationContainer>,
  );
  await act(async () => {});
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

it('keeps the narrow drawer closed when open actions are dispatched', async () => {
  mockWindowWidth = 390;
  render(
    <NavigationContainer>
      <DrawerRoot />
    </NavigationContainer>,
  );
  await act(async () => {});
  expect(screen.getByText('drawer:permanent:closed:0')).toBeTruthy();

  for (let i = 0; i < 3; i++) {
    fireEvent.press(screen.getByText('Open drawer'));
    expect(screen.getByText('drawer:permanent:closed:0')).toBeTruthy();
  }
});

it('lets the user close the wide drawer and keeps it closed when opening receive', async () => {
  const navigationRef = createNavigationContainerRef();
  render(
    <NavigationContainer ref={navigationRef}>
      <DrawerRoot />
    </NavigationContainer>,
  );
  await act(async () => {});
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

it('keeps the narrow drawer closed when navigating through receive modals', async () => {
  mockWindowWidth = 390;
  const navigationRef = createNavigationContainerRef();
  render(
    <NavigationContainer ref={navigationRef}>
      <DrawerRoot />
    </NavigationContainer>,
  );
  await act(async () => {});
  fireEvent.press(screen.getByText('Receive'));
  expect(navigationRef.getCurrentRoute()?.name).toBe('ReceiveDetails');
  expect(getDrawerStatusFromState(navigationRef.getRootState() as Parameters<typeof getDrawerStatusFromState>[0])).toBe('closed');
  fireEvent.press(screen.getByText('Receive options'));
  expect(navigationRef.getCurrentRoute()?.name).toBe('ReceiveCustomAmount');
  expect(getDrawerStatusFromState(navigationRef.getRootState() as Parameters<typeof getDrawerStatusFromState>[0])).toBe('closed');
});

it('does not consume Back or close the sidebar when its route is focused', () => {
  const router = DrawerRouter({ defaultStatus: 'closed' });
  const overrides = permanentDrawerRouter(router);
  const options = { routeNames: ['Detail'], routeParamList: { Detail: undefined }, routeGetIdList: {} };
  const initial = router.getInitialState(options);
  const open = router.getStateForAction(initial, DrawerActions.openDrawer(), options)!;
  if (open.stale !== false) throw new Error('Expected a complete drawer state');
  expect(open.history).toContainEqual({ type: 'drawer', status: 'open' });
  expect(overrides.getStateForRouteFocus(open, open.routes[0].key)).toBe(open);
  expect(overrides.getStateForAction(open, { type: 'GO_BACK' }, options)).toBeNull();
});
