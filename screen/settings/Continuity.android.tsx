import React from 'react';
import { Linking, Platform } from 'react-native';
import { SettingsListItem } from '../../components/SettingsSection';
import { getContinuityLabel } from '../../components/continuityLabel';
import { useSettings } from '../../hooks/context/useSettings';
import loc from '../../loc';

const Continuity = () => {
  const { isHandOffUseEnabled, setIsHandOffUseEnabledAsyncStorage } = useSettings();
  if (Number(Platform.Version) < 37) return null;

  return (
    <>
      <SettingsListItem
        title={getContinuityLabel()}
        subtitle={loc.settings.general_continuity_android_e}
        switchTestID="ContinuitySwitch"
        switch={{ value: isHandOffUseEnabled, onValueChange: setIsHandOffUseEnabledAsyncStorage }}
      />
      <SettingsListItem
        title={loc.wallets.learn_more}
        accessibilityLabel={`${getContinuityLabel()}: ${loc.wallets.learn_more}`}
        onPress={() =>
          Linking.openURL('https://developer.android.com/develop/better-together/continue-on').catch(error =>
            console.warn('Unable to open Continue On help:', error),
          )
        }
        chevron
        bottomDivider={false}
        testID="ContinuityLearnMore"
      />
    </>
  );
};

export default Continuity;
