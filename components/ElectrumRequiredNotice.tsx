import { useCallback, useRef } from 'react';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as BlueElectrum from '../blue_modules/BlueElectrum';
import { useSettings } from '../hooks/context/useSettings';
import { DetailViewStackParamList } from '../navigation/DetailViewStackParamList';
import presentAlert from './Alert';
import loc from '../loc';

const ElectrumRequiredNotice = ({ message = loc.settings.continuity_electrum_required }: { message?: string }) => {
  const navigation = useNavigation<NativeStackNavigationProp<DetailViewStackParamList>>();
  const showing = useRef(false);
  const { setIsElectrumDisabled } = useSettings();

  useFocusEffect(
    useCallback(() => {
      let active = true;
      // The settings context starts conservatively offline until storage loads.
      BlueElectrum.isDisabled()
        .then(disabled => {
          if (!active || !disabled || showing.current) return;
          showing.current = true;
          presentAlert({
            message,
            buttons: [
              {
                text: loc._.cancel,
                style: 'cancel',
                onPress: () => {
                  showing.current = false;
                  navigation.goBack();
                },
              },
              {
                text: loc.settings.continuity_electrum_enable,
                onPress: async () => {
                  showing.current = false;
                  try {
                    await BlueElectrum.setDisabled(false);
                    setIsElectrumDisabled(false);
                  } catch (_) {
                    presentAlert({ message: loc.settings.continuity_electrum_enable_error });
                  }
                },
              },
            ],
          });
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }, [message, navigation, setIsElectrumDisabled]),
  );

  return null;
};

export default ElectrumRequiredNotice;
