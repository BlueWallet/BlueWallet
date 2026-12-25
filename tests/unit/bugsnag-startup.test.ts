const start = jest.fn();
const getLegacy = jest.fn();
const removeLegacy = jest.fn();
const setName = jest.fn();
const getPreference = jest.fn();
const setPreference = jest.fn();
const getSecure = jest.fn();
const removeSecure = jest.fn();

jest.mock('@bugsnag/react-native', () => ({ __esModule: true, default: { start: (...args: unknown[]) => start(...args) } }));
jest.mock('react-native-secure-key-store', () => ({
  __esModule: true,
  default: { get: (...args: unknown[]) => getSecure(...args), remove: (...args: unknown[]) => removeSecure(...args) },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: (...args: unknown[]) => getLegacy(...args), removeItem: (...args: unknown[]) => removeLegacy(...args) },
}));
jest.mock('react-native-default-preference', () => ({
  __esModule: true,
  default: {
    setName: (...args: unknown[]) => setName(...args),
    get: (...args: unknown[]) => getPreference(...args),
    set: (...args: unknown[]) => setPreference(...args),
  },
}));

describe('Bugsnag startup', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    getSecure.mockRejectedValue({ code: '404' });
    getLegacy.mockResolvedValue(null);
    let preference: string | null = null;
    getPreference.mockImplementation(async () => preference);
    setPreference.mockImplementation(async (_key: string, value: string) => {
      preference = value;
    });
  });

  it('starts when tracking is allowed', async () => {
    expect(await require('../../bugsnag').default).toBe(true);
    expect(start).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledWith({ maxBreadcrumbs: 100 });
  });

  it('does not start when the current preference disables tracking', async () => {
    getPreference.mockResolvedValue('1');
    expect(await require('../../bugsnag').default).toBe(false);
    expect(start).not.toHaveBeenCalled();
  });

  it('migrates a secure-store-only opt-out before starting', async () => {
    getSecure.mockResolvedValue('1');
    expect(await require('../../bugsnag').default).toBe(false);
    expect(setPreference).toHaveBeenCalledWith('donottrack', '1');
    expect(removeSecure).toHaveBeenCalledWith('donottrack');
    expect(setPreference.mock.invocationCallOrder[0]).toBeLessThan(getPreference.mock.invocationCallOrder[0]);
    expect(start).not.toHaveBeenCalled();
  });

  it('does not start when the secure store cannot be read', async () => {
    getSecure.mockRejectedValue(new Error('unavailable'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await require('../../bugsnag').default).toBe(false);
    expect(start).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it('migrates a legacy opt-out before deciding whether to start', async () => {
    getLegacy.mockResolvedValue('1');
    expect(await require('../../bugsnag').default).toBe(false);
    expect(setPreference).toHaveBeenCalledWith('donottrack', '1');
    expect(removeLegacy).toHaveBeenCalledWith('donottrack');
    expect(setPreference.mock.invocationCallOrder[0]).toBeLessThan(getPreference.mock.invocationCallOrder[0]);
    expect(start).not.toHaveBeenCalled();
  });
});
