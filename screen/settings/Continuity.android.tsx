import React from 'react';
import { Platform } from 'react-native';
import { SettingsListItem } from '../../components/SettingsSection';
import { continuityLabel } from '../../components/continuityLabel';
import { useSettings } from '../../hooks/context/useSettings';
import loc from '../../loc';

const Continuity = () => {
  const { isHandOffUseEnabled, setIsHandOffUseEnabledAsyncStorage } = useSettings();
  if (Number(Platform.Version) < 37) return null;

  return (
    <SettingsListItem
      title={continuityLabel}
      subtitle={loc.settings.general_continuity_android_e}
      switch={{ value: isHandOffUseEnabled, onValueChange: setIsHandOffUseEnabledAsyncStorage }}
      bottomDivider={false}
    />
  );
};

export default Continuity;
