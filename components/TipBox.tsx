import React from 'react';
import { View, StyleSheet, ViewStyle, Pressable } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons';
import { useTheme } from './themes';
import BlueText from './BlueText';
import loc from '../loc';
interface TipBoxProps {
  number?: string;
  title?: string;
  description?: string;
  additionalDescription?: string;
  containerStyle?: ViewStyle;
  onDismiss?: () => void;
}

const TipBox: React.FC<TipBoxProps> = ({ number, title, description, additionalDescription, containerStyle, onDismiss }) => {
  const { colors } = useTheme();
  const stylesHook = StyleSheet.create({
    tipBox: {
      backgroundColor: colors.ballOutgoingExpired,
      borderRadius: 12,
      padding: 16,
      marginBottom: 24,
      ...containerStyle,
    },
    tipHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: number || title || onDismiss ? 16 : 0,
    },
    tipHeaderText: {
      marginLeft: 4,
      flex: 1,
    },
    description: {
      marginBottom: additionalDescription ? 16 : 0,
    },
  });

  return (
    <View style={stylesHook.tipBox}>
      {(number || title || onDismiss) && (
        <View style={stylesHook.tipHeader}>
          {number && (
            <View style={styles.vaultKeyCircle}>
              <BlueText style={styles.vaultKeyText}>{number}</BlueText>
            </View>
          )}
          {title && (
            <BlueText bold accessibilityRole="header" style={stylesHook.tipHeaderText}>
              {title}
            </BlueText>
          )}
          {onDismiss && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={title ? `${loc._.close}: ${title}` : loc._.close}
              onPress={onDismiss}
              style={styles.closeButton}
            >
              <Ionicons accessible={false} name="close" size={22} color={colors.foregroundColor} />
            </Pressable>
          )}
        </View>
      )}
      {description && <BlueText style={stylesHook.description}>{description}</BlueText>}
      {additionalDescription && <BlueText>{additionalDescription}</BlueText>}
    </View>
  );
};

const styles = StyleSheet.create({
  closeButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginLeft: 'auto' },
  vaultKeyCircle: {
    width: 32,
    height: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  vaultKeyText: {
    fontSize: 18,
    fontWeight: 'bold',
  },
});

export default TipBox;
