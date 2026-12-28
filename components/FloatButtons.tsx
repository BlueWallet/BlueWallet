import React, { forwardRef, ReactNode, useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  Animated,
  LayoutChangeEvent,
  PixelRatio,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
  StyleProp,
  TextStyle,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import { useTheme } from './themes';
import { isDesktop } from '../blue_modules/environment';
import { DrawerStatusContext, useDrawerStatus } from '@react-navigation/drawer';
import debounce from '../blue_modules/debounce';
import { WIDE_LAYOUT_MIN_LENGTH } from '../blue_modules/layout';
import { withAlpha } from './color';

const scheduleInNextFrame = (callback: () => void): number => {
  return requestAnimationFrame(() => {
    // Use a second requestAnimationFrame to ensure we're not in the same frame
    requestAnimationFrame(callback);
  });
};

const LAYOUT = {
  PADDINGS: 30,
  ICON_MARGIN: 7,
  BUTTON_MARGIN: 10,
  MIN_BUTTON_WIDTH: 100,
  MIN_BUTTON_WIDTH_LARGE: 130,
  DRAWER_WIDTH: 320,
  BUTTON_HEIGHT: 52,
  CONTAINER_SIDE_MARGIN: 16,
  PILL_BORDER_RADIUS: 100,
  SINGLE_BUTTON_WIDTH_FACTOR: 0.625,
  MAX_BUTTON_FONT_SIZE: 24,
  SAFETY_MARGIN: 20,
};

const BUTTON_SCALE_PRESSED = 0.96;
const BUTTON_SCALE_ANIMATION_DURATION_MS = 110;
const REGULAR_LAYOUT_MIN_WIDTH = 667;

const useFloatButtonAnimation = (initialHeight: number) => {
  const slideAnimation = useRef(new Animated.Value(isDesktop ? 0 : initialHeight)).current;

  useEffect(() => {
    if (isDesktop) return;
    Animated.spring(slideAnimation, {
      toValue: 0,
      friction: 7,
      tension: 40,
      useNativeDriver: true,
    }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    slideAnimation,
  };
};

const getScaledButtonHeight = (fontScale: number): number => Math.round(LAYOUT.BUTTON_HEIGHT * fontScale);

/** Gap between list content and the top of the float buttons. */
const FLOAT_BUTTON_LIST_CLEARANCE = 18;

const getFloatButtonBottomOffset = (bottomInset: number): number => (bottomInset ? bottomInset + 10 : 30);

export const getFloatingButtonReservedHeight = (fontScale = 1, bottomInset = 0): number =>
  getScaledButtonHeight(fontScale) + FLOAT_BUTTON_LIST_CLEARANCE + getFloatButtonBottomOffset(bottomInset) - bottomInset;

// Prefer the measured parent width: in Catalyst/iPad sheets it is much narrower than the window.
const getFloatButtonAvailableWidth = (windowWidth: number, isDrawerOpen: boolean, parentWidth?: number): number => {
  if (parentWidth !== undefined && parentWidth > 0) {
    return Math.max(0, Math.ceil(parentWidth - LAYOUT.CONTAINER_SIDE_MARGIN * 2));
  }
  const drawerOffset = isDrawerOpen ? Math.min(windowWidth, LAYOUT.DRAWER_WIDTH) : 0;
  return Math.max(0, Math.ceil(windowWidth - drawerOffset - LAYOUT.CONTAINER_SIDE_MARGIN * 2));
};

const useFloatButtonLayout = (
  width: number,
  availableWidth: number,
  useExpandedLayout: boolean,
  isCompactLayout: boolean,
  fontScale: number,
) => {
  const lastVerticalDecision = useRef(false);

  const shouldUseVerticalLayout = useCallback(
    (totalWidthNeeded: number, totalChildren: number) => {
      if (!useExpandedLayout || totalChildren <= 1) return false;

      const minWidthPerButton = 130;
      const totalButtonsWidth = minWidthPerButton * totalChildren;
      const totalSpacing = LAYOUT.BUTTON_MARGIN * (totalChildren - 1);
      const minRequiredWidth = totalButtonsWidth + totalSpacing;

      const wouldBeTooNarrow = availableWidth < minRequiredWidth;

      if (!lastVerticalDecision.current && wouldBeTooNarrow) {
        const shouldSwitch = availableWidth < minRequiredWidth * 0.9;
        lastVerticalDecision.current = shouldSwitch;
        return shouldSwitch;
      }

      if (lastVerticalDecision.current && !wouldBeTooNarrow) {
        const shouldSwitchBack = availableWidth > minRequiredWidth * 1.2;
        lastVerticalDecision.current = !shouldSwitchBack;
        return !shouldSwitchBack;
      }

      return lastVerticalDecision.current;
    },
    [useExpandedLayout, availableWidth],
  );

  const calculateButtonWidth = useCallback(
    (containerWidth: number, totalChildren: number): number => {
      if (containerWidth <= 0) return 0;

      const contentWidth = Math.ceil(containerWidth);
      const buttonWidth = contentWidth + LAYOUT.PADDINGS * 2;
      const totalButtonWidth = buttonWidth * totalChildren;
      const totalSpacersWidth = (totalChildren - 1) * LAYOUT.BUTTON_MARGIN;
      const totalWidthNeeded = totalButtonWidth + totalSpacersWidth + LAYOUT.SAFETY_MARGIN;

      const effectiveMinButtonWidth = useExpandedLayout
        ? LAYOUT.MIN_BUTTON_WIDTH_LARGE
        : isCompactLayout
          ? LAYOUT.MIN_BUTTON_WIDTH * 0.85
          : LAYOUT.MIN_BUTTON_WIDTH;

      const shouldBeVertical = shouldUseVerticalLayout(totalWidthNeeded, totalChildren);

      let calculatedWidth;

      if (shouldBeVertical) {
        calculatedWidth = useExpandedLayout ? availableWidth - LAYOUT.CONTAINER_SIDE_MARGIN * 2 : availableWidth;
      } else {
        if (totalWidthNeeded > availableWidth) {
          const availableWidthPerButton = (availableWidth - totalSpacersWidth) / totalChildren;
          calculatedWidth = Math.floor(availableWidthPerButton) - LAYOUT.PADDINGS * 2;
        } else {
          calculatedWidth = Math.max(contentWidth, effectiveMinButtonWidth);
        }
      }

      if (totalChildren === 1 && !shouldBeVertical) {
        const singleButtonMaxWidth = availableWidth * (isCompactLayout ? 0.7 : LAYOUT.SINGLE_BUTTON_WIDTH_FACTOR);
        const effectiveSingleMinWidth = useExpandedLayout ? LAYOUT.MIN_BUTTON_WIDTH * 1.2 : LAYOUT.MIN_BUTTON_WIDTH;

        calculatedWidth = Math.max(
          effectiveSingleMinWidth - LAYOUT.PADDINGS * 2,
          Math.min(calculatedWidth, singleButtonMaxWidth - LAYOUT.PADDINGS * 2),
        );
      }

      return Math.floor(calculatedWidth);
    },
    [availableWidth, isCompactLayout, useExpandedLayout, shouldUseVerticalLayout],
  );

  const calculateVisualParameters = useCallback(
    (calculatedWidth: number, totalChildren: number) => {
      const buttonWidth = Math.max(calculatedWidth, LAYOUT.MIN_BUTTON_WIDTH_LARGE) + LAYOUT.PADDINGS * 2;
      const totalButtonWidth = buttonWidth * totalChildren;
      const totalSpacersWidth = (totalChildren - 1) * LAYOUT.BUTTON_MARGIN;
      const totalWidthNeeded = totalButtonWidth + totalSpacersWidth;

      const shouldBeVertical = shouldUseVerticalLayout(totalWidthNeeded, totalChildren);

      const buttonRadius = LAYOUT.PILL_BORDER_RADIUS;

      return { buttonRadius, shouldBeVertical };
    },
    [shouldUseVerticalLayout],
  );

  const calculateContainerHeight = useCallback(
    (childrenCount: number, isVerticalLayout: boolean) => {
      const buttonHeight = getScaledButtonHeight(fontScale);
      if (!isVerticalLayout) return { height: '8%', minHeight: buttonHeight };

      const totalButtonsHeight = childrenCount * buttonHeight;
      const totalMarginsHeight = (childrenCount - 1) * LAYOUT.BUTTON_MARGIN;
      const calculatedHeight = totalButtonsHeight + totalMarginsHeight;

      return { height: calculatedHeight };
    },
    [fontScale],
  );

  const calculateButtonFontSize = useMemo(() => {
    const divisor = useExpandedLayout ? 22 : isCompactLayout ? 28 : 24;
    const baseSize = PixelRatio.roundToNearestPixel(width / divisor);
    return Math.min(LAYOUT.MAX_BUTTON_FONT_SIZE, baseSize);
  }, [width, isCompactLayout, useExpandedLayout]);

  return {
    calculateButtonWidth,
    calculateVisualParameters,
    calculateContainerHeight,
    buttonFontSize: calculateButtonFontSize,
  };
};

const containerStyles = StyleSheet.create({
  measureAbsolute: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  measureInline: {
    alignSelf: 'stretch',
  },
  root: {
    alignSelf: 'center',
    height: '8%',
    minHeight: LAYOUT.BUTTON_HEIGHT,
    marginHorizontal: LAYOUT.CONTAINER_SIDE_MARGIN,
  },
  rootAbsolute: {
    position: 'absolute',
  },
  rootInline: {},
  rootPre: {
    position: 'absolute',
    bottom: -1000,
  },
  rootPost: {
    flexDirection: 'row',
    overflow: 'hidden',
  },
  rootPostVertical: {
    flexDirection: 'column',
    overflow: 'hidden',
  },
  childWrapper: {
    width: '100%',
  },
});

const buttonStyles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  iconContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 24,
    minHeight: 24,
    overflow: 'visible',
    alignSelf: 'center',
  },
  centeredText: {
    textAlign: 'center',
    textAlignVertical: 'center',
  },
});

