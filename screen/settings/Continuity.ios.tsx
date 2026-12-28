import React from 'react';
import { Linking } from 'react-native';
import { SettingsListItem } from '../../components/SettingsSection';
import { continuityLabel } from '../../components/continuityLabel';
import { useSettings } from '../../hooks/context/useSettings';
import loc from '../../loc';

const Continuity = () => {
  const { isHandOffUseEnabled, setIsHandOffUseEnabledAsyncStorage } = useSettings();

  return (
    <>
      <SettingsListItem
        title={continuityLabel}
        subtitle={loc.settings.general_handoff_description}
        switch={{ value: isHandOffUseEnabled, onValueChange: setIsHandOffUseEnabledAsyncStorage }}
      />
      <SettingsListItem
        title={loc.wallets.learn_more}
        accessibilityLabel={`${continuityLabel}: ${loc.wallets.learn_more}`}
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
