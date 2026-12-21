import React, { useMemo } from 'react';
import { StyleSheet, ViewProps, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from './themes';

interface SafeAreaProps extends ViewProps {
  floatingButtonHeight?: number;
  ignoreTopInset?: boolean;
}

const SafeArea = (props: SafeAreaProps) => {
  const { style, floatingButtonHeight, ignoreTopInset = false, ...otherProps } = props;
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  const padding = useMemo(
    () => ({
      paddingTop: ignoreTopInset ? 0 : insets.top,
      paddingBottom: insets.bottom + (floatingButtonHeight ?? 0),
      paddingLeft: insets.left,
      paddingRight: insets.right,
    }),
    [insets, floatingButtonHeight, ignoreTopInset],
  );

  const componentStyle = useMemo(() => {
    return StyleSheet.compose(
      {
        flex: 1,
        backgroundColor: colors.background,
        ...padding,
      },
      style,
    );
  }, [colors.background, padding, style]);

  return <View style={componentStyle} {...otherProps} />;
};

export default SafeArea;
