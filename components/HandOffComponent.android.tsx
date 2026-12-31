import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import NativeSettings from '../codegen/NativeSettingsModule';
import { handoffActivityToURL } from '../navigation/handoffActivityToURL';
import { useSettings } from '../hooks/context/useSettings';
import useScreenMenuActions from '../hooks/useScreenMenuActions';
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
      type === HandOffActivityType.ReceiveOnchain ||
      type === HandOffActivityType.Transaction ||
      type === HandOffActivityType.ViewInBlockExplorer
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

  useScreenMenuActions(
    {
      toggleContinuity: isContinuitySupported && url ? () => setOverride(!enabled) : undefined,
    },
    undefined,
    {
      toggleContinuity: { checked: enabled },
    },
  );

  return null;
};

export const setIsHandOffUseEnabled = async (value: boolean) => {
  await NativeSettings?.setContinuityEnabled(value);
};
export const getIsHandOffUseEnabled = async (): Promise<boolean> =>
  isContinuitySupported ? ((await NativeSettings?.getContinuityEnabled()) ?? false) : false;

export default React.memo(HandOffComponent);
