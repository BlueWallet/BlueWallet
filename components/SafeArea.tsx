import React, { useMemo } from 'react';
import { StyleSheet, ViewProps, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from './themes';

interface SafeAreaProps extends ViewProps {
  floatingButtonHeight?: number;
  ignoreTopInset?: boolean;
}

const SafeArea = (props: SafeAreaProps) => {
  const { style, floatingButtonHeight = 0, ignoreTopInset = false, ...otherProps } = props;
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  const componentStyle = useMemo(() => {
    const supplied = StyleSheet.flatten(style);
    const numeric = (value: unknown) => (typeof value === 'number' ? value : 0);
    const horizontal = numeric(supplied?.paddingHorizontal ?? supplied?.padding);
    const vertical = numeric(supplied?.paddingVertical ?? supplied?.padding);
    return [
      { flex: 1, backgroundColor: colors.background },
      style,
      {
        paddingTop: Math.max(ignoreTopInset ? 0 : insets.top, numeric(supplied?.paddingTop ?? vertical)),
        paddingBottom: Math.max(insets.bottom + floatingButtonHeight, numeric(supplied?.paddingBottom ?? vertical)),
        paddingLeft: Math.max(insets.left, numeric(supplied?.paddingLeft ?? horizontal)),
        paddingRight: Math.max(insets.right, numeric(supplied?.paddingRight ?? horizontal)),
      },
    ];
  }, [colors.background, insets, style, floatingButtonHeight, ignoreTopInset]);

  return <View style={componentStyle} {...otherProps} />;
};

export default SafeArea;
