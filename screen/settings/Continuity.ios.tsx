import React from 'react';
import { Linking } from 'react-native';
import { SettingsListItem } from '../../components/SettingsSection';
import { useSettings } from '../../hooks/context/useSettings';
import loc from '../../loc';

const Continuity = () => {
  const { isHandOffUseEnabled, setIsHandOffUseEnabledAsyncStorage } = useSettings();

  return (
    <>
      <SettingsListItem
        title={loc.settings.general_continuity}
        subtitle={loc.settings.general_continuity_e}
        switch={{ value: isHandOffUseEnabled, onValueChange: setIsHandOffUseEnabledAsyncStorage }}
      />
      <SettingsListItem
        title={loc.wallets.learn_more}
        accessibilityLabel={`${loc.settings.general_continuity}: ${loc.wallets.learn_more}`}
        onPress={() =>
          Linking.openURL('https://support.apple.com/102426').catch(error => console.warn('Unable to open Handoff help:', error))
        }
        chevron
        bottomDivider={false}
        testID="ContinuityLearnMore"
      />
    </>
  );
};

export default Continuity;
