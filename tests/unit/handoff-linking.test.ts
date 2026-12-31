import { handoffActivityToURL, subscribeToHandoff } from '../../navigation/handoffLinking.ios';
import { HandOffActivityType } from '../../components/types';
import { navigationRef } from '../../NavigationService';

jest.mock('../../blue_modules/NativeEventEmitter', () => ({
  __esModule: true,
  default: { getMostRecentUserActivity: jest.fn().mockResolvedValue(null), addListener: jest.fn(), removeListeners: jest.fn() },
}));
jest.mock('../../components/HandOffComponent', () => ({ getIsHandOffUseEnabled: jest.fn() }));
jest.mock('../../navigation/continuityPreference', () => ({ canOpenContinuityURL: jest.fn() }));

beforeEach(() => jest.spyOn(navigationRef, 'isReady').mockReturnValue(true));
afterEach(() => jest.restoreAllMocks());

describe('handoff navigation', () => {
  it('rejects invalid addresses for address history', () => {
    expect(
      handoffActivityToURL({ activityType: HandOffActivityType.ReceiveOnchain, userInfo: { address: 'invalid', view: 'addressHistory' } }),
    ).toBeNull();
  });
  it('rejects payloads that cannot fit in Android handoff extras', () => {
    expect(
      handoffActivityToURL({
        activityType: HandOffActivityType.ReceiveOnchain,
        userInfo: { address: 'bc1qtest', customLabel: 'a'.repeat(50_000) },
      }),
    ).toBeNull();
  });

  it('preserves receive request details in a navigation URL', () => {
    const url = handoffActivityToURL({
      activityType: HandOffActivityType.ReceiveOnchain,
      userInfo: {
        address: 'bc1qtest',
        customAmount: '1.5',
        customLabel: 'Lunch & coffee',
        customUnit: 'BTC',
        bip21encoded: 'bitcoin:bc1qtest?amount=1.5',
      },
    });
    expect(url).toContain('customLabel=Lunch%20%26%20coffee');
    expect(url).toContain('customAmount=1.5');
    expect(url).toContain('isCustom=true');
  });

  it('accepts only valid transaction identifiers with a wallet', () => {
    const hash = 'a'.repeat(64);
    expect(handoffActivityToURL({ activityType: HandOffActivityType.Transaction, userInfo: { hash, walletID: 'wallet' } })).toContain(
      `hash=${hash}`,
    );
    expect(
      handoffActivityToURL({ activityType: HandOffActivityType.Transaction, userInfo: { hash: 'bad', walletID: 'wallet' } }),
    ).toBeNull();
    expect(handoffActivityToURL({ activityType: HandOffActivityType.Transaction, userInfo: { hash } })).toBeNull();
  });
});

it('drains an iOS activity that arrived before the Handoff listener was registered', async () => {
  const { NativeEventEmitter } = require('react-native');
  const EventEmitterModule = require('../../blue_modules/NativeEventEmitter').default;
  const { canOpenContinuityURL } = require('../../navigation/continuityPreference');
  const remove = jest.fn();
  const addListener = jest.spyOn(NativeEventEmitter.prototype, 'addListener').mockReturnValue({ remove });
  EventEmitterModule.getMostRecentUserActivity.mockResolvedValueOnce({
    activityType: HandOffActivityType.ReceiveOnchain,
    userInfo: { address: 'bc1qtest' },
  });
  canOpenContinuityURL.mockResolvedValueOnce(true);
  const listener = jest.fn();
  const unsubscribe = subscribeToHandoff(listener);
  await new Promise(resolve => setImmediate(resolve));
  expect(listener).toHaveBeenCalledWith('bluewallet-handoff://handoff/receive?fromContinuity=true&address=bc1qtest');
  unsubscribe();
  expect(remove).toHaveBeenCalled();
  addListener.mockRestore();
});

it('resolves a receive activity through the navigation linking configuration', () => {
  const { getStateFromPath } = require('@react-navigation/native');
  const { linking } = require('../../navigation/linking');
  const state = getStateFromPath('handoff/receive?address=bc1qtest&customAmount=2&customLabel=Lunch&isCustom=true', linking.config);
  const drawer = state.routes.find((route: { name: string }) => route.name === 'DrawerRoot');
  const detail = drawer.state.routes.find((route: { name: string }) => route.name === 'DetailViewStackScreensStack');
  const receive = detail.state.routes.find((route: { name: string }) => route.name === 'ReceiveDetails');
  expect(receive.params).toMatchObject({ address: 'bc1qtest', customAmount: '2', customLabel: 'Lunch', isCustom: true });
});

