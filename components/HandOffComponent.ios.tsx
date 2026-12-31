import React, { useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import DefaultPreference from 'react-native-default-preference';
import Handoff from 'react-native-handoff';
import { useSettings } from '../hooks/context/useSettings';
import useScreenMenuActions from '../hooks/useScreenMenuActions';
import { GROUP_IO_BLUEWALLET } from '../blue_modules/currency';
import { BlueApp } from '../class/blue-app';
import { HandOffActivityType, HandOffComponentProps } from './types';
import { handoffActivityToURL } from '../navigation/handoffActivityToURL';

const HandOffComponent: React.FC<HandOffComponentProps> = ({ type, title, userInfo, url }) => {
  const { isHandOffUseEnabled } = useSettings();
  const [screenOverride, setScreenOverride] = useState<boolean | null>(null);
  const isFocused = useIsFocused();
  const enabled = screenOverride ?? isHandOffUseEnabled;

  const activityURL = handoffActivityToURL({ activityType: type, userInfo });
  const eligible = !!activityURL && !url;
  // Pass the sanitized public data, not the original input, to the native activity.
  const safeUserInfo =
    type === HandOffActivityType.Xpub && activityURL
      ? {
          ...userInfo,
          xpub: decodeURIComponent(activityURL.split('xpub=')[1].split('&')[0]),
        }
      : userInfo;

  useScreenMenuActions(
    {
      toggleContinuity: eligible ? () => setScreenOverride(!enabled) : undefined,
    },
    undefined,
    {
      toggleContinuity: { checked: enabled },
    },
  );

  return isFocused && enabled && eligible ? <Handoff type={type} title={title} userInfo={safeUserInfo} url={url} /> : null;
};

const MemoizedHandOffComponent = React.memo(HandOffComponent);

export const setIsHandOffUseEnabled = async (value: boolean) => {
  try {
    await DefaultPreference.setName(GROUP_IO_BLUEWALLET);
    await DefaultPreference.set(BlueApp.HANDOFF_STORAGE_KEY, value.toString());
    console.debug('setIsHandOffUseEnabled', value);
  } catch (error) {
    console.error('Error setting handoff enabled status:', error);
    throw error; // Propagate error to caller
  }
};

export const getIsHandOffUseEnabled = async (): Promise<boolean> => {
  try {
    await DefaultPreference.setName(GROUP_IO_BLUEWALLET);
    const isEnabledValue = await DefaultPreference.get(BlueApp.HANDOFF_STORAGE_KEY);
    const result = isEnabledValue === 'true';
    console.debug('getIsHandOffUseEnabled', result);
    return result;
  } catch (error) {
    console.error('Error getting handoff enabled status:', error);
    return false;
  }
};

export default MemoizedHandOffComponent;