const buttonContentStaticStyles = StyleSheet.create({
  root: {
    height: LAYOUT.BUTTON_HEIGHT,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  marginRight: {
    marginRight: LAYOUT.BUTTON_MARGIN,
  },
  marginBottom: {
    marginBottom: LAYOUT.BUTTON_MARGIN,
  },
  textBase: {
    fontWeight: '600',
    marginLeft: LAYOUT.ICON_MARGIN,
    backgroundColor: 'transparent',
    textAlign: 'center',
    textAlignVertical: 'center',
  },
  contentContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    height: '100%',
  },
});

interface FContainerProps {
  children: ReactNode | ReactNode[];
  inline?: boolean;
}

interface FButtonProps {
  text: string;
  icon: ReactNode;
  width?: number;
  last?: boolean;
  singleChild?: boolean;
  isVertical?: boolean;
  borderRadius?: number;
  fontSize?: number;
  buttonHeight?: number;
  testID?: string;
  onPress: () => void;
  onLongPress?: () => void;
}

interface ButtonContentProps {
  icon: ReactNode;
  text: string;
  textStyle: StyleProp<TextStyle>;
  buttonHeight: number;
}

const getScaledIconSize = (fontSize: number): number => {
  return Math.max(Math.round(fontSize * 1.2), 16);
};

