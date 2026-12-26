import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, AppStateStatus, DeviceEventEmitter, EmitterSubscription, Platform } from 'react-native';
import { getApplicationName, getSystemName, getSystemVersion, getVersion, hasGmsSync, hasHmsSync } from 'react-native-device-info';
import {
  Notification as RNNotification,
  NotificationBackgroundFetchResult,
  NotificationCompletion,
  Notifications,
} from 'react-native-notifications';
import { checkNotifications, PermissionStatus, requestNotifications, RESULTS } from 'react-native-permissions';
import DefaultPreference from 'react-native-default-preference';
import type { BoltzReverseSwap } from '@arkade-os/boltz-swap';
import loc from '../loc';
import { arkadePaymentPushUri, groundControlUri } from './constants';
import { fetch } from '../util/fetch';
import { errorMessage } from '../helpers/errorMessage';
import { sha256 } from '@noble/hashes/sha256';
import PushEncryption, { type PushEncryptionKey } from '../codegen/NativePushEncryption';
import UnifiedPush from '../codegen/NativeUnifiedPush';
import { uint8ArrayToHex } from './uint8array-extras';
import { PUSH_REDACTED_KEY, PUSH_STORAGE_GROUP } from './push-templates';

const PUSH_TOKEN = 'PUSH_TOKEN';
const NOTIFICATIONS_STORAGE = 'NOTIFICATIONS_STORAGE';
const PUSH_ENCRYPTED = 'PUSH_ENCRYPTED';
const RESUBSCRIBE_CHUNK_SIZE = 500;
const ANDROID_NOTIFICATION_CHANNEL_ID = 'channel_01';
export const NOTIFICATIONS_NO_AND_DONT_ASK_FLAG = 'NOTIFICATIONS_NO_AND_DONT_ASK_FLAG';
const GROUNDCONTROL_BASE_URI = 'GROUNDCONTROL_BASE_URI';
const PUSH_DELIVERY = 'PUSH_DELIVERY';
const UNIFIEDPUSH_ENDPOINT_EVENT = 'UnifiedPushEndpoint';
let endpointApplied: Promise<void> = Promise.resolve();
let baseURI = groundControlUri;
let notificationSubscriptions: EmitterSubscription[] = [];
let onProcessNotificationsHandler: undefined | (() => Promise<boolean>);
let walletAddressesProvider: undefined | (() => string[]);
const handledNotificationKeys = new Set<string>();
let pendingRegistrationPromise: Promise<boolean> | null = null;
let pendingRegistrationResolve: ((value: boolean) => void) | null = null;
let pendingRegistrationTimeout: ReturnType<typeof setTimeout> | undefined;
let lastPostedToken: TPushToken | null = null;

type TPushToken = {
  token: string;
  os: 'ios' | 'android' | 'unifiedpush';
  endpoint?: string;
};

type TPayload = {
  subText?: string;
  title?: string;
  identifier?: string;
  message?: string | object;
  foreground: boolean;
  userInteraction: boolean;
  address: string;
  txid: string;
  type: number;
  hash: string;
  walletID?: string;
  swapId?: string;
  pr?: string;
  data?: Record<string, unknown>;
};

function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

const createPushToken = (deviceToken: string): TPushToken => ({
  token: deviceToken,
  os: Platform.OS as 'ios' | 'android',
});

const settlePendingRegistration = (value: boolean) => {
  if (!pendingRegistrationResolve) return;
  const resolve = pendingRegistrationResolve;
  pendingRegistrationResolve = null;
  pendingRegistrationPromise = null;
  if (pendingRegistrationTimeout) {
    clearTimeout(pendingRegistrationTimeout);
    pendingRegistrationTimeout = undefined;
  }
  resolve(value);
};

const waitForRemoteRegistration = (timeoutMs = 10_000): Promise<boolean> => {
  if (pendingRegistrationPromise) return pendingRegistrationPromise;
  pendingRegistrationPromise = new Promise<boolean>(resolve => {
    pendingRegistrationResolve = resolve;
    pendingRegistrationTimeout = setTimeout(() => {
      settlePendingRegistration(false);
    }, timeoutMs);
  });
  Notifications.registerRemoteNotifications();
  return pendingRegistrationPromise;
};

const ensureAndroidNotificationChannel = () => {
  if (Platform.OS !== 'android') return;

  Notifications.setNotificationChannel({
    channelId: ANDROID_NOTIFICATION_CHANNEL_ID,
    name: 'BlueWallet notifications',
    description: 'Notifications about incoming payments',
    importance: 4,
    enableVibration: true,
    showBadge: true,
  });
};

const getNotificationKey = (payload: Partial<TPayload>, notification?: RNNotification) => {
  return JSON.stringify({
    identifier: notification?.identifier ?? payload.identifier ?? '',
    type: payload.type ?? '',
    hash: payload.hash ?? '',
    txid: payload.txid ?? '',
    address: payload.address ?? '',
    message: payload.message ?? '',
    tapped: !!payload.userInteraction, // a tap on a notification already received is not a duplicate
  });
};

