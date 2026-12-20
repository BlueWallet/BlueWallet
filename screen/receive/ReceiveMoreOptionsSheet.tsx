import React, { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';

import ListItem from '../../components/ListItem';
import loc from '../../loc';
import { ReceiveDetailsStackParamList } from '../../navigation/ReceiveDetailsStackParamList';

const ReceiveMoreOptionsSheet = () => {
  const insets = useSafeAreaInsets();
  const safeAreaInsets = { paddingBottom: 16 + insets.bottom, paddingLeft: 8 + insets.left, paddingRight: 8 + insets.right };
  const navigation = useNavigation<NativeStackNavigationProp<ReceiveDetailsStackParamList, 'ReceiveMoreOptions'>>();
  const route = useRoute<RouteProp<ReceiveDetailsStackParamList, 'ReceiveMoreOptions'>>();
  const { address, currentLabel, currentAmount, currentUnit, preferredUnit } = route.params;

  const navigateToCustomAmount = useCallback(() => {
    navigation.replace('ReceiveCustomAmount', { address, currentLabel, currentAmount, currentUnit, preferredUnit });
  }, [navigation, address, currentLabel, currentAmount, currentUnit, preferredUnit]);

  const navigateToAddressLabel = useCallback(() => {
    navigation.replace('ReceiveAddressLabel', { address });
  }, [navigation, address]);

  return (
    <View style={[styles.root, safeAreaInsets]}>
      <ListItem
        title={loc.receive.details_setAmount}
        subtitle={loc.receive.option_amount_subtitle}
        chevron
        onPress={navigateToCustomAmount}
        testID="ReceiveWithAmountOption"
      />
      <ListItem
        title={loc.receive.option_label}
        subtitle={loc.receive.option_label_subtitle}
        chevron
        bottomDivider={false}
        onPress={navigateToAddressLabel}
        testID="AddressLabelOption"
      />
    </View>
  );
};

export default ReceiveMoreOptionsSheet;

const styles = StyleSheet.create({
  root: {
    paddingHorizontal: 8,
    paddingBottom: 16,
  },
});
