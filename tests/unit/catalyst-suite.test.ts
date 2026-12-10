import { catalystSuite } from '../e2e-appium/suite';

jest.mock('../e2e-appium/driver', () => ({
  launch: jest.fn(async () => ({ deleteSession: jest.fn(async () => undefined) })),
  relaunch: jest.fn(),
  saveArtifacts: jest.fn(),
  secretsExposed: () => true,
  startVideo: jest.fn(),
  stopVideo: jest.fn(),
}));

const { relaunch, startVideo, stopVideo } = jest.requireMock('../e2e-appium/driver');
const resets = () => relaunch.mock.calls.map((call: [unknown, { reset?: boolean }?]) => call[1]?.reset === true);

// Jest runs a failed case again only after the other cases of the file (jest-circus defers retries).
process.env.E2E_RETRIES = '1';
process.env.E2E_RECORD_VIDEO = '1';

const setup = jest.fn();
let attempts = 0;
catalystSuite('file with setup', { setup }, test => {
  test('fails once', async () => {
    if (attempts++ === 0) throw new Error('first attempt fails');
  });
  test('runs after the failure', async () => {});
  test('runs after a success', async () => {});
});

describe('catalystSuite with setup', () => {
  it('resets and runs the setup first, after a failure and before the retry, and only there', () => {
    expect(resets()).toEqual([true, true, false, true]);
    expect(setup).toHaveBeenCalledTimes(3);
  });
  it('records video only on the last attempt of a case', () => {
    expect(startVideo).toHaveBeenCalledTimes(1);
    expect(stopVideo).toHaveBeenCalledTimes(1);
  });
});

const flakySetup = jest.fn(async () => {
  if (flakySetup.mock.calls.length === 1) throw new Error('first setup fails');
});
const body = jest.fn();
catalystSuite('file with a flaky setup', { setup: flakySetup }, test => {
  test('runs once the setup succeeded', body);
});

describe('catalystSuite with a failing setup', () => {
  it('fails the case and retries it with the setup, instead of failing the whole file', () => {
    expect(flakySetup).toHaveBeenCalledTimes(2);
    expect(body).toHaveBeenCalledTimes(1);
  });
});

const { launch } = jest.requireMock('../e2e-appium/driver');
const setupAfterLaunchFailure = jest.fn();
catalystSuite('file where a session fails to launch', { setup: setupAfterLaunchFailure }, test => {
  beforeAll(() => relaunch.mockClear());
  test('passes, then the next launch fails', async () => {
    launch.mockRejectedValueOnce(new Error('no session'));
  });
  test('passes on the retry', async () => {});
});

describe('catalystSuite with a failed launch', () => {
  it('resets and runs the setup before the retry although the failed attempt had no session', () => {
    expect(resets()).toEqual([true, true]);
    expect(setupAfterLaunchFailure).toHaveBeenCalledTimes(2);
  });
});