const markNotificationHandled = (key: string) => {
  handledNotificationKeys.add(key);
  if (handledNotificationKeys.size > 100) {
    const oldestKey = handledNotificationKeys.values().next().value;
    if (oldestKey) handledNotificationKeys.delete(oldestKey);
  }
};

const normalizeNotificationPayload = (notification: RNNotification, status: Pick<TPayload, 'foreground' | 'userInteraction'>): TPayload => {
  const rawPayload =
    notification.payload && typeof notification.payload === 'object' ? (deepClone(notification.payload) as Record<string, unknown>) : {};
  const asRecord = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
  const nestedPayload = asRecord(rawPayload.data);
  const nestedData = asRecord(nestedPayload.data);

  const payload: TPayload = {
    ...rawPayload,
    ...nestedPayload,
    ...nestedData,
    title: notification.title ?? rawPayload.title,
    subText: rawPayload.subText ?? rawPayload.subtitle ?? notification.title,
    message: rawPayload.message ?? notification.body,
    identifier: notification.identifier,
    foreground: status.foreground,
    userInteraction: status.userInteraction,
  } as TPayload;

  delete payload.data;
  return payload;
};

const storeIncomingNotification = async (
  notification: RNNotification,
  status: Pick<TPayload, 'foreground' | 'userInteraction'>,
  completion?: ((response: NotificationCompletion) => void) | ((response: NotificationBackgroundFetchResult) => void),
) => {
  try {
    const payload = normalizeNotificationPayload(notification, status);
    const notificationKey = getNotificationKey(payload, notification);
    if (handledNotificationKeys.has(notificationKey)) {
      return;
    }
    markNotificationHandled(notificationKey);

    // a notification tapped in the Android tray comes without its text
    if (!payload.userInteraction && !payload.subText && !payload.message) {
      console.warn('Notification missing required fields:', payload);
      return;
    }

    await addNotification(payload);

    // a tap with the app active has no return from background to wait for
    if ((payload.foreground || (payload.userInteraction && AppState.currentState === 'active')) && onProcessNotificationsHandler) {
      await onProcessNotificationsHandler();
    }
  } catch (error) {
    console.error('Failed to store incoming notification:', error);
  } finally {
    if (completion) {
      if (status.foreground) {
        (completion as (response: NotificationCompletion) => void)({ alert: false, sound: false, badge: false });
      } else {
        (completion as (response: NotificationBackgroundFetchResult) => void)(NotificationBackgroundFetchResult.NO_DATA);
      }
    }
  }
};

const checkAndroidNotificationPermission = async () => {
  try {
    const { status } = await checkNotifications();
    console.log('Notification permission check:', status);
    return status === RESULTS.GRANTED;
  } catch (err) {
    console.error('Failed to check notification permission:', err);
    return false;
  }
};

export const checkNotificationPermissionStatus = async () => {
  try {
    const { status } = await checkNotifications();
    return status;
  } catch (error) {
    console.error('Failed to check notification permissions:', error);
    return 'unavailable'; // Return 'unavailable' if the status cannot be retrieved
  }
};

// Listener to monitor notification permission status changes while app is running
let currentPermissionStatus: PermissionStatus = 'unavailable';
const handleAppStateChange = async (nextAppState: AppStateStatus) => {
  try {
    if (nextAppState === 'active') {
      const isDisabledByUser = (await AsyncStorage.getItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG)) === 'true';
      if (!isDisabledByUser) {
        const newPermissionStatus = await checkNotificationPermissionStatus();
        if (newPermissionStatus !== currentPermissionStatus) {
          currentPermissionStatus = newPermissionStatus;
          // before the wallets are loaded there are no addresses to submit for a token that turns out to be new
          if (newPermissionStatus === 'granted' && walletAddressesProvider) {
            await initializeNotifications();
          }
        }
      }
    }
  } catch (error) {
    console.error('Failed handling app state notification refresh:', error);
  }
};

AppState.addEventListener('change', handleAppStateChange);

export const cleanUserOptOutFlag = async () => {
  return AsyncStorage.removeItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG);
};

/**
 * Should be called when user is most interested in receiving push notifications.
 * If we dont have a token it will show alert asking whether
 * user wants to receive notifications, and if yes - will configure push notifications.
 *
 * @returns {Promise<boolean>} TRUE if permissions were obtained, FALSE otherwise
 */
export const tryToObtainPermissions = async (): Promise<boolean> => {
  console.log('tryToObtainPermissions: Starting user-triggered permission request');

  if (!isNotificationsCapable && !(await getPushDelivery())) {
    console.log('tryToObtainPermissions: Device not capable');
    return false;
  }

  try {
    const rationale = {
      title: loc.settings.notifications,
      message: loc.notifications.would_you_like_to_receive_notifications,
      buttonPositive: loc._.ok,
      buttonNegative: loc.notifications.no_and_dont_ask,
    };

    const { status } = await requestNotifications(
      ['alert', 'sound', 'badge'],
      Platform.OS === 'android' && Platform.Version < 33 ? rationale : undefined,
    );
    if (status !== RESULTS.GRANTED) {
      console.log('tryToObtainPermissions: Permission denied');
      return false;
    }
    return configureNotifications();
  } catch (error) {
    console.error('Error requesting notification permissions:', error);
    return false;
  }
};