const ButtonContent = ({ icon, text, textStyle, buttonHeight }: ButtonContentProps) => {
  const computedStyle = StyleSheet.flatten(textStyle);
  const fontSize = computedStyle.fontSize || LAYOUT.MAX_BUTTON_FONT_SIZE;
  const iconSize = getScaledIconSize(Number(fontSize));

  let scaledIcon;

  if (React.isValidElement(icon)) {
    const iconElement = icon as React.ReactElement;

    scaledIcon = React.cloneElement(iconElement as React.ReactElement<Record<string, unknown>>, {
      ...(iconElement.props as Record<string, unknown>),
      size: iconSize,
      width: iconSize,
      height: iconSize,
    });
  } else {
    scaledIcon = icon;
  }

  return (
    <View style={[buttonContentStaticStyles.contentContainer, { minHeight: buttonHeight }]}>
      <View style={buttonStyles.iconContainer}>{scaledIcon}</View>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        style={[textStyle, buttonStyles.centeredText, { lineHeight: fontSize * 1.2 }]}
      >
        {text}
      </Text>
    </View>
  );
};

export const FButton = ({
  text,
  icon,
  width,
  last,
  singleChild,
  isVertical,
  borderRadius = LAYOUT.PILL_BORDER_RADIUS,
  fontSize = LAYOUT.MAX_BUTTON_FONT_SIZE,
  buttonHeight = LAYOUT.BUTTON_HEIGHT,
  testID,
  ...props
}: FButtonProps) => {
  const { colors } = useTheme();
  const scale = useRef(new Animated.Value(1)).current;

  const animateScaleTo = useCallback(
    (toValue: number) => {
      Animated.timing(scale, {
        toValue,
        duration: BUTTON_SCALE_ANIMATION_DURATION_MS,
        useNativeDriver: true,
      }).start();
    },
    [scale],
  );

  const customButtonStyles = useMemo(() => {
    const baseStyles = { ...buttonContentStaticStyles.root };
    return {
      root: {
        ...baseStyles,
        height: buttonHeight,
        minHeight: buttonHeight,
        backgroundColor: colors.buttonBackgroundColor,
      },
      text: {
        color: colors.buttonAlternativeTextColor,
        fontSize,
      },
      marginRight: buttonContentStaticStyles.marginRight,
      marginBottom: buttonContentStaticStyles.marginBottom,
      textBase: buttonContentStaticStyles.textBase,
    };
  }, [colors, fontSize, buttonHeight]);

  const style: ViewStyle = {};
  const additionalStyles = !last ? (isVertical ? customButtonStyles.marginBottom : customButtonStyles.marginRight) : {};

  if (width) {
    style.paddingHorizontal = LAYOUT.PADDINGS;
    if (singleChild && !isVertical) {
      style.width = width * LAYOUT.SINGLE_BUTTON_WIDTH_FACTOR + LAYOUT.PADDINGS * 2;
    } else {
      style.width = isVertical ? '100%' : width + LAYOUT.PADDINGS * 2;
    }
  }

  const textStyle = [customButtonStyles.textBase, customButtonStyles.text];

  const handlePressIn = useCallback(() => {
    animateScaleTo(BUTTON_SCALE_PRESSED);
  }, [animateScaleTo]);

  const handlePressOut = useCallback(() => {
    animateScaleTo(1);
  }, [animateScaleTo]);

  return (
    <Animated.View style={[additionalStyles, { transform: [{ scale }] }]}>
      <TouchableOpacity
        accessibilityLabel={text}
        accessibilityRole="button"
        testID={testID}
        activeOpacity={1}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        style={[buttonStyles.root, customButtonStyles.root, style, { borderRadius }]}
        {...props}
      >
        <ButtonContent icon={icon} text={text} textStyle={textStyle} buttonHeight={buttonHeight} />
      </TouchableOpacity>
    </Animated.View>
  );
};

