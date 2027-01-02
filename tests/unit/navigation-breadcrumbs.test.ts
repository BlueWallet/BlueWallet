const leaveBreadcrumb = jest.fn();
const setContext = jest.fn();
let resolvePreference: (value: boolean) => void;

jest.mock('@bugsnag/react-native', () => ({
  __esModule: true,
  default: {
    leaveBreadcrumb: (...args: unknown[]) => leaveBreadcrumb(...args),
    setContext: (...args: unknown[]) => setContext(...args),
    setUser: jest.fn(),
    addOnError: jest.fn(),
  },
}));
jest.mock('react-native-device-info', () => ({ getUniqueId: jest.fn().mockResolvedValue('id') }));
jest.unmock('../../blue_modules/analytics');

const flushPromises = () => new Promise(resolve => setImmediate(resolve));

describe('navigation breadcrumbs', () => {
  beforeEach(() => {
    jest.resetModules();
    leaveBreadcrumb.mockClear();
    setContext.mockClear();
    jest.doMock('../../bugsnag', () => ({
      __esModule: true,
      default: new Promise<boolean>(resolve => (resolvePreference = resolve)),
    }));
  });

  it('waits for the tracking preference and records only the screen name', async () => {
    const analytics = require('../../blue_modules/analytics').default;
    analytics.leaveNavigationBreadcrumb('WalletsList', ['DrawerRoot', 'WalletsList']);
    expect(leaveBreadcrumb).not.toHaveBeenCalled();
    resolvePreference(true);
    await flushPromises();
    expect(leaveBreadcrumb).toHaveBeenCalledWith('WalletsList', { routePath: ['DrawerRoot', 'WalletsList'] }, 'navigation');
    expect(setContext).toHaveBeenCalledWith('WalletsList');
  });

  it('does not record breadcrumbs when tracking is disabled', async () => {
    const analytics = require('../../blue_modules/analytics').default;
    analytics.leaveNavigationBreadcrumb('WalletsList', ['DrawerRoot', 'WalletsList']);
    resolvePreference(false);
    await flushPromises();
    expect(leaveBreadcrumb).not.toHaveBeenCalled();
    expect(setContext).not.toHaveBeenCalled();
  });

  it('does not record queued breadcrumbs after opting out', async () => {
    const analytics = require('../../blue_modules/analytics').default;
    analytics.leaveNavigationBreadcrumb('WalletsList', ['DrawerRoot', 'WalletsList']);
    analytics.setOptOut(true);
    resolvePreference(true);
    await flushPromises();
    expect(leaveBreadcrumb).not.toHaveBeenCalled();
    expect(setContext).not.toHaveBeenCalled();
  });

  it('records app state only when tracking is allowed', async () => {
    const analytics = require('../../blue_modules/analytics').default;
    analytics.leaveAppStateBreadcrumb('background');
    resolvePreference(true);
    await flushPromises();
    expect(leaveBreadcrumb).toHaveBeenCalledWith('App: background', undefined, 'state');
    analytics.setOptOut(true);
    analytics.leaveAppStateBreadcrumb('active');
    await flushPromises();
    expect(leaveBreadcrumb).toHaveBeenCalledTimes(1);
  });

  it('records fixed diagnostic milestones only when tracking is allowed', async () => {
    const analytics = require('../../blue_modules/analytics').default;
    analytics.leaveBreadcrumb('Sync: started');
    resolvePreference(true);
    await flushPromises();
    expect(leaveBreadcrumb).toHaveBeenCalledWith('Sync: started', undefined, 'state');
    analytics.setOptOut(true);
    analytics.leaveBreadcrumb('Sync: completed');
    await flushPromises();
    expect(leaveBreadcrumb).toHaveBeenCalledTimes(1);
  });
});
