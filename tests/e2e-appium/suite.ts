import { Driver, launch, relaunch, saveArtifacts, secretsExposed, startVideo, stopVideo } from './driver';

type TestCase = (title: string, body: (driver: Driver) => Promise<void>, timeout?: number) => void;
type CatalystTest = TestCase & { skip: TestCase };
type Setup = (driver: Driver) => Promise<void>;
type Define = (test: CatalystTest) => void;

export async function step<T>(label: string, action: () => Promise<T>): Promise<T> {
  const started = Date.now();
  process.stdout.write(`[Catalyst] Step started: ${label}\n`);
  try {
    const result = await action();
    process.stdout.write(`[Catalyst] Step completed: ${label} (${Date.now() - started} ms)\n`);
    return result;
  } catch (error) {
    process.stdout.write(`[Catalyst] Step failed: ${label} (${Date.now() - started} ms)\n`);
    throw error;
  }
}

// Every case, and every retry of it, gets its own WebDriver session and a relaunched app,
// like `device.launchApp({ newInstance: true })` in Detox. The session is deleted after
// the case, so a body that outlived its Jest timeout cannot reach the next case.
// Without `setup` every case starts from a reset app. With it, the reset and the setup run
// once per file, like a Detox `beforeAll`, and again after a failure, which may have left the
// shared state half changed: before the next case and before the retry (Detox retries a whole file).
export function catalystSuite(name: string, define: Define): void;
export function catalystSuite(name: string, options: { setup?: Setup }, define: Define): void;
export function catalystSuite(name: string, optionsOrDefine: { setup?: Setup } | Define, maybeDefine?: Define) {
  const define = typeof optionsOrDefine === 'function' ? optionsOrDefine : maybeDefine!;
  const setup = typeof optionsOrDefine === 'function' ? undefined : optionsOrDefine.setup;
  describe(name, () => {
    let driver: Driver | undefined;
    let attempt = { failed: true, recording: false };
    // The setup runs from beforeEach, not beforeAll, so a failed setup fails one case, which gets retried.
    let dirty = true;
    // Jest runs the retries after the other cases of the file, so one title is not enough.
    const failedTitles = new Set<string>();
    const attempts = new Map<string, number>();
    const prepare = async (session: Driver) => {
      await relaunch(session, { reset: true });
      if (setup) await step('Suite setup', () => setup(session));
      dirty = false;
    };
    const record = !!process.env.CI || process.env.E2E_RECORD_VIDEO === '1';
    const retries = Number(process.env.E2E_RETRIES ?? 0);
    if (!Number.isInteger(retries) || retries < 0) throw new Error('E2E_RETRIES must be a non-negative integer');
    jest.retryTimes(retries, { logErrorsBeforeRetry: true });

    beforeEach(async () => {
      const title = expect.getState().currentTestName ?? name;
      const number = (attempts.get(title) ?? 0) + 1;
      attempts.set(title, number);
      // CI uploads artifacts only when the job fails, and a retried attempt never fails the job on its own,
      // so recording any attempt but the last one costs screen capture time for a video nobody sees.
      attempt = { failed: true, recording: record && number > retries };
      driver = await launch();
      if (attempt.recording) await startVideo(driver);
      if (!setup || dirty || failedTitles.has(expect.getState().currentTestName ?? name)) await prepare(driver);
      else await relaunch(driver);
    }, 1_200_000); // The first launch may compile WebDriverAgentMac; a retry repeats the setup.

    afterEach(async () => {
      const { failed, recording } = attempt;
      const title = expect.getState().currentTestName ?? name;
      if (failed) {
        failedTitles.add(title);
        dirty = true;
      } else failedTitles.delete(title);
      // Recorded before the session check: a launch that failed has no session, but its retry must still reset.
      const session = driver;
      driver = undefined;
      if (!session) return;
      const artifactName = `${Date.now()}-${title}`;
      // Hooks run even when Jest times out the body. A catch inside the body does not.
      // Pixels of a bundle that does not hide secrets never reach the artifacts.
      const keepMedia = failed && !secretsExposed();
      try {
        if (keepMedia) await saveArtifacts(session, artifactName);
      } catch (error) {
        console.warn('[Catalyst] Could not save failure artifacts:', error);
      } finally {
        try {
          if (recording) await stopVideo(session, keepMedia ? artifactName.replace(/\W/g, '-') : undefined);
        } catch (error) {
          console.warn('[Catalyst] Could not stop video:', error);
        } finally {
          try {
            await session.deleteSession();
          } catch (error) {
            // A dead Appium must not turn a passed case into a failed hook.
            console.warn('[Catalyst] Could not delete the WebDriver session:', error);
          }
        }
      }
    }, 420_000); // Native log (30s) plus up to six WebDriver requests (60s each).

    const test: TestCase = (title, body, timeout) =>
      it(
        title,
        async () => {
          if (!driver) throw new Error('Catalyst session was not initialized');
          // A body that completes after its timeout only touches its own attempt record.
          const current = attempt;
          await body(driver);
          current.failed = false;
        },
        timeout,
      );
    // eslint-disable-next-line jest/no-disabled-tests
    const skip: TestCase = (title, body, timeout) => it.skip(title, () => body(driver!), timeout);
    define(Object.assign(test, { skip }));
  });
}
