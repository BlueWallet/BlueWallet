import { handoffActivityToURL } from '../../navigation/handoffLinking.ios';
import { HandOffActivityType } from '../../components/types';

jest.mock('../../blue_modules/NativeEventEmitter', () => ({
  __esModule: true,
  default: { getMostRecentUserActivity: jest.fn().mockResolvedValue(null), addListener: jest.fn(), removeListeners: jest.fn() },
}));
jest.mock('../../components/HandOffComponent', () => ({ getIsHandOffUseEnabled: jest.fn() }));
jest.mock('../../navigation/continuityPreference', () => ({ canOpenContinuityURL: jest.fn() }));

describe('handoff navigation', () => {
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

it('resolves a receive activity through the navigation linking configuration', () => {
  const { getStateFromPath } = require('@react-navigation/native');
  const { linking } = require('../../navigation/linking');
  const state = getStateFromPath('handoff/receive?address=bc1qtest&customAmount=2&customLabel=Lunch&isCustom=true', linking.config);
  const drawer = state.routes.find((route: { name: string }) => route.name === 'DrawerRoot');
  const detail = drawer.state.routes.find((route: { name: string }) => route.name === 'DetailViewStackScreensStack');
  const receive = detail.state.routes.find((route: { name: string }) => route.name === 'ReceiveDetails');
  expect(receive.params).toMatchObject({ address: 'bc1qtest', customAmount: '2', customLabel: 'Lunch', isCustom: true });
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
