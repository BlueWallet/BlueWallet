import React, { useContext, useMemo } from 'react';
import { DrawerToggleButton } from '@react-navigation/drawer';
import { NavigationContext } from '@react-navigation/native';
import loc from '../loc';

type Props = { isDrawerOpen: boolean; onToggleDrawer: () => void; tintColor?: string };

/** Persist a user toggle before the drawer handles React Navigation's toggle action. */
export default function DrawerHeaderToggle({ isDrawerOpen, onToggleDrawer, tintColor }: Props) {
  const navigation = useContext(NavigationContext);
  const drawerToggleNavigation = useMemo(
    () =>
      navigation && {
        ...navigation,
        dispatch: (action: Parameters<typeof navigation.dispatch>[0]) => {
          if (typeof action !== 'function' && action.type === 'TOGGLE_DRAWER') onToggleDrawer();
          navigation.dispatch(action);
        },
      },
    [navigation, onToggleDrawer],
  );
  return (
    <NavigationContext.Provider value={drawerToggleNavigation}>
      <DrawerToggleButton
        accessibilityLabel={isDrawerOpen ? loc.menu.hide_sidebar : loc.menu.show_sidebar}
        testID={isDrawerOpen ? 'CloseDrawerButton' : 'OpenDrawerButton'}
        tintColor={tintColor}
      />
    </NavigationContext.Provider>
  );
}
