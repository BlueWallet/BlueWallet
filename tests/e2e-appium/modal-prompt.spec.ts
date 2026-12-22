import { catalystSuite } from './suite';
import { prompt, replaceId, selectMenuItem, tapButtonWithLabel, tapHeaderMenuItem, tapId, waitForId } from './driver';

// Opening discovery from the import sheet requests a native prompt while the modal is still presented.
// Stop at the prompt: this case does not depend on account discovery or an Electrum server.
catalystSuite('Native prompt over a modal', test => {
  test('can cancel and reopen a prompt above the import modal', async driver => {
    await selectMenuItem(driver, 'File', 'Import wallet');
    await replaceId(driver, 'MnemonicInput', 'zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong');
    await tapHeaderMenuItem(driver, 'Passphrase');
    await tapId(driver, 'DoImport');

    const field = driver.$('//XCUIElementTypeSecureTextField');
    await field.waitForExist({ timeout: 30_000 });
    // A click can succeed only when the prompt is actually interactive above the sheet.
    await tapButtonWithLabel(driver, 'Cancel');
    await field.waitForExist({ reverse: true, timeout: 30_000 });
    await waitForId(driver, 'DoImport');

    await tapId(driver, 'DoImport');
    await field.waitForExist({ timeout: 30_000 });
    await prompt(driver, 'test passphrase');
    await field.waitForExist({ reverse: true, timeout: 30_000, timeoutMsg: 'The passphrase prompt did not close after confirmation' });
    await waitForId(driver, 'CustomDerivationPathButton');
  });
});
