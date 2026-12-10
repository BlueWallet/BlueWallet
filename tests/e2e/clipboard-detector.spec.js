/* global by, device, element, waitFor */
import { execFileSync } from 'node:child_process';
import { helperCreateWallet, waitForId } from './helperz';

const firstAddress = 'bc1qykcp2x3djgdtdwelxn9z4j2y956npte0a4sref';
const secondAddress = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
const detectorID = 'ClipboardDetectedScreen';

function copyToSimulator(text) {
  execFileSync('xcrun', ['simctl', 'pbcopy', device.id], { input: text });
}

async function resumeWithClipboard(text) {
  await device.sendToHome();
  copyToSimulator(text);
  await device.launchApp({ newInstance: false });
}

describe('Clipboard detector', () => {
  // Use a dedicated, unlocked iOS simulator with BlueWallet installed and Paste from Other Apps set to Allow.
  // RUN_CLIPBOARD_DETOX=1 npm run e2e:test:ios-release -- --reuse tests/e2e/clipboard-detector.spec.js
  const itWithPastePermission = device.getPlatform() === 'ios' && process.env.RUN_CLIPBOARD_DETOX === '1' ? it : it.skip;

  itWithPastePermission(
    'detects a cold-launch payment, updates the same sheet on resume, and clears it when the payment is removed',
    async () => {
      try {
        copyToSimulator('ordinary clipboard text');
        // Keep the existing installation so iOS retains the simulator's paste permission.
        await device.launchApp({ newInstance: true });
        await waitForId('WalletsList');
        await helperCreateWallet(`Clipboard test ${Date.now()}`);

        await device.terminateApp();
        copyToSimulator(firstAddress);
        await device.launchApp({ newInstance: false });
        await waitForId(detectorID);
        const clipboardValue = address => element(by.text(address).withAncestor(by.id('ClipboardDetectedItem')));
        await expect(clipboardValue(firstAddress)).toBeVisible();
        await expect(element(by.id('ClipboardDetectedUse'))).toBeVisible();

        await resumeWithClipboard(secondAddress);
        await waitForId('ClipboardDetectedReview');
        await expect(clipboardValue(firstAddress)).not.toExist();
        await expect(clipboardValue(secondAddress)).toBeVisible();
        await expect(element(by.id('ClipboardDetectedUse'))).not.toExist();
        await element(by.id('ClipboardDetectedReview')).tap();
        await waitForId('ClipboardDetectedUse');

        await resumeWithClipboard('ordinary clipboard text');
        await waitFor(element(by.id(detectorID)))
          .not.toExist()
          .withTimeout(15_000);
        await expect(element(by.id('WalletsList'))).toBeVisible();
      } finally {
        copyToSimulator('');
      }
    },
    180_000,
  );
});
