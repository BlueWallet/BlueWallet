import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { NavigationContainer, NavigationContext } from '@react-navigation/native';
import { Image } from 'react-native';
import DrawerHeaderToggle from '../../components/DrawerHeaderToggle';

jest.mock('react-native-drawer-layout', () => ({ Drawer: () => null }));

it.each([true, false])('dispatches the built-in drawer toggle and saves the choice (open: %s)', isDrawerOpen => {
  const dispatch = jest.fn();
  const onToggleDrawer = jest.fn();
  const screen = render(
    <NavigationContainer>
      <NavigationContext.Provider value={{ dispatch } as any}>
        <DrawerHeaderToggle isDrawerOpen={isDrawerOpen} onToggleDrawer={onToggleDrawer} tintColor="#ffffff" />
      </NavigationContext.Provider>
    </NavigationContainer>,
  );
  expect(screen.UNSAFE_getByType(Image).props.tintColor).toBe('#ffffff');
  fireEvent.press(screen.getByTestId(isDrawerOpen ? 'CloseDrawerButton' : 'OpenDrawerButton'));
  expect(onToggleDrawer).toHaveBeenCalledTimes(1);
  expect(dispatch).toHaveBeenCalledWith({ type: 'TOGGLE_DRAWER' });
  expect(onToggleDrawer.mock.invocationCallOrder[0]).toBeLessThan(dispatch.mock.invocationCallOrder[0]);
});