/** The server keeps the addresses of a token, but sends it nothing. */
const silencePushToken = (pushToken: TPushToken) =>
  postTokenSetting(pushToken, { level_all: false }).catch(error =>
    console.warn('Failed to turn notifications off for the previous token:', error),
  );

export const getDefaultUri = () => groundControlUri;

/** The server in use: the user's own if they set one. */
export const getGroundControlURI = async (): Promise<string> => {
  baseURI = (await AsyncStorage.getItem(GROUNDCONTROL_BASE_URI)) || groundControlUri;
  return baseURI;
};

export const isGroundControlUriValid = async (uri: string): Promise<boolean> => {
  try {
    const response = await fetch(`${uri}/ping`, { headers: _getHeaders() });
    const json = await response.json();
    return !!json.description;
  } catch (_) {
    return false;
  }
};

/**
 * Moves notifications to another GroundControl server; an empty uri means the default one.
 * The server we leave is told to stop and the token is forgotten: for the new server it is a token it has not seen, and
 * gets the encryption key and the addresses of all wallets. If it does not take them, every launch tries again.
 */
export const setGroundControlURI = async (uri: string): Promise<void> => {
  const next = uri.trim().replace(/\/+$/, '') || groundControlUri;
  if (next === (await getGroundControlURI())) return;

  const distributor = await getPushDelivery();
  if (distributor) {
    // found out now, while everything still works with the current server
    const ping = await (await fetch(`${next}/ping`, { headers: _getHeaders() })).json();
    if (!ping.vapid_public_key) throw new Error(loc.notifications.unifiedpush_not_supported);
  }

  const pushToken = await getPushToken();
  if (pushToken?.token) await silencePushToken(pushToken);
  baseURI = next;
  await AsyncStorage.setItem(GROUNDCONTROL_BASE_URI, next);
  // an endpoint accepts pushes only from the server whose VAPID key it was requested with
  if (distributor) await UnifiedPush?.unregister();
  await AsyncStorage.multiRemove([PUSH_TOKEN, PUSH_ENCRYPTED]);
  lastPostedToken = null;

  // addresses are not submitted for one who opted out: turning notifications on does it
  if ((await AsyncStorage.getItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG)) === 'true') return;
  if (distributor) await setPushDelivery(distributor);
  else if (pushToken?.token) await applyPushToken(pushToken);
};

export const enqueueTestPushNotification = async (): Promise<void> => {
  const pushToken = await getPushToken();
  if (!pushToken?.token || !pushToken?.os) {
    throw new Error('No push token available');
  }

  const response = await fetch(`${baseURI}/enqueue`, {
    method: 'POST',
    headers: _getHeaders(),
    body: JSON.stringify({
      type: 5,
      token: pushToken.token,
      os: pushToken.os,
      text: 'Test push notification',
    }),
  });

  if (!response.ok) {
    throw new Error(`Enqueue request failed with status ${response.status}: ${response.statusText}`);
  }
};

/**
 * Submits onchain bitcoin addresses and ln invoice preimage hashes to GroundControl server, so later we could
 * be notified if they were paid
 *
 * @param addresses {string[]}
 * @param hashes {string[]}
 * @param txids {string[]}
 * @returns {Promise<object>} Response object from API rest call
 */
export const majorTomToGroundControl = async (addresses: string[], hashes: string[], txids: string[]) => {
  console.log('majorTomToGroundControl: Starting notification registration', {
    addressCount: addresses?.length,
    hashCount: hashes?.length,
    txidCount: txids?.length,
  });

  try {
    await getGroundControlURI();
    const noAndDontAskFlag = await AsyncStorage.getItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG);
    if (noAndDontAskFlag === 'true') {
      console.warn('User has opted out of notifications.');
      return;
    }

    if (!Array.isArray(addresses) || !Array.isArray(hashes) || !Array.isArray(txids)) {
      throw new Error('No addresses, hashes, or txids provided');
    }

    const pushToken = await getPushToken();
    console.log('majorTomToGroundControl: Retrieved push token:', !!pushToken);
    if (!pushToken || !pushToken.token || !pushToken.os) {
      return;
    }

    const requestBody = JSON.stringify({
      addresses,
      hashes,
      txids,
      token: pushToken.token,
      os: pushToken.os,
    });

    let response;
    try {
      console.log('majorTomToGroundControl: Sending request to:', `${baseURI}/majorTomToGroundControl`);
      response = await fetch(`${baseURI}/majorTomToGroundControl`, {
        method: 'POST',
        headers: _getHeaders(),
        body: requestBody,
      });
    } catch (networkError) {
      console.error('Network request failed:', networkError);
      throw networkError;
    }

    if (!response.ok) {
      throw new Error(`Ground Control request failed with status ${response.status}: ${response.statusText}`);
    }

    const responseText = await response.text();
    if (responseText) {
      try {
        return JSON.parse(responseText);
      } catch (jsonError) {
        console.error('Error parsing response JSON:', jsonError);
        throw jsonError;
      }
    } else {
      return {}; // Return an empty object if there is no response body
    }
  } catch (error) {
    console.error('Error in majorTomToGroundControl:', error);
    throw error;
  }
};