it.each([
  {
    activity: {
      activityType: HandOffActivityType.ReceiveOnchain,
      userInfo: {
        address: 'bc1qtest',
        walletID: 'wallet/one',
        customAmount: '0.001',
        customLabel: 'Lunch & coffee + cake',
        customUnit: 'BTC',
        bip21encoded: 'bitcoin:bc1qtest?amount=0.001&label=Lunch%20%26%20coffee',
      },
    },
    routeName: 'ReceiveDetails',
    expected: {
      address: 'bc1qtest',
      walletID: 'wallet/one',
      customAmount: '0.001',
      customLabel: 'Lunch & coffee + cake',
      customUnit: 'BTC',
      bip21encoded: 'bitcoin:bc1qtest?amount=0.001&label=Lunch%20%26%20coffee',
      isCustom: true,
      fromContinuity: true,
    },
  },
  {
    activity: {
      activityType: HandOffActivityType.ReceiveOnchain,
      userInfo: { address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', view: 'addressHistory' },
    },
    routeName: 'AddressHistory',
    expected: { address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4' },
  },
  {
    activity: { activityType: HandOffActivityType.Transaction, userInfo: { hash: 'a'.repeat(64), walletID: 'wallet/one' } },
    routeName: 'TransactionStatus',
    expected: { hash: 'a'.repeat(64), walletID: 'wallet/one', fromContinuity: true },
  },
  {
    activity: { activityType: HandOffActivityType.ViewInBlockExplorer, userInfo: { hash: 'a'.repeat(64), walletID: 'wallet/one' } },
    routeName: 'TransactionStatus',
    expected: { hash: 'a'.repeat(64), walletID: 'wallet/one', openExplorer: true },
  },
  {
    activity: {
      activityType: HandOffActivityType.Xpub,
      userInfo: {
        xpub: 'xpub6CDgeTHt97zmW24XoYdjH9PVFMUj6qcYAe9SZXMKRKJbvTNeZhutNkQqajLyZrQ9DCqdnGenKhBD6UTrT1nHnoLCfFHkdeX8hDsZx1je6b2',
        masterFingerprint: 'deadbeef',
        derivationPath: "m/84'/0'/0'",
        scriptType: 'p2wpkh',
      },
    },
    routeName: 'WalletXpub',
    expected: {
      xpub: 'xpub6CDgeTHt97zmW24XoYdjH9PVFMUj6qcYAe9SZXMKRKJbvTNeZhutNkQqajLyZrQ9DCqdnGenKhBD6UTrT1nHnoLCfFHkdeX8hDsZx1je6b2',
      masterFingerprint: 'deadbeef',
      derivationPath: "m/84'/0'/0'",
      scriptType: 'p2wpkh',
    },
  },
])('parses the $routeName activity using the linking configuration', ({ activity, routeName, expected }) => {
  const { getStateFromPath } = require('@react-navigation/native');
  const { linking } = require('../../navigation/linking');
  const url = handoffActivityToURL(activity);
  expect(url).not.toBeNull();
  const state = getStateFromPath(url!.replace('bluewallet-handoff://', ''), linking.config);
  const findRoute = (node: any): any => {
    for (const route of node?.routes ?? []) {
      if (route.name === routeName) return route;
      const found = findRoute(route.state);
      if (found) return found;
    }
    return undefined;
  };
  expect(findRoute(state)?.params).toMatchObject(expected);
});

describe('incoming Continuity preference', () => {
  const { filterContinuityURL } = require('../../navigation/linking');
  const { canOpenContinuityURL } = require('../../navigation/continuityPreference');
  const url = 'bluewallet-handoff://handoff/receive?address=bc1qtest';

  it('accepts an internal activity only when Continuity is enabled', async () => {
    canOpenContinuityURL.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await expect(filterContinuityURL(url)).resolves.toBeNull();
    await expect(filterContinuityURL(url)).resolves.toBe(url);
  });

  it('does not gate normal links and fails closed when the preference fails', async () => {
    canOpenContinuityURL.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(filterContinuityURL('bluewallet://receive')).resolves.toBe('bluewallet://receive');
    await expect(filterContinuityURL(url)).resolves.toBeNull();
  });
});

describe('Android Continuity links', () => {
  const { Linking } = require('react-native');
  const { linking } = require('../../navigation/linking');
  const { canOpenContinuityURL } = require('../../navigation/continuityPreference');
  const url = 'bluewallet-handoff://handoff/receive?address=bc1qtest';

  afterEach(() => jest.restoreAllMocks());

  it('gates an activity that launches the app', async () => {
    jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(url);
    canOpenContinuityURL.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await expect(linking.getInitialURL()).resolves.toBeNull();
    await expect(linking.getInitialURL()).resolves.toBeNull();
    const listener = jest.fn();
    const unsubscribe = linking.subscribe(listener);
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(listener).toHaveBeenCalledWith(url);
    unsubscribe();
  });

  it('gates a running app activity and stops delivery after unsubscribe', async () => {
    let onURL: ((event: { url: string }) => void) | undefined;
    const remove = jest.fn();
    jest.spyOn(Linking, 'addEventListener').mockImplementation((...args: unknown[]) => {
      onURL = args[1] as (event: { url: string }) => void;
      return { remove };
    });
    const listener = jest.fn();
    const unsubscribe = linking.subscribe(listener);
    canOpenContinuityURL.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    onURL?.({ url });
    await new Promise(resolve => setImmediate(resolve));
    expect(listener).not.toHaveBeenCalled();
    onURL?.({ url });
    await new Promise(resolve => setImmediate(resolve));
    expect(listener).toHaveBeenCalledWith(url);
    unsubscribe();
    expect(remove).toHaveBeenCalled();
  });

  it('delivers a cold-start activity when the preference lookup finishes after the startup timeout', async () => {
    jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(url);
    let completePreference: (enabled: boolean) => void = () => {};
    canOpenContinuityURL.mockReturnValueOnce(
      new Promise(resolve => {
        completePreference = resolve;
      }),
    );
    await expect(linking.getInitialURL()).resolves.toBeNull();
    const listener = jest.fn();
    const unsubscribe = linking.subscribe(listener);
    completePreference(true);
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(listener).toHaveBeenCalledWith(url);
    unsubscribe();
  });

  it('delivers a native initial URL that resolves after the startup timeout', async () => {
    let resolveURL: (value: string) => void = () => {};
    jest.spyOn(Linking, 'getInitialURL').mockReturnValue(
      new Promise(resolve => {
        resolveURL = resolve;
      }),
    );
    canOpenContinuityURL.mockResolvedValueOnce(true);
    await expect(linking.getInitialURL()).resolves.toBeNull();
    const listener = jest.fn();
    const unsubscribe = linking.subscribe(listener);
    resolveURL(url);
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(listener).toHaveBeenCalledWith(url);
    unsubscribe();
  });

  it('holds the initial activity until navigation is ready', async () => {
    const isReady = jest.spyOn(navigationRef, 'isReady').mockReturnValue(false);
    jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(url);
    canOpenContinuityURL.mockResolvedValueOnce(true);
    await expect(linking.getInitialURL()).resolves.toBeNull();
    const listener = jest.fn();
    const unsubscribe = linking.subscribe(listener);
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(listener).not.toHaveBeenCalled();
    isReady.mockReturnValue(true);
    require('../../navigation/linking').flushPendingInitialActivity();
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(listener).toHaveBeenCalledWith(url);
    unsubscribe();
  });
});

describe('reserved Continuity routes', () => {
  const { filterContinuityURL } = require('../../navigation/linking');
  it.each([
    'bluewallet://handoff/receive?address=attacker',
    'bluewallet:handoff/receive?address=attacker',
    'bluewallet:%68andoff%2Freceive?address=attacker',
    'bluewallet:///handoff/xpub?xpub=attacker',
    'https://bluewallet.io/handoff/transaction?hash=attacker',
    'bluewallet://%68andoff%2Freceive?address=attacker',
    'https://bluewallet.io/HANDOFF%2Freceive?address=attacker',
  ])('rejects external link %s', async url => {
    await expect(filterContinuityURL(url)).resolves.toBeNull();
  });
});

it('times out a stalled native initial URL lookup', async () => {
  const { Linking } = require('react-native');
  const { linking } = require('../../navigation/linking');
  const spy = jest.spyOn(Linking, 'getInitialURL').mockReturnValue(new Promise(() => {}));
  await expect(linking.getInitialURL()).resolves.toBeNull();
  spy.mockRestore();
});

it('maps xpub handoff to the root modal', () => {
  const { getStateFromPath } = require('@react-navigation/native');
  const { linking } = require('../../navigation/linking');
  const state = getStateFromPath('handoff/xpub?xpub=test', linking.config);
  expect(state.routes.some((route: { name: string }) => route.name === 'WalletXpub')).toBe(true);
});

it('delivers a newer saved iOS activity when acknowledging an earlier event', async () => {
  const { NativeEventEmitter } = require('react-native');
  const EventEmitterModule = require('../../blue_modules/NativeEventEmitter').default;
  const { canOpenContinuityURL } = require('../../navigation/continuityPreference');
  let onActivity: ((activity: unknown) => void) | undefined;
  jest.spyOn(NativeEventEmitter.prototype, 'addListener').mockImplementation((...args: unknown[]) => {
    onActivity = args[1] as (activity: unknown) => void;
    return { remove: jest.fn() };
  });
  EventEmitterModule.getMostRecentUserActivity.mockResolvedValueOnce(null).mockResolvedValueOnce({
    activityType: HandOffActivityType.ReceiveOnchain,
    userInfo: { address: 'second' },
  });
  canOpenContinuityURL.mockResolvedValue(true);
  const listener = jest.fn();
  const unsubscribe = subscribeToHandoff(listener);
  await new Promise(resolve => setImmediate(resolve));
  onActivity?.({ activityType: HandOffActivityType.ReceiveOnchain, userInfo: { address: 'first' } });
  await new Promise(resolve => setImmediate(resolve));
  expect(listener).toHaveBeenCalledWith(expect.stringContaining('address=first'));
  expect(listener).toHaveBeenCalledWith(expect.stringContaining('address=second'));
  unsubscribe();
});
