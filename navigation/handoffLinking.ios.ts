import { NativeEventEmitter } from 'react-native';
import EventEmitterModule from '../blue_modules/NativeEventEmitter';
import { canOpenContinuityURL } from './continuityPreference';
import { handoffActivityToURL } from './handoffActivityToURL';
export { handoffActivityToURL } from './handoffActivityToURL';

export const getInitialHandoffURL = async (): Promise<string | null> => {
  const activity = await EventEmitterModule.getMostRecentUserActivity();
  return activity && (await canOpenContinuityURL()) ? handoffActivityToURL(activity) : null;
};

export const subscribeToHandoff = (listener: (url: string) => void): (() => void) => {
  let subscribed = true;
  let lastURL: string | null = null;
  let lastDelivery = 0;
  const deliver = async (activity: unknown) => {
    if (!activity || !(await canOpenContinuityURL())) return;
    const url = handoffActivityToURL(activity);
    if (!subscribed || !url || (url === lastURL && Date.now() - lastDelivery < 1000)) return;
    lastURL = url;
    lastDelivery = Date.now();
    listener(url);
  };
  const consumePending = async () => {
    try {
      const activity = await EventEmitterModule.getMostRecentUserActivity();
      if (subscribed) await deliver(activity);
    } catch (_) {}
  };
  const subscription = new NativeEventEmitter(EventEmitterModule).addListener('onUserActivityOpen', activity => {
    deliver(activity).catch(() => {});
    // The saved copy may already contain a newer activity. Deliver it too;
    // the URL deduplication above suppresses the usual identical saved copy.
    EventEmitterModule.getMostRecentUserActivity()
      .then(deliver)
      .catch(() => {});
  });
  // Another native event can have listeners before navigation subscribes.
  // Drain anything that arrived in that gap as well as future events.
  consumePending();
  return () => {
    subscribed = false;
    subscription.remove();
  };
};