/**
 * Registers an Ark swap with the bitcoin-payment-push-service so the device is
 * pushed when the invoice gets paid. Fire-and-forget: never throws, gated by
 * the same opt-out/token rules as majorTomToGroundControl(). The swap's
 * preimage is always stripped before leaving the device.
 */
export const registerArkPaymentPush = async (paymentHash: string, label: string, pendingSwap: BoltzReverseSwap): Promise<void> => {
  if (!arkadePaymentPushUri) return;
  try {
    const noAndDontAskFlag = await AsyncStorage.getItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG);
    if (noAndDontAskFlag === 'true') {
      console.warn('User has opted out of notifications.');
      return;
    }

    const pushToken = await getPushToken();
    if (!pushToken || !pushToken.token || !pushToken.os) {
      return;
    }

    const response = await fetch(`${arkadePaymentPushUri}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: paymentHash,
        label,
        swap: { ...pendingSwap, preimage: '' },
      }),
    });
    if (!response.ok) {
      throw new Error(`status ${response.status}`);
    }
    console.log('[ARK] payment push registration ok');
  } catch (e) {
    console.log('[ARK] payment push registration failed:', errorMessage(e));
  }
};

/**
 * Returns a permissions object:
 * alert: boolean
 * badge: boolean
 * sound: boolean
 *
 * @returns {Promise<Object>}
 */
export const checkPermissions = async () => {
  try {
    if (Platform.OS === 'ios') {
      return Notifications.ios.checkPermissions();
    }

    const { status } = await checkNotifications();
    const granted = status === RESULTS.GRANTED;
    return {
      alert: granted,
      badge: granted,
      sound: granted,
      status,
    };
  } catch (error) {
    console.error('Error checking permissions:', error);
    throw error;
  }
};

/**
 * Posts to groundcontrol info whether we want to opt in or out of specific notifications level
 *
 * @param levelAll {Boolean}
 * @returns {Promise<*>}
 */
export const setLevels = async (levelAll: boolean) => {
  const pushToken = await getPushToken();
  if (!pushToken || !pushToken.token || !pushToken.os) return;

  try {
    const response = await fetch(`${baseURI}/setTokenConfiguration`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        level_all: !!levelAll,
        token: pushToken.token,
        os: pushToken.os,
      }),
    });

    if (!response.ok) {
      throw new Error('Failed to set token configuration: ' + response.statusText);
    }

    if (!levelAll) {
      console.log('Disabling notifications as user opted out...');
      Notifications.removeAllDeliveredNotifications();
      if (Platform.OS === 'ios') {
        Notifications.ios.setBadgeCount(0);
        Notifications.ios.cancelAllLocalNotifications();
      }
      await AsyncStorage.setItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG, 'true');
      console.log('Notifications disabled successfully');
    } else {
      await AsyncStorage.removeItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG); // Clear flag when enabling
    }
  } catch (error) {
    console.error('Error setting notification levels:', error);
  }
};

/**
 * Posts to groundcontrol whether push notification text/data
 *  for this device should be redacted
 *
 * @param redacted {Boolean}
 * @returns {Promise<void>}
 */
export const setRedactNotifications = async (redacted: boolean) => {
  // pushes are encrypted and this device builds their text, so the choice stays on the device
  if (await isPushEncrypted()) return setLocalRedacted(redacted);

  const pushToken = await getPushToken();
  if (!pushToken?.token || !pushToken?.os) {
    throw new Error('No push token available');
  }

  const response = await fetch(`${baseURI}/setTokenConfiguration`, {
    method: 'POST',
    headers: _getHeaders(),
    body: JSON.stringify({ redacted, token: pushToken.token, os: pushToken.os }),
  });

  if (!response.ok) {
    throw new Error('Failed to set redact configuration: ' + response.statusText);
  }
  // kept for the day pushes get encrypted, and only what the server agreed to
  await setLocalRedacted(redacted);
};

export const isNotificationsRedacted = async (): Promise<boolean> => {
  if (await isPushEncrypted()) return isLocalRedacted();

  const levels = await getLevels();
  return !!levels?.redacted;
};

export const addNotification = async (notification: TPayload) => {
  let notifications = [];
  try {
    const stringified = await AsyncStorage.getItem(NOTIFICATIONS_STORAGE);
    notifications = JSON.parse(String(stringified));
    if (!Array.isArray(notifications)) notifications = [];
  } catch (e) {
    console.error(e);
    // Start fresh with just the new notification
    notifications = [];
  }

  notifications.push(notification);
  await AsyncStorage.setItem(NOTIFICATIONS_STORAGE, JSON.stringify(notifications));
};

const postTokenConfig = async () => {
  console.log('postTokenConfig: Starting token configuration');
  const pushToken = await getPushToken();
  console.log('postTokenConfig: Retrieved push token:', !!pushToken);

  if (!pushToken || !pushToken.token || !pushToken.os) {
    console.log('postTokenConfig: Invalid token or missing OS info');
    return;
  }

  try {
    const lang = (await AsyncStorage.getItem('lang')) || 'en';
    const appVersion = getSystemName() + ' ' + getSystemVersion() + ';' + getApplicationName() + ' ' + getVersion();
    console.log('postTokenConfig: Posting configuration', { lang, appVersion });

    // `redacted: false` goes together with the key: only the key holder can turn the content back on,
    // so this also undoes a `redacted` that somebody else set for our token. not before the server is known
    // to encrypt, though: one that does not would start showing what the user asked to hide
    const key = await getEncryptionKey();
    const encrypted = await isPushEncrypted();
    const enc = key ? { enc: { v: 1, ...key }, ...(encrypted ? { redacted: false } : {}) } : {};
    // the token in use may have been told to keep quiet when delivery moved away from it
    const optedOut = (await AsyncStorage.getItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG)) === 'true';

    const response = await fetch(`${baseURI}/setTokenConfiguration`, {
      method: 'POST',
      headers: _getHeaders(),
      body: JSON.stringify({
        token: pushToken.token,
        os: pushToken.os,
        lang,
        app_version: appVersion,
        ...(optedOut ? {} : { level_all: true }),
        ...enc,
        ...(pushToken.endpoint ? { endpoint: pushToken.endpoint } : {}),
      }),
    });

    if (response.status === 409) {
      // the server has another key for this token: ours was lost. it cannot be replaced, so until the system
      // issues a new token we ask for pushes without content rather than get ones we cannot read
      console.warn('postTokenConfig: encryption key conflict, switching to contentless pushes');
      await fetch(`${baseURI}/setTokenConfiguration`, {
        method: 'POST',
        headers: _getHeaders(),
        body: JSON.stringify({ token: pushToken.token, os: pushToken.os, redacted: true }),
      });
    } else if (!response.ok) {
      // nothing was stored: the server does not know the token, its key or its endpoint
      throw new Error('Failed to set token configuration: ' + response.statusText);
    } else if (key) {
      // a server that knows nothing about encryption takes the same request and says nothing
      const confirmed = (await response.json().catch(() => null))?.encrypted === true;
      if (confirmed && !encrypted) {
        await moveRedactedToDevice(pushToken, key);
      } else if (!confirmed) {
        await AsyncStorage.removeItem(PUSH_ENCRYPTED);
        // pushes come in the clear, so it is the server that has to hide their content
        if (await isLocalRedacted()) await postTokenSetting(pushToken, { redacted: true });
      }
    }
  } catch (e) {
    console.error(e);
    throw e;
  }
};

/** True once the server took our key: pushes come encrypted, and hiding their content is the job of this device. */
const isPushEncrypted = async () => !!(await AsyncStorage.getItem(PUSH_ENCRYPTED));

const postTokenSetting = async (pushToken: TPushToken, body: object) => {
  const response = await fetch(`${baseURI}/setTokenConfiguration`, {
    method: 'POST',
    headers: _getHeaders(),
    body: JSON.stringify({ token: pushToken.token, os: pushToken.os, ...body }),
  });
  if (!response.ok) throw new Error('Failed to set token configuration: ' + response.statusText);
};

const getEncryptionKey = async (): Promise<PushEncryptionKey | null> => {
  try {
    return (await PushEncryption?.getKey()) ?? null;
  } catch (error) {
    console.error('Failed to get push encryption key:', error);
    return null;
  }
};

const isLocalRedacted = async () => {
  await DefaultPreference.setName(PUSH_STORAGE_GROUP);
  return (await DefaultPreference.get(PUSH_REDACTED_KEY)) === '1';
};

const setLocalRedacted = async (redacted: boolean) => {
  await DefaultPreference.setName(PUSH_STORAGE_GROUP);
  if (redacted) {
    await DefaultPreference.set(PUSH_REDACTED_KEY, '1');
  } else {
    await DefaultPreference.clear(PUSH_REDACTED_KEY);
  }
};

/**
 * "Hide payment details" used to live on the server. Once the server encrypts for us, we copy its flag into the
 * local setting and turn it off there. If any step fails, nothing is remembered and the next launch starts over;
 * until then the server keeps hiding what it was hiding.
 */
const moveRedactedToDevice = async (pushToken: TPushToken, key: PushEncryptionKey) => {
  try {
    const response = await fetch(`${baseURI}/getTokenConfiguration`, {
      method: 'POST',
      headers: _getHeaders(),
      body: JSON.stringify({ token: pushToken.token, os: pushToken.os }),
    });
    if (!response.ok) throw new Error(response.statusText);
    const { redacted } = await response.json();
    if (redacted) {
      await setLocalRedacted(true);
      await postTokenSetting(pushToken, { enc: { v: 1, ...key }, redacted: false });
    }
    await AsyncStorage.setItem(PUSH_ENCRYPTED, '1');
  } catch (error) {
    console.error('Failed to move the redacted flag to the device:', error);
  }
};

/**
 * Addresses are submitted when a wallet is imported and are tied to the push token.
 * When the token changes, the new one knows nothing and notifications silently stop, unless we submit them again.
 */
export const resubscribeAllWallets = async (): Promise<void> => {
  const addresses = walletAddressesProvider?.() ?? [];
  for (let i = 0; i < addresses.length; i += RESUBSCRIBE_CHUNK_SIZE) {
    await majorTomToGroundControl(addresses.slice(i, i + RESUBSCRIBE_CHUNK_SIZE), [], []);
  }
};

/**
 * The token the system, or a UnifiedPush distributor, says is ours. One the server has not heard of from us gets the
 * configuration and the addresses of all wallets. If the server does not take them, the stored token goes back to
 * what it was and the next launch tries again.
 */
const applyPushToken = async (token: TPushToken): Promise<void> => {
  const previous = await getPushToken().catch(() => null);
  if (previous?.token === token.token) {
    // Only post token configuration once per launch (fixes issue #2255)
    // This prevents excessive calls to GroundControl's setTokenConfiguration endpoint
    if (lastPostedToken?.token !== token.token) {
      lastPostedToken = token;
      await postTokenConfig();
    }
    return;
  }
  await _setPushToken(token);
  try {
    await postTokenConfig();
    await resubscribeAllWallets();
    lastPostedToken = token;
  } catch (error) {
    await (previous ? _setPushToken(previous) : AsyncStorage.removeItem(PUSH_TOKEN));
    throw error;
  }
  // Google keeps delivering to the token it gave after a distributor took over
  if (previous?.token && token.os === 'unifiedpush') await silencePushToken(previous);
};

/** UnifiedPush distributor apps installed on the device: package (`id`) and the name the user knows it by. */
export const getUnifiedPushDistributors = async () => (await UnifiedPush?.getDistributors()) ?? [];

/** Package of the UnifiedPush distributor app that delivers pushes, or null when Google or Apple does. */
export const getPushDelivery = (): Promise<string | null> => AsyncStorage.getItem(PUSH_DELIVERY);

/** GroundControl knows a UnifiedPush device by the hash of its endpoint. */
const applyUnifiedPushEndpoint = (endpoint: string): Promise<void> => {
  // one at a time: the same endpoint may come both as an event and as the answer to our question
  endpointApplied = endpointApplied
    .catch(() => {})
    .then(() => applyPushToken({ token: uint8ArrayToHex(sha256(endpoint)), os: 'unifiedpush', endpoint }));
  return endpointApplied;
};

/**
 * Chooses who delivers pushes on Android: a UnifiedPush distributor app (its package name) or, with null, Google.
 */
export const setPushDelivery = async (distributor: string | null): Promise<void> => {
  if (!UnifiedPush) return;

  if (distributor) {
    const ping = await (await fetch(`${baseURI}/ping`, { headers: _getHeaders() })).json();
    // the server has to speak Web Push, and there is no UnifiedPush without encryption
    if (!ping.vapid_public_key || !(await getEncryptionKey())) throw new Error(loc.notifications.unifiedpush_not_supported);

    await UnifiedPush.register(distributor, ping.vapid_public_key);
    // the distributor answers with a broadcast, and the native side keeps what it said
    let endpoint: string | null = null;
    try {
      for (let i = 0; i < 30 && !endpoint; i++) {
        await new Promise(resolve => setTimeout(resolve, 500));
        endpoint = await UnifiedPush.getEndpoint();
      }
    } catch (error) {
      console.warn('UnifiedPush registration refused:', error);
    }
    if (!endpoint) {
      await UnifiedPush.unregister();
      throw new Error(loc.notifications.unifiedpush_failed);
    }
    await AsyncStorage.setItem(PUSH_DELIVERY, distributor);
    // choosing who delivers notifications means wanting them, and addresses are not submitted for one who opted out
    await cleanUserOptOutFlag();
    // if the server does not take the endpoint the choice stays, and every launch tries again
    await applyUnifiedPushEndpoint(endpoint);
  } else {
    const previous = await getPushToken();
    if (previous?.token) await silencePushToken(previous);
    await UnifiedPush.unregister();
    await AsyncStorage.multiRemove([PUSH_DELIVERY, PUSH_TOKEN]);
    await cleanUserOptOutFlag();
    lastPostedToken = null;
    // the token Google hands out, now or at a later launch, is told to speak and gets the addresses
    await configureNotifications();
  }
};

/**
 * The distributor is asked again at every launch: it may have changed the endpoint, or lost the registration (reinstalled,
 * its data cleared), while the app was not running, and the endpoint the native side remembers says nothing about that.
 * With a registration that is alive it answers with the endpoint we already have.
 */
const syncUnifiedPush = async (distributor: string): Promise<boolean> => {
  try {
    // an uninstalled distributor has nobody to answer: it is asked again when it is back
    if (!(await getUnifiedPushDistributors()).some(({ id }) => id === distributor)) return false;
    await setPushDelivery(distributor);
    return true;
  } catch (error) {
    console.error('Failed to set up UnifiedPush:', error);
    return false;
  }
};

const _setPushToken = async (token: TPushToken) => {
  try {
    return await AsyncStorage.setItem(PUSH_TOKEN, JSON.stringify(token));
  } catch (error) {
    console.error('Error setting push token:', error);
    throw error;
  }
};

/**
 * Configures notifications. For Android, it will show a native rationale prompt if necessary.
 *
 * @returns {Promise<boolean>} whether successfully registered for remote push notifications
 */
const configureNotifications = async (onProcessNotifications?: () => Promise<boolean>): Promise<boolean> => {
  console.log('configureNotifications()');
  if (onProcessNotifications) {
    onProcessNotificationsHandler = onProcessNotifications;
  }

  try {
    const { status } = await checkNotifications();
    if (status !== RESULTS.GRANTED) {
      console.log('configureNotifications: Permissions not granted');
      return false;
    }

    ensureAndroidNotificationChannel();

    if (notificationSubscriptions.length === 0) {
      notificationSubscriptions = [
        Notifications.events().registerRemoteNotificationsRegistered(async event => {
          console.log('processing event', event);
          if (await getPushDelivery()) return; // Google still hands out a token, but pushes come through UnifiedPush
          const token = createPushToken(event.deviceToken);
          if (__DEV__) {
            console.log('configureNotifications: Token received:', token);
          }
          await applyPushToken(token).catch(error => console.error('Failed to post token configuration:', error));
          settlePendingRegistration(true);
        }),
        Notifications.events().registerRemoteNotificationsRegistrationFailed(error => {
          console.error('Registration error:', error);
          settlePendingRegistration(false);
        }),
        Notifications.events().registerRemoteNotificationsRegistrationDenied(() => {
          console.log('Remote notification registration denied');
          settlePendingRegistration(false);
        }),
        Notifications.events().registerNotificationReceivedForeground(async (notification, completion) => {
          await storeIncomingNotification(notification, { foreground: true, userInteraction: false }, completion);
        }),
        Notifications.events().registerNotificationReceivedBackground(async (notification, completion) => {
          await storeIncomingNotification(notification, { foreground: false, userInteraction: false }, completion);
        }),
        Notifications.events().registerNotificationOpened(async (notification, completion) => {
          try {
            await storeIncomingNotification(notification, { foreground: false, userInteraction: true });
          } finally {
            completion();
          }
        }),
        DeviceEventEmitter.addListener(UNIFIEDPUSH_ENDPOINT_EVENT, async (endpoint: string) => {
          if (await getPushDelivery())
            await applyUnifiedPushEndpoint(endpoint).catch(error => console.error('Failed to use new endpoint:', error));
        }),
      ];
    }

    // the library gives it out once, so it waits for the handler that will process it
    if (onProcessNotificationsHandler) {
      Notifications.getInitialNotification()
        .then(async initialNotification => {
          if (initialNotification) {
            console.log('App was launched by a push notification:', initialNotification);
            await storeIncomingNotification(initialNotification, { foreground: false, userInteraction: true });
          }
        })
        .catch(error => console.error('Failed to retrieve initial notification:', error));
    }

    const distributor = await getPushDelivery();
    if (distributor) return await syncUnifiedPush(distributor);

    // waiting and returning actual result of remote pushes registration: success or failure
    return await waitForRemoteRegistration();
  } catch (error) {
    console.error('Error in configureNotifications:', error);
    return false;
  }
};

export const isNotificationsCapable = hasGmsSync() || hasHmsSync() || Platform.OS !== 'android';

export const getPushToken = async (): Promise<TPushToken | null> => {
  try {
    const token = await AsyncStorage.getItem(PUSH_TOKEN);
    return JSON.parse(String(token)) as TPushToken | null;
  } catch (e) {
    console.error(e);
    AsyncStorage.removeItem(PUSH_TOKEN);
    throw e;
  }
};

/**
 * Queries groundcontrol for token configuration, which contains subscriptions to notification levels
 *
 * @returns {Promise<{}|*>}
 */
const getLevels = async () => {
  const pushToken = await getPushToken();
  if (!pushToken || !pushToken.token || !pushToken.os) return;

  try {
    const response = await fetch(`${baseURI}/getTokenConfiguration`, {
      method: 'POST',
      headers: _getHeaders(),
      body: JSON.stringify({
        token: pushToken.token,
        os: pushToken.os,
      }),
    });

    if (!response) return {};
    return await response.json();
  } catch (_) {
    return {};
  }
};

/**
 * The opposite of `majorTomToGroundControl` call.
 *
 * @param addresses {string[]}
 * @param hashes {string[]}
 * @param txids {string[]}
 * @returns {Promise<object>} Response object from API rest call
 */
export const unsubscribe = async (addresses: string[], hashes: string[], txids: string[]) => {
  if (!Array.isArray(addresses) || !Array.isArray(hashes) || !Array.isArray(txids)) {
    throw new Error('No addresses, hashes, or txids provided');
  }

  const token = await getPushToken();
  if (!token?.token || !token?.os) {
    console.error('No push token or OS found');
    return;
  }

  const body = JSON.stringify({
    addresses,
    hashes,
    txids,
    token: token.token,
    os: token.os,
  });

  try {
    const response = await fetch(`${baseURI}/unsubscribe`, {
      method: 'POST',
      headers: _getHeaders(),
      body,
    });

    if (!response.ok) {
      throw new Error(`Unsubscribe request failed with status ${response.status}: ${response.statusText}`);
    }

    return response;
  } catch (error) {
    console.error('Error during unsubscribe:', error);
    throw error;
  }
};

const _getHeaders = () => {
  return {
    'Access-Control-Allow-Origin': '*',
    'Content-Type': 'application/json',
  };
};

export const clearStoredNotifications = async () => {
  try {
    await AsyncStorage.setItem(NOTIFICATIONS_STORAGE, JSON.stringify([]));
  } catch (_) {}
};

export const getDeliveredNotifications: () => Promise<TPayload[]> = () => {
  try {
    if (Platform.OS !== 'ios') {
      return Promise.resolve([]);
    }

    return Notifications.ios
      .getDeliveredNotifications()
      .then(notifications =>
        notifications.map(notification => normalizeNotificationPayload(notification, { foreground: true, userInteraction: false })),
      );
  } catch (error) {
    console.error('Error getting delivered notifications:', error);
    throw error;
  }
};

export const removeDeliveredNotifications = (identifiers = []) => {
  if (Platform.OS === 'ios') {
    Notifications.ios.removeDeliveredNotifications(identifiers);
  }
};

export const setApplicationIconBadgeNumber = (badges: number) => {
  if (Platform.OS === 'ios') {
    Notifications.ios.setBadgeCount(badges);
  }
};

export const removeAllDeliveredNotifications = () => {
  Notifications.removeAllDeliveredNotifications();
};

export const isNotificationsEnabled = async () => {
  try {
    const levels = await getLevels();
    const token = await getPushToken();
    const isDisabledByUser = (await AsyncStorage.getItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG)) === 'true';

    // Return true only if we have all requirements and user hasn't opted out
    return !isDisabledByUser && !!token && !!levels.level_all;
  } catch (error) {
    console.log('Error checking notification levels:', error);
    if (error instanceof SyntaxError) {
      throw error;
    }
    return false;
  }
};

export const getStoredNotifications = async (): Promise<TPayload[]> => {
  let notifications = [];
  try {
    notifications = JSON.parse(String(await AsyncStorage.getItem(NOTIFICATIONS_STORAGE)));
    if (!Array.isArray(notifications)) notifications = [];
  } catch (e) {
    if (e instanceof SyntaxError) {
      console.error('Invalid notifications format:', e);
      notifications = [];
      await AsyncStorage.setItem(NOTIFICATIONS_STORAGE, '[]');
    } else {
      console.error('Error accessing notifications:', e);
      throw e;
    }
  }

  return notifications;
};

// on app launch (load module):
export const initializeNotifications = async (onProcessNotifications?: () => Promise<boolean>, getWalletAddresses?: () => string[]) => {
  console.log('initializeNotifications: Starting initialization');
  if (getWalletAddresses) {
    walletAddressesProvider = getWalletAddresses;
  }

  try {
    await getGroundControlURI();
    const noAndDontAskFlag = await AsyncStorage.getItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG);
    console.log('initializeNotifications: No ask flag status:', noAndDontAskFlag);

    if (noAndDontAskFlag === 'true') {
      console.warn('User has opted out of notifications.');
      return;
    }

    setApplicationIconBadgeNumber(0);

    // Only check permissions, never request
    currentPermissionStatus = await checkNotificationPermissionStatus();
    console.log('initializeNotifications: Permission status:', currentPermissionStatus);

    // Handle Android 13+ permissions differently
    const canProceed =
      Platform.OS === 'android'
        ? (isNotificationsCapable || !!(await getPushDelivery())) && (await checkAndroidNotificationPermission())
        : currentPermissionStatus === 'granted';

    if (canProceed) {
      console.log('initializeNotifications: Can proceed with notification setup');
      await configureNotifications(onProcessNotifications);
    } else {
      console.log('Notifications require user action to enable');
    }
  } catch (error) {
    console.error('Failed to initialize notifications:', error);
  }
};
