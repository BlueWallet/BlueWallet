import { NativeEventEmitter } from 'react-native';
import EventEmitterModule from '../blue_modules/NativeEventEmitter';
import { getIsHandOffUseEnabled } from '../components/HandOffComponent';
import { handoffActivityToURL } from './handoffActivityToURL';
export { handoffActivityToURL } from './handoffActivityToURL';

export const getInitialHandoffURL = async (): Promise<string | null> => {
  const activity = await EventEmitterModule.getMostRecentUserActivity();
  return (await getIsHandOffUseEnabled()) ? handoffActivityToURL(activity) : null;
};

export const subscribeToHandoff = (listener: (url: string) => void): (() => void) => {
  const subscription = new NativeEventEmitter(EventEmitterModule).addListener('onUserActivityOpen', async activity => {
    if (!(await getIsHandOffUseEnabled())) return;
    const url = handoffActivityToURL(activity);
    if (url) listener(url);
  });
  return () => subscription.remove();
};
