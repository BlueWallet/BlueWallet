import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import NativeSettings from '../codegen/NativeSettingsModule';
import { handoffActivityToURL } from '../navigation/handoffActivityToURL';
import { useSettings } from '../hooks/context/useSettings';
import loc from '../loc';
import BlueText from './BlueText';
import ToolTipMenu from './TooltipMenu';
import { HandOffActivityType, HandOffComponentProps } from './types';

let nextId = 0;
export const isContinuitySupported = Number(Platform.Version) >= 37;

const HandOffComponent: React.FC<HandOffComponentProps> = ({ type, userInfo }) => {
  const { isHandOffUseEnabled } = useSettings();
  const [override, setOverride] = useState<boolean | null>(null);
  const focused = useIsFocused();
  const enabled = override ?? isHandOffUseEnabled;
  const id = useRef<string | null>(null);
  if (!id.current) id.current = String(++nextId);
  // Extended public keys expose wallet history and are deliberately excluded.
  const url = useMemo(
    () =>
      type === HandOffActivityType.ReceiveOnchain || type === HandOffActivityType.Transaction
        ? handoffActivityToURL({ activityType: type, userInfo })
        : null,
    [type, userInfo],
  );

  useEffect(() => {
    if (!isContinuitySupported || !focused || !enabled || !url) return;
    const activityId = id.current!;
    NativeSettings?.setContinuityActivity(activityId, url);
    return () => NativeSettings?.clearContinuityActivity(activityId);
  }, [focused, enabled, url]);

  if (!isContinuitySupported || !url) return null;
  return (
    <ToolTipMenu
      title={loc.settings.general_continuity}
      accessibilityLabel={loc.settings.general_continuity}
      shouldOpenOnLongPress={false}
      actions={[{ id: 'handoff', text: loc.settings.general_continuity, menuState: enabled }]}
      onPressMenuItem={() => setOverride(!enabled)}
    >
      <BlueText>{loc.settings.general_continuity}</BlueText>
    </ToolTipMenu>
  );
};

export const setIsHandOffUseEnabled = async (value: boolean) => {
  await NativeSettings?.setContinuityEnabled(value);
};
export const getIsHandOffUseEnabled = async (): Promise<boolean> =>
  isContinuitySupported ? ((await NativeSettings?.getContinuityEnabled()) ?? false) : false;

export default React.memo(HandOffComponent);
