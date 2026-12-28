import React, { useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import BlueText from './BlueText';
import ToolTipMenu from './TooltipMenu';
import loc from '../loc';
import DefaultPreference from 'react-native-default-preference';
import Handoff from 'react-native-handoff';
import { useSettings } from '../hooks/context/useSettings';
import { GROUP_IO_BLUEWALLET } from '../blue_modules/currency';
import { BlueApp } from '../class/blue-app';
import { HandOffComponentProps } from './types';

const HandOffComponent: React.FC<HandOffComponentProps> = ({ type, title, userInfo, url }) => {
  const { isHandOffUseEnabled } = useSettings();
  const [screenOverride, setScreenOverride] = useState<boolean | null>(null);
  const isFocused = useIsFocused();
  const enabled = screenOverride ?? isHandOffUseEnabled;

  return (
    <>
      {isFocused && enabled && <Handoff type={type} title={title} userInfo={userInfo} url={url} />}
      <ToolTipMenu
        title={loc.settings.general_continuity}
        accessibilityLabel={loc.settings.general_continuity}
        shouldOpenOnLongPress={false}
        actions={[{ id: 'handoff', text: loc.settings.general_continuity, menuState: enabled }]}
        onPressMenuItem={() => setScreenOverride(!enabled)}
      >
        <BlueText>{loc.settings.general_continuity}</BlueText>
      </ToolTipMenu>
    </>
  );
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
