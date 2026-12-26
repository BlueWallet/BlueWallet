import { AccessibilityRole, ViewStyle, ColorValue, GestureResponderEvent } from 'react-native';

/** Shared menu item used by both context and navigation header menus. */
export interface MenuItemDefinition {
  id: string | number;
  text: string;
  icon?: {
    iconValue: string;
  };
  menuTitle?: string;
  subtitle?: string;
  menuState?: 'mixed' | boolean | undefined;
  displayInline?: boolean; // Indicates if subactions should be displayed inline or nested (iOS only)
  image?: string;
  imageColor?: ColorValue;
  destructive?: boolean;
  hidden?: boolean;
  disabled?: boolean;
  subactions?: MenuItemDefinition[]; // Nested/Inline actions (subactions) within an action
  /** Native icon names differ: SF Symbols on Apple, drawable names on Android. */
  platform?: {
    ios?: { icon?: string };
    android?: { icon?: string };
  };
}

/** Existing menu callers can keep using Action. */
export type Action = MenuItemDefinition;

export const menuItemIcon = (item: MenuItemDefinition, platform: 'ios' | 'android'): string | undefined =>
  item.platform?.[platform]?.icon ?? item.icon?.iconValue ?? item.image;

export interface ToolTipMenuProps {
  actions: Action[] | Action[][];
  children: React.ReactNode;
  enableAndroidRipple?: boolean;
  onPressMenuItem: (id: string) => void;
  title?: string;
  // When true (default) the menu opens on long-press; when false it opens
  // on a single tap (dropdown mode).
  shouldOpenOnLongPress?: boolean;
  // Hint that the trigger should be styled like a button (e.g. center it).
  isButton?: boolean;
  // Optional short-tap action. When provided, the trigger is wrapped in a
  // Pressable so that a quick tap fires this callback while a long-press
  // (or single tap in dropdown mode) still opens the native menu.
  onPress?: (event: GestureResponderEvent) => void;
  accessibilityRole?: AccessibilityRole;
  disabled?: boolean;
  testID?: string;
  style?: ViewStyle | ViewStyle[];
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityState?: object;
  buttonStyle?: ViewStyle | ViewStyle[];
}

export enum HandOffActivityType {
  ReceiveOnchain = 'io.bluewallet.bluewallet.receiveonchain',
  Xpub = 'io.bluewallet.bluewallet.xpub',
  ViewInBlockExplorer = 'io.bluewallet.bluewallet.blockexplorer',
}

export interface HandOffComponentProps {
  url?: string;
  title?: string;
  type: HandOffActivityType;
  userInfo?: object;
}