type FContainerContentProps = FContainerProps & { isDrawerOpen: boolean; isStandaloneWide?: boolean };

const FContainerContent = forwardRef<View, FContainerContentProps>(({ isDrawerOpen, isStandaloneWide = false, ...props }, ref) => {
  const insets = useSafeAreaInsets();
  const { height, width, fontScale } = useWindowDimensions();
  const isCompactLayout = width < REGULAR_LAYOUT_MIN_WIDTH;
  const scaledButtonHeight = getScaledButtonHeight(fontScale);

  const childrenCount = React.Children.toArray(props.children).filter(Boolean).length;

  const [parentWidth, setParentWidth] = useState<number | undefined>();
  const availableWidth = useMemo(() => getFloatButtonAvailableWidth(width, isDrawerOpen, parentWidth), [width, isDrawerOpen, parentWidth]);

  const [layoutReady, setLayoutReady] = useState<boolean>(() => availableWidth > 0);
  const { calculateButtonWidth, calculateVisualParameters, calculateContainerHeight, buttonFontSize } = useFloatButtonLayout(
    width,
    availableWidth,
    isDrawerOpen || isStandaloneWide,
    isCompactLayout,
    fontScale,
  );

  // Compute initial geometry up-front so the slide-in animation starts at the final (computed) size,
  // avoiding a visible "big-to-small" jump during the entrance animation.
  const initialGeometry = useMemo(() => {
    if (availableWidth <= 0) {
      return {
        calculatedWidth: undefined as number | undefined,
        shouldBeVertical: false,
        buttonRadius: LAYOUT.PILL_BORDER_RADIUS,
      };
    }
    const calculatedWidth = calculateButtonWidth(availableWidth, childrenCount);
    const { buttonRadius, shouldBeVertical } = calculateVisualParameters(calculatedWidth, childrenCount);
    return { calculatedWidth, shouldBeVertical, buttonRadius };
  }, [availableWidth, calculateButtonWidth, calculateVisualParameters, childrenCount]);

  const [newWidth, setNewWidth] = useState<number | undefined>(() => initialGeometry.calculatedWidth);
  const [isVertical, setIsVertical] = useState<boolean>(() => initialGeometry.shouldBeVertical);
  const [buttonBorderRadius, setButtonBorderRadius] = useState<number>(() => initialGeometry.buttonRadius);

  const latest = useRef({ newWidth, isVertical, buttonBorderRadius });
  latest.current = { newWidth, isVertical, buttonBorderRadius };

  const layoutWidth = useRef<number>(availableWidth);
  const availableWidthRef = useRef(availableWidth);
  availableWidthRef.current = availableWidth;
  // Avoid running the animation on the very first layout calculation.
  // We already set initial geometry, so we can skip this first pass to prevent redundant state churn.
  const isFirstLayoutCalculation = useRef(true);

  const bottomInsets = useMemo(
    () => ({
      bottom: getFloatButtonBottomOffset(insets.bottom),
    }),
    [insets.bottom],
  );

  const { slideAnimation } = useFloatButtonAnimation(height);

  const handleBorderRadiusAnimation = useCallback((buttonRadius: number, shouldBeVertical: boolean, calculatedWidth: number) => {
    setNewWidth(calculatedWidth);
    setIsVertical(shouldBeVertical);
    setButtonBorderRadius(buttonRadius);
  }, []);

  const calculateLayout = useCallback(() => {
    if (!layoutReady || layoutWidth.current <= 0) return;

    scheduleInNextFrame(() => {
      // Stale frame: available width changed since this pass was scheduled.
      if (availableWidthRef.current !== availableWidth) return;
      const calculatedWidth = calculateButtonWidth(layoutWidth.current, childrenCount);
      const { buttonRadius, shouldBeVertical } = calculateVisualParameters(calculatedWidth, childrenCount);

      if (isFirstLayoutCalculation.current) {
        isFirstLayoutCalculation.current = false;
        return;
      }

      const prev = latest.current;
      const widthDelta = Math.abs((prev.newWidth ?? 0) - calculatedWidth);
      const buttonRadiusDelta = Math.abs(buttonRadius - prev.buttonBorderRadius);

      const widthEps = childrenCount === 1 ? 1 : 2;
      const radiusEps = 0.5;
      if (shouldBeVertical === prev.isVertical) {
        if (widthDelta <= widthEps && buttonRadiusDelta <= radiusEps) return;
      }

      if (shouldBeVertical !== prev.isVertical || widthDelta > widthEps) {
        handleBorderRadiusAnimation(buttonRadius, shouldBeVertical, calculatedWidth);
      } else {
        setNewWidth(calculatedWidth);
        setIsVertical(shouldBeVertical);
        setButtonBorderRadius(buttonRadius);
      }
    });
  }, [
    layoutReady,
    availableWidth,
    calculateButtonWidth,
    calculateVisualParameters,
    handleBorderRadiusAnimation,
    childrenCount,
    setNewWidth,
    setIsVertical,
    setButtonBorderRadius,
  ]);

  const debouncedCalculateLayout = useMemo(() => debounce(calculateLayout, 16), [calculateLayout]);

  useEffect(() => {
    debouncedCalculateLayout();
    return () => debouncedCalculateLayout.cancel();
  }, [debouncedCalculateLayout, width, height, childrenCount, fontScale]);

  // Re-fit without debounce when the layout inputs change (first measurement, resize, children).
  const layoutInputs = `${availableWidth}:${isDrawerOpen}:${isStandaloneWide}:${isCompactLayout}:${childrenCount}`;
  const appliedLayoutInputs = useRef(layoutInputs);
  useEffect(() => {
    if (appliedLayoutInputs.current === layoutInputs) return;
    appliedLayoutInputs.current = layoutInputs;
    if (availableWidth <= 0) return;

    const calculatedWidth = calculateButtonWidth(availableWidth, childrenCount);
    const { buttonRadius, shouldBeVertical } = calculateVisualParameters(calculatedWidth, childrenCount);
    handleBorderRadiusAnimation(buttonRadius, shouldBeVertical, calculatedWidth);
  }, [layoutInputs, availableWidth, calculateButtonWidth, calculateVisualParameters, handleBorderRadiusAnimation, childrenCount]);

  const onMeasureLayout = (event: LayoutChangeEvent) => {
    const { width: measured } = event.nativeEvent.layout;
    if (measured > 0 && Math.abs((parentWidth ?? 0) - measured) > 1) {
      setParentWidth(measured);
    }
  };

  const onLayout = (event: LayoutChangeEvent) => {
    const { width: currentLayoutWidth } = event.nativeEvent.layout;

    if (currentLayoutWidth > 0) {
      if (Math.abs(layoutWidth.current - currentLayoutWidth) > 2) {
        layoutWidth.current = currentLayoutWidth;
      }

      if (!layoutReady) {
        setLayoutReady(true);
      }
    }
  };

  const renderChild = (child: ReactNode, index: number, array: ReactNode[]): ReactNode => {
    if (typeof child === 'string') {
      return (
        <View key={index} style={[containerStyles.childWrapper, { width: effectiveNewWidth }]}>
          <Text adjustsFontSizeToFit numberOfLines={1}>
            {child}
          </Text>
        </View>
      );
    }

    const isSingleChild = array.length === 1;

    return React.cloneElement(child as React.ReactElement<Record<string, unknown>>, {
      width: effectiveNewWidth,
      key: index,
      last: index === array.length - 1,
      singleChild: isSingleChild,
      isVertical,
      borderRadius: buttonBorderRadius,
      fontSize: buttonFontSize,
      buttonHeight: scaledButtonHeight,
    });
  };

  const containerHeight = useMemo(
    () => calculateContainerHeight(childrenCount, isVertical),
    [calculateContainerHeight, childrenCount, isVertical],
  );

  const effectiveNewWidth = newWidth ?? layoutWidth.current;
  const isPositioned = Boolean(effectiveNewWidth) && parentWidth !== undefined;

  const combinedStyles = useMemo(
    () => [
      containerStyles.root,
      props.inline ? containerStyles.rootInline : containerStyles.rootAbsolute,
      bottomInsets,
      isPositioned ? (isVertical ? containerStyles.rootPostVertical : containerStyles.rootPost) : containerStyles.rootPre,
      isVertical ? containerHeight : { minHeight: scaledButtonHeight },
      { transform: [{ translateY: slideAnimation }] },
    ],
    [props.inline, bottomInsets, isPositioned, isVertical, containerHeight, slideAnimation, scaledButtonHeight],
  );

  return (
    <View
      style={props.inline ? containerStyles.measureInline : containerStyles.measureAbsolute}
      pointerEvents="box-none"
      onLayout={onMeasureLayout}
      testID="FContainerMeasure"
    >
      <Animated.View ref={ref} onLayout={onLayout} style={combinedStyles}>
        {layoutReady ? React.Children.toArray(props.children).filter(Boolean).map(renderChild) : props.children}
      </Animated.View>
    </View>
  );
});

