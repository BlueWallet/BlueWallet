import assert from 'assert';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import DefaultPreference from 'react-native-default-preference';

import PushEncryption from '../../codegen/NativePushEncryption';
import { initializeNotifications, isNotificationsRedacted, setRedactNotifications } from '../../blue_modules/notifications';
import { PUSH_REDACTED_KEY, PUSH_STORAGE_GROUP } from '../../blue_modules/push-templates';
import { fetch } from '../../util/fetch';

jest.mock('../../util/fetch', () => ({ fetch: jest.fn() }));
jest.mock('../../codegen/NativePushEncryption', () => ({
  __esModule: true,
  default: { getKey: jest.fn() },
}));
jest.mock('react-native-device-info', () => ({
  getApplicationName: () => 'BlueWallet',
  getSystemName: () => 'iOS',
  getSystemVersion: () => '18.0',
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

const KEY = {
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
};
const mockFetch = fetch as jest.Mock;
const mockGetKey = (PushEncryption as any).getKey as jest.Mock;
const walletAddresses = jest.fn((): string[] => []);
let tokenCounter = 0;

type Call = { path: string; body: any };
let calls: Call[];
let serverConfig: { redacted?: boolean } | Error;
let setConfigStatus: number;
/** A server from before encryption takes a key in silence and keeps sending in the clear. */
let serverEncrypts: boolean;

/** What GroundControl got, in order. */
const posted = (path: string) => calls.filter(call => call.path === path).map(call => call.body);

/** The system hands the app a push token: that is when the app talks to GroundControl. */
const registerToken = async (deviceToken = `token-${++tokenCounter}`) => {
  const { Notifications, __handlers } = require('react-native-notifications');
  Notifications.registerRemoteNotifications.mockClear();
  const initialized = initializeNotifications(undefined, walletAddresses);
  // the app asks the system for a token after a few awaits; only then the system answers
  while (Notifications.registerRemoteNotifications.mock.calls.length === 0) await new Promise(resolve => setImmediate(resolve));
  await __handlers.registered({ deviceToken });
  await initialized;
  return deviceToken;
};

describe('push encryption key registration', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    await DefaultPreference.setName(PUSH_STORAGE_GROUP);
    await DefaultPreference.clear(PUSH_REDACTED_KEY);
    calls = [];
    serverConfig = { redacted: false };
    setConfigStatus = 200;
    serverEncrypts = true;
    walletAddresses.mockReturnValue([]);
    mockGetKey.mockResolvedValue(KEY);
    mockFetch.mockImplementation(async (url: string, init: { body: string }) => {
      const path = url.substring(url.lastIndexOf('/'));
      const body = JSON.parse(init.body);
      calls.push({ path, body });
      if (path === '/getTokenConfiguration') {
        if (serverConfig instanceof Error) throw serverConfig;
        return { ok: true, status: 200, json: async () => serverConfig };
      }
      // only a request that carries a key can conflict with the stored one
      const status = path === '/setTokenConfiguration' && body.enc ? setConfigStatus : 200;
      return {
        ok: status === 200,
        status,
        statusText: '',
        text: async () => '',
        json: async () => (path === '/setTokenConfiguration' && body.enc && serverEncrypts ? { encrypted: true } : {}),
      };
    });
  });

  // has to stay first: only until the first test hands over the addresses is the module as the app start leaves it
  it('does not ask for a token on return to the app before the wallets are loaded', async () => {
    const listen = jest.spyOn(AppState, 'addEventListener');
    const { Notifications } = require('react-native-notifications');
    require('../../blue_modules/notifications');
    const onAppState = listen.mock.calls[0][1] as unknown as (state: string) => Promise<void>;

    // the unlock prompt goes away
    await onAppState('active');

    // a new token would be stored without a single address, and the same token later is not news
    assert.strictEqual(Notifications.registerRemoteNotifications.mock.calls.length, 0);
  });

  it('registers the key, and asks for content only from a server that confirmed it', async () => {
    const token = await registerToken();

    const [config] = posted('/setTokenConfiguration');
    assert.deepStrictEqual(config.enc, { v: 1, ...KEY });
    assert.strictEqual(config.token, token);
    assert.strictEqual(config.lang, 'en');
    assert.ok(!('redacted' in config));

    // the next token meets a server known to encrypt: the key holder says the content may come
    await registerToken();
    assert.strictEqual(posted('/setTokenConfiguration')[1].redacted, false);
  });

  it('copies the server-side "hide details" flag into the local setting before turning it off on the server', async () => {
    serverConfig = { redacted: true };

    const token = await registerToken();

    assert.deepStrictEqual(
      calls.map(call => call.path),
      ['/setTokenConfiguration', '/getTokenConfiguration', '/setTokenConfiguration'],
    );
    assert.deepStrictEqual(calls[2].body, { token, os: 'ios', enc: { v: 1, ...KEY }, redacted: false });
    assert.strictEqual(await isNotificationsRedacted(), true);
  });

  it('reads the server flag only once', async () => {
    await registerToken();
    serverConfig = { redacted: true };
    await registerToken();

    assert.strictEqual(posted('/getTokenConfiguration').length, 1);
    assert.strictEqual(posted('/setTokenConfiguration').length, 2);
    assert.strictEqual(await isNotificationsRedacted(), false);
  });

  it('leaves the server flag alone while it cannot be read, and tries again later', async () => {
    serverConfig = new Error('network down');
    await registerToken();
    assert.ok(posted('/setTokenConfiguration').every(body => !('redacted' in body)));

    serverConfig = { redacted: true };
    await registerToken();

    assert.strictEqual(posted('/setTokenConfiguration').pop().redacted, false);
    assert.strictEqual(await isNotificationsRedacted(), true);
  });

  it('never turns hiding off on a server that does not encrypt', async () => {
    serverEncrypts = false;
    serverConfig = { redacted: true };

    await registerToken();

    assert.ok(posted('/setTokenConfiguration').every(body => !('redacted' in body)));
    // and the setting is still the one on the server
    assert.strictEqual(await isNotificationsRedacted(), true);
  });

  it('asks a server that stopped encrypting to hide what the device was hiding', async () => {
    await registerToken();
    await setRedactNotifications(true);
    serverEncrypts = false;
    calls = [];

    const token = await registerToken();

    assert.deepStrictEqual(posted('/setTokenConfiguration').pop(), { token, os: 'ios', redacted: true });
  });

  it('asks for contentless pushes when the server already has another key for the token', async () => {
    setConfigStatus = 409;

    const token = await registerToken();

    const [withKey, fallback] = posted('/setTokenConfiguration');
    assert.ok(withKey.enc);
    assert.deepStrictEqual(fallback, { token, os: 'ios', redacted: true });
  });

  it('works as before when the device has no key storage', async () => {
    mockGetKey.mockResolvedValue(null);

    await registerToken();

    assert.strictEqual(posted('/getTokenConfiguration').length, 0);
    assert.deepStrictEqual(Object.keys(posted('/setTokenConfiguration')[0]).sort(), ['app_version', 'lang', 'level_all', 'os', 'token']);
  });

  it('keeps "hide details" on the device when pushes are encrypted, and on the server when they are not', async () => {
    await registerToken();
    calls = [];

    await setRedactNotifications(true);
    assert.strictEqual(await isNotificationsRedacted(), true);
    await setRedactNotifications(false);
    assert.strictEqual(await isNotificationsRedacted(), false);
    assert.deepStrictEqual(calls, []);

    serverEncrypts = false;
    await registerToken();
    calls = [];
    await setRedactNotifications(true);
    assert.strictEqual(posted('/setTokenConfiguration')[0].redacted, true);
  });

  it('does not hide details on its own once the server encrypts, after a failed attempt to hide them', async () => {
    serverEncrypts = false;
    await registerToken();
    mockFetch.mockRejectedValueOnce(new Error('Network request failed'));
    await assert.rejects(setRedactNotifications(true));

    serverEncrypts = true;
    await registerToken();

    assert.strictEqual(await isNotificationsRedacted(), false);
  });

  it('opens the wallet on a tap, though the same push was already seen when it arrived', async () => {
    await registerToken();
    const { __handlers } = require('react-native-notifications');
    const push = { identifier: 'm1', title: '+5 sats', body: 'Paid: your invoice', payload: { type: '1', hash: 'aa' } };

    await __handlers.background(push, jest.fn());
    await __handlers.opened(push, jest.fn());
    await __handlers.opened(push, jest.fn());

    const stored = JSON.parse((await AsyncStorage.getItem('NOTIFICATIONS_STORAGE'))!);
    assert.deepStrictEqual(
      stored.map((notification: { userInteraction: boolean }) => notification.userInteraction),
      [false, true],
    );
  });

  it('submits all wallet addresses again when the token changes, in chunks', async () => {
    walletAddresses.mockReturnValue(Array.from({ length: 1200 }, (_, i) => `bc1q${i}`));

    await registerToken();
    assert.strictEqual(posted('/majorTomToGroundControl').length, 3, 'a token the server has not seen gets everything');
    calls = [];

    const token = await registerToken();
    const subscriptions = posted('/majorTomToGroundControl');
    assert.deepStrictEqual(
      subscriptions.map(body => body.addresses.length),
      [500, 500, 200],
    );
    assert.ok(subscriptions.every(body => body.token === token));
    assert.strictEqual(subscriptions[2].addresses[199], 'bc1q1199');

    await registerToken(token);
    assert.strictEqual(posted('/majorTomToGroundControl').length, 3, 'the same token again changes nothing');
  });
});
