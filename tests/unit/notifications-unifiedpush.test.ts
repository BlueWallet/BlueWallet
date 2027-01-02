import assert from 'assert';
import { createHash } from 'crypto';
import { DeviceEventEmitter, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import UnifiedPush from '../../codegen/NativeUnifiedPush';
import {
  getDefaultUri,
  getPushDelivery,
  getPushToken,
  initializeNotifications,
  NOTIFICATIONS_NO_AND_DONT_ASK_FLAG,
  setGroundControlURI,
  setPushDelivery,
} from '../../blue_modules/notifications';
import loc from '../../loc';
import { fetch } from '../../util/fetch';

jest.mock('../../util/fetch', () => ({ fetch: jest.fn() }));
jest.mock('../../codegen/NativePushEncryption', () => ({
  __esModule: true,
  default: { getKey: jest.fn().mockResolvedValue({ p256dh: 'P256DH', auth: 'AUTH' }) },
}));
jest.mock('../../codegen/NativeUnifiedPush', () => ({
  __esModule: true,
  default: { getDistributors: jest.fn(), register: jest.fn(), unregister: jest.fn(), getEndpoint: jest.fn() },
}));
jest.mock('react-native-device-info', () => ({
  getApplicationName: () => 'BlueWallet',
  getSystemName: () => 'Android',
  getSystemVersion: () => '14',
  getVersion: () => '8.0.0',
  hasGmsSync: () => true,
  hasHmsSync: () => false,
}));
jest.mock('react-native-notifications', () => {
  const handlers: Record<string, (...args: any[]) => unknown> = {};
  const register = (name: string) => (handler: (...args: any[]) => unknown) => {
    handlers[name] = handler;
    return { remove: jest.fn() };
  };
  return {
    __handlers: handlers,
    NotificationBackgroundFetchResult: { NO_DATA: 'noData' },
    Notifications: {
      registerRemoteNotifications: jest.fn(),
      setNotificationChannel: jest.fn(),
      getInitialNotification: jest.fn().mockResolvedValue(undefined),
      removeAllDeliveredNotifications: jest.fn(),
      ios: { setBadgeCount: jest.fn() },
      events: () => ({
        registerRemoteNotificationsRegistered: register('registered'),
        registerRemoteNotificationsRegistrationFailed: register('failed'),
        registerRemoteNotificationsRegistrationDenied: register('denied'),
        registerNotificationReceivedForeground: register('foreground'),
        registerNotificationReceivedBackground: register('background'),
        registerNotificationOpened: register('opened'),
      }),
    },
  };
});

const NTFY = 'io.heckel.ntfy';
const ENDPOINT = 'https://ntfy.sh/upAbCdEf123456?up=1';
const hashOf = (endpoint: string) => createHash('sha256').update(endpoint).digest('hex');
const mockFetch = fetch as jest.Mock;
const native = UnifiedPush as unknown as Record<'getDistributors' | 'register' | 'unregister' | 'getEndpoint', jest.Mock>;
const walletAddresses = jest.fn((): string[] => ['bc1qfirst', 'bc1qsecond']);

const MY_SERVER = 'https://my.server';
let calls: { url: string; path: string; body: any }[];
let serverVapidKey: string | undefined;
/** What GroundControl answers with 400. */
let refuses: undefined | ((url: string, body: any) => boolean);

/** Bodies GroundControl got on one path, in order. */
const posted = (path: string) => calls.filter(call => call.path === path).map(call => call.body);

/** The app starts; with Google delivery the system hands it this token. */
const start = async (fcmToken?: string) => {
  const { Notifications, __handlers } = require('react-native-notifications');
  Notifications.registerRemoteNotifications.mockClear();
  const initialized = initializeNotifications(undefined, walletAddresses);
  if (fcmToken) {
    while (Notifications.registerRemoteNotifications.mock.calls.length === 0) await new Promise(resolve => setImmediate(resolve));
    await __handlers.registered({ deviceToken: fcmToken });
  }
  await initialized;
};

describe('UnifiedPush delivery', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    calls = [];
    serverVapidKey = 'VAPID_PUBLIC_KEY';
    refuses = undefined;
    Object.values(native).forEach(mock => mock.mockReset());
    native.getEndpoint.mockResolvedValue(ENDPOINT);
    native.getDistributors.mockResolvedValue([{ id: NTFY, name: 'ntfy' }]);
    mockFetch.mockImplementation(async (url: string, init: { body?: string } = {}) => {
      const path = url.substring(url.lastIndexOf('/'));
      if (path === '/ping') return { ok: true, json: async () => ({ description: 'GroundControl', vapid_public_key: serverVapidKey }) };
      const body = JSON.parse(init.body!);
      calls.push({ url, path, body });
      const refused = !!refuses?.(url, body);
      return { ok: !refused, status: refused ? 400 : 200, statusText: '', text: async () => '', json: async () => ({ level_all: true }) };
    });
  });

  it('moves notifications from Google to the distributor', async () => {
    await start('fcm-token-1');
    calls = [];

    await setPushDelivery(NTFY);

    expect(native.register.mock.calls).toEqual([[NTFY, 'VAPID_PUBLIC_KEY']]);
    assert.strictEqual(await getPushDelivery(), NTFY);
    assert.deepStrictEqual(await getPushToken(), { token: hashOf(ENDPOINT), os: 'unifiedpush', endpoint: ENDPOINT });

    const [registered, silenced, ...rest] = posted('/setTokenConfiguration');
    assert.strictEqual(registered.token, hashOf(ENDPOINT));
    assert.strictEqual(registered.os, 'unifiedpush');
    assert.strictEqual(registered.endpoint, ENDPOINT);
    assert.deepStrictEqual(registered.enc, { v: 1, p256dh: 'P256DH', auth: 'AUTH' });
    assert.strictEqual(registered.level_all, true);
    // the Google token still works, so without this every payment would be announced twice
    assert.deepStrictEqual(silenced, { level_all: false, token: 'fcm-token-1', os: Platform.OS });
    assert.deepStrictEqual(rest, []);

    const [subscription] = posted('/majorTomToGroundControl');
    assert.deepStrictEqual(subscription.addresses, ['bc1qfirst', 'bc1qsecond']);
    assert.strictEqual(subscription.token, hashOf(ENDPOINT));
    assert.strictEqual(subscription.os, 'unifiedpush');
  });

  it('refuses a server that cannot deliver to UnifiedPush', async () => {
    serverVapidKey = undefined;
    await assert.rejects(setPushDelivery(NTFY), { message: loc.notifications.unifiedpush_not_supported });
    assert.strictEqual(native.register.mock.calls.length, 0);
    assert.strictEqual(await getPushDelivery(), null);
  });

  it('gives up when the distributor refuses the registration', async () => {
    native.getEndpoint.mockRejectedValue(new Error('ACTION_REQUIRED'));
    await assert.rejects(setPushDelivery(NTFY), { message: loc.notifications.unifiedpush_failed });
    assert.strictEqual(native.unregister.mock.calls.length, 1);
    assert.strictEqual(await getPushDelivery(), null);
    assert.deepStrictEqual(posted('/setTokenConfiguration'), []);
  });

  it('submits the addresses for a user who had notifications turned off', async () => {
    await AsyncStorage.setItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG, 'true');

    await setPushDelivery(NTFY);

    assert.deepStrictEqual(posted('/majorTomToGroundControl')[0].addresses, ['bc1qfirst', 'bc1qsecond']);
  });

  it('tells the server again at the next launch about an endpoint it could not tell it about', async () => {
    await setPushDelivery(NTFY);
    const second = 'https://ntfy.sh/upSECOND?up=1';
    native.getEndpoint.mockResolvedValue(second);
    const online = mockFetch.getMockImplementation()!;
    mockFetch.mockRejectedValue(new Error('Network request failed'));
    await start();

    mockFetch.mockImplementation(online);
    calls = [];
    await start();

    assert.strictEqual(posted('/setTokenConfiguration').find(body => body.endpoint)?.endpoint, second);
    assert.strictEqual(posted('/majorTomToGroundControl')[0].token, hashOf(second));
  });

  it('keeps the chosen distributor when the server refuses the endpoint, and Google delivers until it takes it', async () => {
    await start('fcm-token-4');
    calls = [];
    refuses = (_, body) => !!body.endpoint;

    await assert.rejects(setPushDelivery(NTFY));

    assert.strictEqual(await getPushDelivery(), NTFY);
    assert.deepStrictEqual(await getPushToken(), { token: 'fcm-token-4', os: Platform.OS });
    // the Google token was not told to stop, and nothing was submitted for the endpoint
    assert.ok(!posted('/setTokenConfiguration').some(body => body.level_all === false));
    assert.deepStrictEqual(posted('/majorTomToGroundControl'), []);

    refuses = undefined;
    await start();

    assert.strictEqual(posted('/majorTomToGroundControl')[0].token, hashOf(ENDPOINT));
    assert.deepStrictEqual(posted('/setTokenConfiguration').pop(), { level_all: false, token: 'fcm-token-4', os: Platform.OS });
  });

  it('stays with the current server when the new one cannot deliver to UnifiedPush', async () => {
    await setPushDelivery(NTFY);
    native.unregister.mockClear();
    serverVapidKey = undefined;
    calls = [];

    await assert.rejects(setGroundControlURI(MY_SERVER), { message: loc.notifications.unifiedpush_not_supported });

    assert.strictEqual(native.unregister.mock.calls.length, 0);
    assert.deepStrictEqual(calls, []);
    assert.strictEqual((await getPushToken())?.endpoint, ENDPOINT);
  });

  it('ignores the token Google keeps handing out', async () => {
    await setPushDelivery(NTFY);
    calls = [];

    await start();
    const { __handlers } = require('react-native-notifications');
    await __handlers.registered({ deviceToken: 'fcm-token-2' });

    assert.strictEqual((await getPushToken())?.os, 'unifiedpush');
    assert.deepStrictEqual(calls, []);
  });

  it('follows the endpoint when the distributor changes it', async () => {
    await setPushDelivery(NTFY);
    await start();
    calls = [];

    // while the app is running
    const second = 'https://ntfy.sh/upSECOND?up=1';
    DeviceEventEmitter.emit('UnifiedPushEndpoint', second);
    while (posted('/setTokenConfiguration').length < 2) await new Promise(resolve => setImmediate(resolve));
    assert.strictEqual(posted('/setTokenConfiguration')[0].endpoint, second);
    assert.strictEqual(posted('/majorTomToGroundControl')[0].token, hashOf(second));
    // the old endpoint is told to stop only when the new one is in
    assert.deepStrictEqual(posted('/setTokenConfiguration')[1], { level_all: false, token: hashOf(ENDPOINT), os: 'unifiedpush' });

    // and while it was not
    const third = 'https://ntfy.sh/upTHIRD?up=1';
    native.getEndpoint.mockResolvedValue(third);
    calls = [];
    await start();
    assert.strictEqual((await getPushToken())?.endpoint, third);
    assert.strictEqual(posted('/majorTomToGroundControl')[0].token, hashOf(third));
  });

  it('does not turn notifications on for a user who turned them off, when the endpoint changes', async () => {
    await setPushDelivery(NTFY);
    await start();
    await AsyncStorage.setItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG, 'true');
    calls = [];

    DeviceEventEmitter.emit('UnifiedPushEndpoint', 'https://ntfy.sh/upSECOND?up=1');
    while (posted('/setTokenConfiguration').length < 2) await new Promise(resolve => setImmediate(resolve));

    assert.ok(!('level_all' in posted('/setTokenConfiguration')[0]));
  });

  it('asks the distributor again at every launch: it may have lost the registration while the app was not running', async () => {
    await setPushDelivery(NTFY);
    native.register.mockClear();

    // the native side still remembers an endpoint
    await start();

    expect(native.register.mock.calls).toEqual([[NTFY, 'VAPID_PUBLIC_KEY']]);
    assert.strictEqual(await getPushDelivery(), NTFY);
  });

  it('does not wait for an answer from a distributor that was uninstalled, and keeps the choice', async () => {
    await setPushDelivery(NTFY);
    native.register.mockClear();
    native.getDistributors.mockResolvedValue([]);
    native.getEndpoint.mockResolvedValue(null);

    await start();

    assert.strictEqual(native.register.mock.calls.length, 0);
    assert.strictEqual(await getPushDelivery(), NTFY);
  });

  it('asks for a new endpoint when the server changes, because the old one trusts the old server only', async () => {
    await setPushDelivery(NTFY);
    native.register.mockClear();
    native.unregister.mockClear();
    const second = 'https://ntfy.sh/upSECOND?up=1';
    native.getEndpoint.mockResolvedValue(second);
    serverVapidKey = 'VAPID_KEY_OF_MY_SERVER';
    calls = [];

    await setGroundControlURI(MY_SERVER);

    assert.strictEqual(native.unregister.mock.calls.length, 1);
    expect(native.register.mock.calls).toEqual([[NTFY, 'VAPID_KEY_OF_MY_SERVER']]);
    assert.deepStrictEqual(await getPushToken(), { token: hashOf(second), os: 'unifiedpush', endpoint: second });
    assert.strictEqual(posted('/majorTomToGroundControl')[0].token, hashOf(second));
    // the old server is told to stop sending
    assert.strictEqual(calls[0].url, getDefaultUri() + '/setTokenConfiguration');
    assert.deepStrictEqual(calls[0].body, { level_all: false, token: hashOf(ENDPOINT), os: 'unifiedpush' });
    assert.strictEqual(calls.filter(call => call.url.startsWith(getDefaultUri())).length, 1);
    await setGroundControlURI('');
  });

  it('moves notifications back to Google', async () => {
    await setPushDelivery(NTFY);
    calls = [];

    const { Notifications, __handlers } = require('react-native-notifications');
    Notifications.registerRemoteNotifications.mockClear();
    const moved = setPushDelivery(null);
    while (Notifications.registerRemoteNotifications.mock.calls.length === 0) await new Promise(resolve => setImmediate(resolve));
    await __handlers.registered({ deviceToken: 'fcm-token-3' });
    await moved;

    assert.strictEqual(native.unregister.mock.calls.length, 1);
    assert.strictEqual(await getPushDelivery(), null);
    assert.deepStrictEqual(await getPushToken(), { token: 'fcm-token-3', os: Platform.OS });

    const configs = posted('/setTokenConfiguration');
    assert.deepStrictEqual(configs[0], { level_all: false, token: hashOf(ENDPOINT), os: 'unifiedpush' });
    assert.strictEqual(configs[1].token, 'fcm-token-3');
    assert.strictEqual(configs[1].endpoint, undefined);
    // this token was told to stop when UnifiedPush took over
    assert.strictEqual(configs[1].level_all, true);
    assert.deepStrictEqual(
      posted('/majorTomToGroundControl').map(body => [body.token, body.addresses]),
      [['fcm-token-3', ['bc1qfirst', 'bc1qsecond']]],
    );
  });

  it('finishes the return to Google when the system hands the token over later', async () => {
    await setPushDelivery(NTFY);

    const { Notifications, __handlers } = require('react-native-notifications');
    Notifications.registerRemoteNotifications.mockClear();
    const moved = setPushDelivery(null);
    while (Notifications.registerRemoteNotifications.mock.calls.length === 0) await new Promise(resolve => setImmediate(resolve));
    await __handlers.failed(new Error('SERVICE_NOT_AVAILABLE'));
    await moved;
    calls = [];

    await start('fcm-token-5');

    assert.strictEqual(posted('/setTokenConfiguration')[0].level_all, true);
    assert.deepStrictEqual(
      posted('/majorTomToGroundControl').map(body => [body.token, body.addresses]),
      [['fcm-token-5', ['bc1qfirst', 'bc1qsecond']]],
    );
  });
});