const DrawerFContainer = forwardRef<View, FContainerProps>((props, ref) => {
  const isDrawerOpen = useDrawerStatus() === 'open';
  return <FContainerContent {...props} ref={ref} isDrawerOpen={isDrawerOpen} />;
});

export const FContainer = forwardRef<View, FContainerProps>((props, ref) => {
  const drawerStatus = React.useContext(DrawerStatusContext);
  const { width, height } = useWindowDimensions();
  return drawerStatus === undefined ? (
    <FContainerContent
      {...props}
      ref={ref}
      isDrawerOpen={false}
      isStandaloneWide={Math.min(width, height) >= WIDE_LAYOUT_MIN_LENGTH || isDesktop}
    />
  ) : (
    <DrawerFContainer {...props} ref={ref} />
  );
});

const BOTTOM_FADE_HEIGHT = 50;

const bottomFadeStyles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
});

const BOTTOM_FADE_GRADIENT_START = { x: 0.5, y: 1 };
const BOTTOM_FADE_GRADIENT_END = { x: 0.5, y: 0 };

export const FloatButtonsBottomFade = React.memo(() => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();

  const heightStyle = useMemo(() => ({ height: BOTTOM_FADE_HEIGHT + insets.bottom }), [insets.bottom]);
  const gradientColors = useMemo(() => [colors.background, withAlpha(colors.background, 0)], [colors.background]);

  return (
    <View pointerEvents="none" style={[bottomFadeStyles.wrapper, heightStyle]}>
      <LinearGradient
        colors={gradientColors}
        start={BOTTOM_FADE_GRADIENT_START}
        end={BOTTOM_FADE_GRADIENT_END}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
});
