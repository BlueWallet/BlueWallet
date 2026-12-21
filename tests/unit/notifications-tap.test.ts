import { AppState } from 'react-native';
import { clearStoredNotifications, getStoredNotifications, initializeNotifications } from '../../blue_modules/notifications';

const mockListeners: Record<string, (...args: unknown[]) => unknown> = {};
let mockInitialNotification: unknown;

jest.mock('react-native-notifications', () => {
  const on = (name: string) => (listener: (...args: unknown[]) => unknown) => {
    mockListeners[name] = listener;
  };
  return {
    NotificationBackgroundFetchResult: { NO_DATA: 'noData' },
    Notifications: {
      ios: { setBadgeCount: jest.fn() },
      registerRemoteNotifications: () => mockListeners.denied(), // settles the wait for a push token
      getInitialNotification: async () => mockInitialNotification,
      events: () => ({
        registerRemoteNotificationsRegistered: on('registered'),
        registerRemoteNotificationsRegistrationFailed: on('failed'),
        registerRemoteNotificationsRegistrationDenied: on('denied'),
        registerNotificationReceivedForeground: on('foreground'),
        registerNotificationReceivedBackground: on('background'),
        registerNotificationOpened: on('opened'),
      }),
    },
  };
});

const push = (identifier: string) => ({ identifier, title: 'title', body: 'body', payload: { data: { type: 2, address: identifier } } });
const stored = async () => (await getStoredNotifications()).map(n => [n.address, n.userInteraction]);
const processed: unknown[] = [];
const process = jest.fn(async () => {
  processed.push(...(await stored()));
  await clearStoredNotifications();
  return true;
});
let callsAtLaunch: number;

beforeAll(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  mockInitialNotification = push('launched');
  AppState.currentState = 'active';
  await initializeNotifications(); // the app getting active initializes before the handler is there
  await initializeNotifications(process);
  await new Promise(resolve => setImmediate(resolve));
  callsAtLaunch = process.mock.calls.length;
});

beforeEach(() => {
  process.mockClear();
  AppState.currentState = 'active';
});

it('processes right away the tap that launched the app', async () => {
  expect(callsAtLaunch).toBe(1);
  expect(processed).toContainEqual(['launched', true]);
});

it('processes a tap on a notification it already got with the app open', async () => {
  await mockListeners.foreground(push('open'), jest.fn());
  expect(process).toHaveBeenCalledTimes(1);

  await mockListeners.opened(push('open'), jest.fn());
  expect(process).toHaveBeenCalledTimes(2);
  expect(processed).toContainEqual(['open', true]);
});

it('drops the same tap coming again', async () => {
  await mockListeners.opened(push('twice'), jest.fn());
  await mockListeners.opened(push('twice'), jest.fn());
  expect(process).toHaveBeenCalledTimes(1);
});

it('waits with a notification that came in background without a tap', async () => {
  await mockListeners.background(push('background'), jest.fn());
  expect(process).not.toHaveBeenCalled();
  expect(await stored()).toContainEqual(['background', false]);
});

it('does not process at a plain start what came without a tap', async () => {
  await mockListeners.background(push('received'), jest.fn());
  mockInitialNotification = undefined;

  await initializeNotifications(process);
  await new Promise(resolve => setImmediate(resolve));

  expect(process).not.toHaveBeenCalled();
  expect(await stored()).toContainEqual(['received', false]);
});

it('leaves a tap with the app in background to the return to foreground', async () => {
  AppState.currentState = 'background';
  await mockListeners.opened(push('warm'), jest.fn());
  expect(process).not.toHaveBeenCalled();
  expect(await stored()).toContainEqual(['warm', true]);
});

it('keeps a tap on an Android tray notification, which comes without its text', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const android = { identifier: 'android', payload: { type: '2', address: 'android' } };

  await mockListeners.foreground(android, jest.fn());
  expect(warn).toHaveBeenCalledTimes(1);
  expect(process).not.toHaveBeenCalled();

  await mockListeners.opened(android, jest.fn());
  expect(process).toHaveBeenCalledTimes(1);
  expect(processed).toContainEqual(['android', true]);
  expect(processed).not.toContainEqual(['android', false]);
});

it('processes at the next start of the activity a tap that nothing could process', async () => {
  AppState.currentState = 'background';
  await mockListeners.opened(push('restarted'), jest.fn());
  mockInitialNotification = push('restarted'); // Android hands the same tap out as the launching one too

  await initializeNotifications(process);
  await new Promise(resolve => setImmediate(resolve));
  expect(process).not.toHaveBeenCalled(); // not behind the user's back

  AppState.currentState = 'active';
  await initializeNotifications(process);
  await new Promise(resolve => setImmediate(resolve));

  expect(process).toHaveBeenCalledTimes(1);
  expect(processed).toContainEqual(['restarted', true]);
});
