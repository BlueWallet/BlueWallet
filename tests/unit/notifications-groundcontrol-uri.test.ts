import assert from 'assert';
import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  getDefaultUri,
  getGroundControlURI,
  initializeNotifications,
  isGroundControlUriValid,
  NOTIFICATIONS_NO_AND_DONT_ASK_FLAG,
  setGroundControlURI,
} from '../../blue_modules/notifications';
import { fetch } from '../../util/fetch';

jest.mock('../../util/fetch', () => ({ fetch: jest.fn() }));
jest.mock('../../codegen/NativePushEncryption', () => ({
  __esModule: true,
  default: { getKey: jest.fn().mockResolvedValue({ p256dh: 'P256DH', auth: 'AUTH' }) },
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

const OWN = 'https://gc.example.org';
const mockFetch = fetch as jest.Mock;
const walletAddresses = jest.fn((): string[] => ['bc1qfirst', 'bc1qsecond']);

let calls: { url: string; body: any }[];
let pingResponse: (url: string) => unknown;
/** What the user's own server answers with 400. */
let refuses: undefined | ((body: any) => boolean);
let ownEncrypts: boolean;

/** Bodies of the requests one server got on one path, in order. */
const posted = (server: string, path: string) => calls.filter(call => call.url === server + path).map(call => call.body);

/** The app starts and the system hands it a push token. */
const startWithToken = async (deviceToken: string) => {
  const { Notifications, __handlers } = require('react-native-notifications');
  Notifications.registerRemoteNotifications.mockClear();
  const initialized = initializeNotifications(undefined, walletAddresses);
  while (Notifications.registerRemoteNotifications.mock.calls.length === 0) await new Promise(resolve => setImmediate(resolve));
  await __handlers.registered({ deviceToken });
  await initialized;
};

describe('custom GroundControl server', () => {
  beforeEach(async () => {
    await setGroundControlURI('').catch(() => {});
    await AsyncStorage.clear();
    calls = [];
    pingResponse = () => ({ description: 'GroundControl push server API' });
    refuses = undefined;
    ownEncrypts = false;
    mockFetch.mockImplementation(async (url: string, init: { body?: string } = {}) => {
      if (url.endsWith('/ping')) {
        const json = pingResponse(url);
        if (json instanceof Error) throw json;
        return { ok: true, status: 200, json: async () => json };
      }
      const body = init.body ? JSON.parse(init.body) : undefined;
      calls.push({ url, body });
      const refused = url.startsWith(OWN) && !!refuses?.(body);
      return {
        ok: !refused,
        status: refused ? 400 : 200,
        statusText: '',
        text: async () => '',
        json: async () => (ownEncrypts && url.startsWith(OWN) ? { encrypted: true } : {}),
      };
    });
  });

  it('uses the default server until another one is saved', async () => {
    assert.strictEqual(await getGroundControlURI(), getDefaultUri());
    await startWithToken('token-a');
    assert.strictEqual(posted(getDefaultUri(), '/setTokenConfiguration').length, 1);
  });

  it('talks to the saved server from the very start of the app', async () => {
    // what a restart looks like: the address is on disk, and nothing has read it yet
    await AsyncStorage.setItem('GROUNDCONTROL_BASE_URI', OWN);

    await startWithToken('token-z');

    assert.strictEqual(posted(OWN, '/setTokenConfiguration').length, 1);
    assert.deepStrictEqual(
      calls.filter(call => call.url.startsWith(getDefaultUri())),
      [],
    );
  });

  it('accepts only what answers like GroundControl', async () => {
    assert.strictEqual(await isGroundControlUriValid(OWN), true);
    pingResponse = () => ({ status: 'ok' });
    assert.strictEqual(await isGroundControlUriValid(OWN), false);
    pingResponse = () => new Error('Network request failed');
    assert.strictEqual(await isGroundControlUriValid(OWN), false);
  });

  it('moves the token, the key and all addresses to the new server and silences the old one', async () => {
    await startWithToken('token-b');
    calls = [];

    await setGroundControlURI(OWN + '/ ');

    assert.deepStrictEqual(posted(getDefaultUri(), '/setTokenConfiguration'), [{ level_all: false, token: 'token-b', os: 'ios' }]);
    const [config] = posted(OWN, '/setTokenConfiguration');
    assert.strictEqual(config.token, 'token-b');
    assert.deepStrictEqual(config.enc, { v: 1, p256dh: 'P256DH', auth: 'AUTH' });
    assert.deepStrictEqual(
      posted(OWN, '/majorTomToGroundControl').map(body => body.addresses),
      [['bc1qfirst', 'bc1qsecond']],
    );
    // the old server hears nothing after it was told to stop
    assert.strictEqual(calls.filter(call => call.url.startsWith(getDefaultUri())).length, 1);

    // and the choice survives a restart
    assert.strictEqual(await AsyncStorage.getItem('GROUNDCONTROL_BASE_URI'), OWN);
    assert.strictEqual(await getGroundControlURI(), OWN);
  });

  it('goes back to the default server when the field is emptied', async () => {
    await startWithToken('token-c');
    await setGroundControlURI(OWN);
    calls = [];

    await setGroundControlURI('');

    assert.strictEqual(await getGroundControlURI(), getDefaultUri());
    assert.deepStrictEqual(posted(OWN, '/setTokenConfiguration'), [{ level_all: false, token: 'token-c', os: 'ios' }]);
    // the default server was told to stop when we left it, so coming back has to say otherwise
    const [back] = posted(getDefaultUri(), '/setTokenConfiguration');
    assert.strictEqual(back.lang, 'en');
    assert.strictEqual(back.level_all, true);
  });

  it.each([
    ['token', (body: any) => 'lang' in body],
    ['addresses', (body: any) => 'addresses' in body],
  ])('keeps the chosen server when it does not take the %s, and tries again at the next launch', async (_, refusal) => {
    await startWithToken('token-f');
    calls = [];
    refuses = refusal;

    await assert.rejects(setGroundControlURI(OWN));

    assert.strictEqual(await getGroundControlURI(), OWN);
    // the server we left was told to stop, so two servers never announce the same payment
    assert.deepStrictEqual(posted(getDefaultUri(), '/setTokenConfiguration'), [{ level_all: false, token: 'token-f', os: 'ios' }]);

    refuses = undefined;
    calls = [];
    await startWithToken('token-f');

    assert.deepStrictEqual(posted(OWN, '/setTokenConfiguration')[0].enc, { v: 1, p256dh: 'P256DH', auth: 'AUTH' });
    assert.deepStrictEqual(
      posted(OWN, '/majorTomToGroundControl').map(body => body.addresses),
      [['bc1qfirst', 'bc1qsecond']],
    );
    assert.deepStrictEqual(posted(getDefaultUri(), '/setTokenConfiguration'), []);
  });

  it('does not count on the encryption of the server it left', async () => {
    await startWithToken('token-h');
    ownEncrypts = true;
    await setGroundControlURI(OWN);
    calls = [];

    await setGroundControlURI('');

    // the default server does not encrypt: told to show the details, it would send them in the clear
    assert.ok(!('redacted' in posted(getDefaultUri(), '/setTokenConfiguration')[0]));
  });

  it('does nothing when the server stays the same', async () => {
    await startWithToken('token-d');
    calls = [];
    await setGroundControlURI(getDefaultUri() + '/');
    assert.deepStrictEqual(calls, []);
  });

  it('does not sign up on the new server a user who turned notifications off', async () => {
    await startWithToken('token-e');
    await AsyncStorage.setItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG, 'true');
    calls = [];

    await setGroundControlURI(OWN);

    assert.strictEqual(await getGroundControlURI(), OWN);
    assert.deepStrictEqual(
      calls.filter(call => call.url.startsWith(OWN)),
      [],
    );
  });
});
