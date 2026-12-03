import assert from 'assert';
import * as bitcoin from 'bitcoinjs-lib';
import { element, waitFor } from 'detox';
import { hardcodedPeers } from '../../blue_modules/electrumServer';

import {
  assertSecretsHidden,
  confirmPasswordDialog,
  dismissAlertByText,
  expectToBeVisible,
  extractTextFromElementById,
  goBack,
  getSwitchValue,
  hashIt,
  helperCreateWallet,
  helperDeleteWallet,
  restoreSynchronizationIfAnimatedQrClosed,
  scanText,
  scanUrParts,
  waitForQrScannerClosed,
  setCustomFeeRate,
  sleep,
  tapAndTapAgainIfElementIsNotVisible,
  tapHeaderMenuItem,
  tapIfTextPresent,
  waitForId,
  waitForKeyboardToClose,
  waitForText,
  waitForLabel,
  waitForSwitchValue,
} from './helperz';

// if loglevel is set to `error`, this kind of logging will still get through
console.warn = console.log = (...args) => {
  let output = '';
  args.map(arg => (output += String(arg)));

  process.stdout.write('\n\t\t' + output + '\n');
};

/**
 * this testsuite is for test cases that require no wallets to be present
 */
describe('BlueWallet UI Tests - no wallets', () => {
  // Electrum cases use drafts, so they never save a server or depend on a
  // public Electrum server answering successfully.
  async function openElectrumSettings(permissions = {}) {
    await device.clearKeychain();
    await device.launchApp({
      delete: true,
      permissions: { notifications: 'YES', ...permissions },
      launchArgs: { detoxEnableSynchronization: 0 },
    });
    await device.disableSynchronization();
    await waitForId('WalletsList', device.getPlatform() === 'android' ? 180_000 : 33_000);
    await element(by.id('SettingsButton')).tap();
    await waitForId('SettingsRoot');
    await waitFor(element(by.id('NetworkSettings')))
      .toBeVisible()
      .whileElement(by.id('SettingsRoot'))
      .scroll(400, 'down');
    await element(by.id('NetworkSettings')).tap();
    await waitForId('ElectrumSettings');
    await element(by.id('ElectrumSettings')).tap();
    await waitForId('ElectrumSettingsScrollView');
    await device.enableSynchronization();
  }

  async function expectControlEnabled(id, enabled) {
    const control = electrumControl(id);
    await waitFor(control).toExist().withTimeout(5000);
    // Detox exposes enabled through native attributes rather than a toBeEnabled
    // matcher. Wait for React Navigation's native header updates as well.
    let attributes;
    for (let attempt = 0; attempt < 20; attempt++) {
      attributes = await control.atIndex(0).getAttributes();
      if (attributes.enabled === enabled) return;
      await sleep(250);
    }
    assert.strictEqual(attributes.enabled, enabled, `${id} should be ${enabled ? 'enabled' : 'disabled'}`);
  }

  function electrumControl(id) {
    // Native toolbar buttons can lose their identifier on recent UIKit builds.
    return element(device.getPlatform() === 'ios' && id === 'Confirm' ? by.label('Confirm') : by.id(id));
  }

  async function tapElectrumToolbarButton(label) {
    const { frame, enabled } = await element(by.label(label)).atIndex(0).getAttributes();
    assert.notStrictEqual(enabled, false, `${label} should be enabled`);
    // UIKit glass is hit-testable but fails Detox's pixel-opacity check. Tap
    // the button's reported screen frame rather than relying on that check.
    await device.tap({ x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 }, false);
  }

  async function openElectrumForm() {
    if (device.getPlatform() === 'ios') {
      await tapElectrumToolbarButton('Add Server');
    } else {
      await element(by.id('add_electrum_server')).tap();
    }
    await waitForId('AddElectrumServerScrollView');
  }

  async function dismissElectrumKeyboard() {
    if (device.getPlatform() === 'ios') {
      await waitForId('KeyboardDoneButton');
      await element(by.id('KeyboardDoneButton')).tap();
    } else {
      await device.pressBack();
    }
  }

  async function chooseDiscardAction(text) {
    const button = device.getPlatform() === 'ios' ? element(by.label(text)) : element(by.text(text));
    await waitFor(button).toExist().withTimeout(5000);
    await button.atIndex(0).tap();
    if (text === 'Cancel') {
      // UIKit's dismissal transition can briefly intercept taps even after the
      // sheet disappears. Verify that the draft really becomes interactive.
      let lastError;
      for (let attempt = 0; attempt < 12; attempt++) {
        try {
          await element(by.id('HostInput')).tap();
          await waitFor(element(by.id('HostInput')))
            .toBeFocused()
            .withTimeout(1000);
          return;
        } catch (error) {
          lastError = error;
          await sleep(250);
        }
      }
      throw lastError;
    }
  }

  async function closeElectrumForm() {
    if (device.getPlatform() === 'ios') {
      await tapElectrumToolbarButton('Close');
    } else {
      await device.pressBack();
    }
  }

  async function firstSuggestedServer() {
    // The connected endpoint is intentionally omitted from Suggested Servers.
    // Pick an available row instead of assuming the default server is listed.
    for (let attempt = 0; attempt < 20; attempt++) {
      for (const server of hardcodedPeers) {
        const row = element(by.id(`ElectrumServer-${server.host}-${server.ssl ?? server.tcp}`));
        const exists = await row
          .getAttributes()
          .then(() => true)
          .catch(() => false);
        if (!exists) continue;
        await waitFor(row).toBeVisible().whileElement(by.id('ElectrumSettingsScrollView')).scroll(250, 'down');
        return server;
      }
      await sleep(250);
    }
    throw new Error('No suggested Electrum server row was available');
  }

  it('electrum server form validates drafts and protects unsaved changes', async () => {
    try {
      await openElectrumSettings();
      await openElectrumForm();
      await waitForId('HostInput');
      const confirmId = device.getPlatform() === 'ios' ? 'Confirm' : 'Save';
      await expectControlEnabled(confirmId, false);
      await expectControlEnabled('SetServerAsFavoriteSwitch', false);
      await expect(element(by.id('SetServerAsFavoriteSwitch'))).toHaveToggleValue(true);
      await expectControlEnabled('HostInput', true);

      // Known local hosts autofill their standard TCP port. No permission
      // request or connection should happen before the user presses Confirm.
      await element(by.id('HostInput')).tap();
      await element(by.id('HostInput')).typeText('umbrel.local');
      await waitFor(element(by.id('PortInput')))
        .toHaveText('50001')
        .withTimeout(5000);
      await expectControlEnabled(confirmId, true);
      await expectControlEnabled('SetServerAsFavoriteSwitch', true);

      if (device.getPlatform() === 'ios') {
        await waitForId('KeyboardNextButton');
        await element(by.id('KeyboardNextButton')).tap();
        await waitFor(element(by.id('PortInput')))
          .toBeFocused()
          .withTimeout(5000);
        await waitForId('KeyboardPreviousButton');
        await element(by.id('KeyboardPreviousButton')).tap();
        await waitFor(element(by.id('HostInput')))
          .toBeFocused()
          .withTimeout(5000);
        await waitForId('KeyboardNextButton');
        await element(by.id('KeyboardNextButton')).tap();
      } else {
        await element(by.id('PortInput')).tap();
      }
      await element(by.id('PortInput')).replaceText('70000');
      await expectControlEnabled(confirmId, false);
      await expectControlEnabled('SetServerAsFavoriteSwitch', false);
      await element(by.id('PortInput')).clearText();
      await expectControlEnabled(confirmId, false);
      await element(by.id('PortInput')).replaceText('50001');
      await expectControlEnabled(confirmId, true);
      await dismissElectrumKeyboard();

      await waitFor(element(by.id('SetServerAsFavoriteSwitch')))
        .toBeVisible()
        .whileElement(by.id('AddElectrumServerScrollView'))
        .scroll(200, 'down');
      await element(by.id('SetServerAsFavoriteSwitch')).tap();
      await waitForSwitchValue('SetServerAsFavoriteSwitch', false);
      await element(by.id('SetServerAsFavoriteSwitch')).tap();
      await waitForSwitchValue('SetServerAsFavoriteSwitch', true);

      await closeElectrumForm();
      await waitForText('Discard changes?');
      await chooseDiscardAction('Cancel');
      // Cancel verification focuses the host input. The keyboard covers part
      // of the scroll view, so assert existence rather than 75% visibility.
      await waitFor(element(by.id('AddElectrumServerScrollView')))
        .toExist()
        .withTimeout(5000);
      await expect(element(by.id('PortInput'))).toHaveText('50001');
      await dismissElectrumKeyboard();
      await closeElectrumForm();
      await waitForText('Discard changes?');
      await chooseDiscardAction('OK');
      await waitFor(element(by.id('AddElectrumServerScrollView')))
        .not.toExist()
        .withTimeout(5000);

      await openElectrumForm();
      await expectControlEnabled('HostInput', true);
      // Pasting a complete endpoint normalizes all fields and dismisses the
      // keyboard, including tab-separated server/port/protocol records.
      await element(by.id('HostInput')).tap();
      await element(by.id('HostInput')).replaceText(' HIPPO.1209K.COM\t50002\tSSL ');
      await waitFor(element(by.id('HostInput')))
        .toHaveText('hippo.1209k.com')
        .withTimeout(5000);
      await waitFor(element(by.id('PortInput')))
        .toHaveText('50002')
        .withTimeout(5000);
      await waitFor(element(by.id('HostInput')))
        .not.toBeFocused()
        .withTimeout(5000);
      await expectControlEnabled(confirmId, true);

      // A suggested server is already available; it cannot be added again.
      await element(by.id('HostInput')).tap();
      await element(by.id('HostInput')).replaceText('MAINNET.FOUNDATIONDEVICES.COM');
      await waitFor(element(by.id('PortInput')))
        .toHaveText('50002')
        .withTimeout(5000);
      await expectControlEnabled(confirmId, false);
      await dismissElectrumKeyboard();
      await waitForText('Server Already Added');
    } catch (error) {
      await device.takeScreenshot('electrum-form-failure').catch(() => undefined);
      throw error;
    } finally {
      // Leave the active settings/form before restoring synchronization. A
      // failing assertion must not strand cleanup on screen-specific work.
      await device.launchApp({ newInstance: true, launchArgs: { detoxEnableSynchronization: 0 } });
      await waitForId('WalletsList');
      await device.enableSynchronization();
    }
  });

  it('electrum hides server lists in offline mode and keeps row actions available when connections are enabled', async () => {
    try {
      await openElectrumSettings();
      await expectControlEnabled('ElectrumConnectionEnabledSwitch', true);
      await expect(element(by.text('Server Connection'))).toBeVisible();
      if (await getSwitchValue('ElectrumConnectionEnabledSwitch')) {
        await element(by.id('ElectrumConnectionEnabledSwitch')).tap();
        await waitForSwitchValue('ElectrumConnectionEnabledSwitch', false);
      } else if (
        await element(by.id('ElectrumStayOffline'))
          .getAttributes()
          .then(() => true)
          .catch(() => false)
      ) {
        await element(by.id('ElectrumStayOffline')).tap();
      }
      await expect(element(by.id('ElectrumStayOffline'))).not.toExist();
      await expect(element(by.text('Offline Mode'))).toBeVisible();
      await expect(element(by.text('Connections and wallet updates are paused. Turn on Server Connection to go online.'))).toBeVisible();
      await expect(element(by.id('ElectrumServer-mainnet.foundationdevices.com-50002'))).not.toExist();
      await expectControlEnabled('ElectrumConnectionEnabledSwitch', true);
      await element(by.id('ElectrumConnectionEnabledSwitch')).tap();
      await expectControlEnabled('ElectrumConnectionEnabledSwitch', true);
      const server = await firstSuggestedServer();
      const suffix = `${server.host}-${server.ssl ?? server.tcp}`;
      const serverId = `ElectrumServer-${suffix}`;
      const testId = `TestElectrumServer-${suffix}`;
      const copyId = `CopyElectrumServer-${suffix}`;
      await element(by.text(server.host)).tap();
      await waitForText(`Make ${server.host}:${server.ssl ?? server.tcp} your favorite server?`);
      await dismissAlertByText('Cancel');
      await expect(element(by.id(serverId))).toBeVisible();
      await element(by.id(serverId)).swipe('left', 'slow', 0.8);
      await waitForId(testId);
      await waitForId(copyId);
      await element(by.id(copyId)).tap();
      await waitFor(element(by.id(copyId)))
        .not.toBeVisible()
        .withTimeout(5000);
      await expect(element(by.id(serverId))).toBeVisible();
    } catch (error) {
      await device.takeScreenshot('electrum-offline-failure').catch(() => undefined);
      throw error;
    } finally {
      await device.launchApp({ newInstance: true, launchArgs: { detoxEnableSynchronization: 0 } });
      await waitForId('WalletsList');
      await device.enableSynchronization();
    }
  });

  it('selftest passes', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t1');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping', JSON.stringify('t1'), 'as it previously passed on Travis');
    }
    await device.clearKeychain();
    await device.launchApp({ delete: true }); // reinstalling the app just for any case to clean up app's storage
    await waitForId('WalletsList');

    // go to settings, press SelfTest and wait for OK
    await element(by.id('SettingsButton')).tap();
    await waitFor(element(by.id('AboutButton')))
      .toBeVisible()
      .whileElement(by.id('SettingsRoot'))
      .scroll(500, 'down');
    await element(by.id('AboutButton')).tap();
    // Ensure About has mounted before scrolling — race seen on cold launches
    // where the scroll fires before the FlatList is in the view hierarchy.
    await waitFor(element(by.id('AboutScrollView')))
      .toBeVisible()
      .withTimeout(15_000);
    await waitFor(element(by.id('RunSelfTestButton')))
      .toBeVisible()
      .whileElement(by.id('AboutScrollView'))
      .scroll(500, 'down'); // in case emu screen is small and it doesnt fit
    await tapAndTapAgainIfElementIsNotVisible('RunSelfTestButton', 'SelfTestLoading');
    await element(by.id('SelfTestLoading')).tap(); // tapping START button

    // SelfTest runs CPU-heavy crypto loops for 100+ seconds. Detox's
    // FabricTimersIdlingResource never goes idle during that, so a synchronized
    // waitFor would throw IdlingResourceTimeoutException long before
    // SelfTestOk renders. Disable synchronization just for the wait.
    await device.disableSynchronization();
    try {
      await waitFor(element(by.id('SelfTestOk')))
        .toBeVisible()
        .withTimeout(300 * 1000);
    } finally {
      await device.enableSynchronization();
    }
    await goBack();
    await goBack();
    await goBack();
    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('all settings screens work', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t2');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping', JSON.stringify('t2'), 'as it previously passed on Travis');
    }
    await device.clearKeychain();
    await device.launchApp({
      delete: true,
      permissions: { notifications: 'YES' },
      launchArgs: { detoxEnableSynchronization: 0 },
    }); // reinstalling the app just for any case to clean up app's storage
    await waitFor(element(by.id('WalletsList')))
      .toBeVisible()
      .withTimeout(device.getPlatform() === 'android' ? 180_000 : 16_500);
    await device.disableSynchronization();

    // go to settings, press SelfTest and wait for OK
    await element(by.id('SettingsButton')).tap();
    await waitForId('GeneralSettings');
    await element(by.id('GeneralSettings')).tap();
    await waitForId('GeneralSettingsScreen');

    // trigger switches
    await waitForId('ClipboardSwitch');
    await element(by.id('ClipboardSwitch')).tap();
    await element(by.id('ClipboardSwitch')).tap();
    await goBack();
    await waitFor(element(by.id('Currency')))
      .toBeVisible()
      .withTimeout(10_000);

    //
    // currency
    // change currency to ARS ($) and switch it back to USD ($)
    await element(by.id('Currency')).tap();
    await waitForText('ARS ($)');
    await element(by.text('ARS ($)')).tap();
    await waitForText('Rate is obtained from Yadio');
    await waitForText('USD ($)');
    await element(by.text('USD ($)')).tap();
    await goBack();
    await waitFor(element(by.id('Language')))
      .toBeVisible()
      .withTimeout(10_000);

    // language
    // change language to Afrikaans, test it and switch back to English
    await element(by.id('Language')).tap();
    await waitForText('Afrikaans (AFR)');
    await element(by.text('Afrikaans (AFR)')).tap();
    await goBack();
    await waitForText('Taal');
    await element(by.text('Taal')).tap();
    await waitForText('English');
    await element(by.text('English')).tap();
    await goBack();
    await waitFor(element(by.id('SecurityButton')))
      .toBeVisible()
      .withTimeout(10_000);

    // security
    await element(by.id('SecurityButton')).tap();
    await sleep(750);
    await goBack();
    await waitFor(element(by.id('NetworkSettings')))
      .toBeVisible()
      .withTimeout(10_000);

    // network
    await element(by.id('NetworkSettings')).tap();
    await waitForId('ElectrumSettings');

    // network -> Electrum settings
    // With no favorite, Suggested Servers is expanded by default.
    await element(by.id('ElectrumSettings')).tap();
    await waitForId('ElectrumSettingsScrollView');
    await firstSuggestedServer();

    // Add Server is a separate form sheet on Apple platforms and a nested stack screen on Android.
    await openElectrumForm();
    await waitForText('Server Address');
    await waitForText('Connection Type');
    await expect(element(by.id('SetServerAsFavoriteSwitch'))).toHaveToggleValue(true);
    await expectControlEnabled(device.getPlatform() === 'ios' ? 'Confirm' : 'Save', false);
    await expectControlEnabled('SetServerAsFavoriteSwitch', false);
    await closeElectrumForm();
    await waitForId('ElectrumSettingsScrollView');

    await goBack();

    // network -> lightning
    // change URI and revert it back
    /* muted since https://lndhub.herokuapp.com is down
    await element(by.id('LightningSettings')).tap();
    await element(by.id('URIInput')).replaceText('invalid\n');
    await element(by.id('Save')).tap();
    await waitForText('OK');
    await expect(element(by.text('Invalid LNDHub URI'))).toBeVisible();
    await element(by.text('OK')).tap();
    await element(by.id('URIInput')).replaceText('https://lndhub.herokuapp.com\n');
    await element(by.id('Save')).tap();
    await waitForText('OK');
    await expect(element(by.text('Your changes have been saved successfully.'))).toBeVisible();
    await element(by.text('OK')).tap();
    await element(by.id('URIInput')).replaceText('\n');
    await element(by.id('Save')).tap();
    await waitForText('OK');
    await expect(element(by.text('Your changes have been saved successfully.'))).toBeVisible();
    await element(by.text('OK')).tap();
    await goBack();
    */

    // notifications
    if (await expectToBeVisible('NotificationSettings')) {
      await element(by.id('NotificationSettings')).tap();
      await waitFor(element(by.id('NotificationsSwitch')))
        .toBeVisible()
        .withTimeout(10000);

      // Toggle notifications on/off. On iOS 26 simulators notifications are always
      // denied, triggering a native UIAlertController whose buttons liquid glass
      // can make un-tappable by Detox. If the alert cannot be dismissed, relaunch
      // the app to recover instead of failing the entire settings test.
      let notifDialogStuck = false;
      try {
        await element(by.id('NotificationsSwitch')).tap();
        const dismissed1 = await dismissAlertByText('OK', 10000);
        if (dismissed1) {
          await sleep(500);
          await element(by.id('NotificationsSwitch')).tap();
          await dismissAlertByText('OK', 10000);
        } else {
          notifDialogStuck = true;
        }
      } catch (e) {
        console.warn('Notifications toggle skipped due to alert interaction issue:', e.message);
        notifDialogStuck = true;
      }

      if (notifDialogStuck) {
        // Dialog blocks all interaction; relaunch the app to clear it
        await device.launchApp({ newInstance: true });
        await waitForId('WalletsList');
        await element(by.id('SettingsButton')).tap();
      } else {
        await goBack();
        await goBack();
      }
    } else {
      await goBack();
    }

    // tools
    await waitForId('SettingsRoot');
    await waitFor(element(by.id('Tools')))
      .toBeVisible()
      .whileElement(by.id('SettingsRoot'))
      .scroll(500, 'down');
    await element(by.id('Tools')).tap();
    await waitForId('Broadcast');

    // tools -> broadcast
    // try to broadcast wrong tx
    await element(by.id('Broadcast')).tap();
    await waitForId('TxHex');
    await element(by.id('TxHex')).replaceText('invalid\n');
    await waitForKeyboardToClose();
    await element(by.id('BroadcastButton')).tap();
    await waitForText('OK');
    // await expect(element(by.text('the transaction was rejected by network rules....'))).toBeVisible();
    await element(by.text('OK')).tap();
    await goBack();
    await waitForId('IsItMyAddress');

    // IsItMyAddress
    await element(by.id('IsItMyAddress')).tap();
    await waitForId('AddressInput');
    await element(by.id('AddressInput')).replaceText('bc1q063ctu6jhe5k4v8ka99qac8rcm2tzjjnuktyrl');
    await element(by.id('CheckAddress')).tap();
    await waitForText('None of the available wallets own the provided address.');
    await element(by.text('OK')).tap();
    await goBack();
    await goBack();

    // about
    await waitFor(element(by.id('SettingsRoot')))
      .toBeVisible()
      .withTimeout(10_000);
    await waitFor(element(by.id('AboutButton')))
      .toBeVisible()
      .whileElement(by.id('SettingsRoot'))
      .scroll(500, 'down');
    await element(by.id('AboutButton')).tap();
    await goBack();
    await goBack();
    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('can create wallet, reload app and it persists. then go to receive screen, set custom amount with a BIP21 label and a per-address label that persists across restarts. Dismiss modal and go to WalletsList.', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t3');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping', JSON.stringify('t3'), 'as it previously passed on Travis');
    }
    await device.clearKeychain();
    await device.launchApp({ delete: true }); // reinstalling the app just for any case to clean up app's storage
    await waitForId('WalletsList');

    await helperCreateWallet();

    await device.launchApp({ newInstance: true, permissions: { notifications: 'YES' } });
    await waitForId('WalletsList');
    await expect(element(by.id('cr34t3d'))).toBeVisible();
    await tapAndTapAgainIfElementIsNotVisible('cr34t3d', 'ReceiveButton');
    await element(by.id('ReceiveButton')).tap();
    await element(by.text('Yes, I have.')).tap();
    await waitForId('BitcoinAddressQRCode');
    await waitForId('CopyTextToClipboard');
    await element(by.id('ReceiveMoreOptionsButton')).tap();
    await element(by.id('ReceiveWithAmountOption')).tap();
    await element(by.id('BitcoinAmountInput')).replaceText('1');
    await element(by.id('CustomAmountDescription')).replaceText('test');
    await element(by.id('CustomAmountDescription')).tapReturnKey();
    await waitForKeyboardToClose();
    await tapAndTapAgainIfElementIsNotVisible('CustomAmountSaveButton', 'CustomAmountDescriptionText');
    await expect(element(by.id('CustomAmountDescriptionText'))).toHaveText('test');
    await expect(element(by.id('BitcoinAmountText'))).toHaveText('1 BTC');

    await waitForId('BitcoinAddressQRCode');
    await waitForId('CopyTextToClipboard');

    // add per-address label then verify it renders on the receive screen
    // The link can be partially visible above the system navigation bar on
    // short screens, so always move it fully into the viewport before tapping.
    await element(by.id('ReceiveDetailsScrollView')).scrollTo('bottom');
    await waitFor(element(by.id('ReceiveMoreOptionsButton')))
      .toBeVisible()
      .withTimeout(5000);
    await element(by.id('ReceiveMoreOptionsButton')).tap();
    await element(by.id('AddressLabelOption')).tap();
    await element(by.id('AddressLabelInput')).replaceText('my recv label');
    // Done saves the label and closes the sheet.
    await element(by.id('AddressLabelInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await waitForId('ReceiveAddressLabel');
    await expect(element(by.text('my recv label'))).toBeVisible();

    // ManageWallets: relaunch to clear receive modal, then open via long-press, swipe-to-hide, verify persists across restart
    await device.launchApp({ newInstance: true });
    await waitForId('WalletsList');
    await element(by.id('cr34t3d')).longPress();
    await waitForId('NavigationCloseButton');
    await expect(element(by.id('cr34t3d'))).toBeVisible();

    // swipe wallet row left to reveal Hide action; tap it
    await element(by.id('cr34t3d')).swipe('left', 'slow', 0.6);
    await waitForId('SwipeHideBalance');
    await element(by.id('SwipeHideBalance')).tap();
    await element(by.id('NavigationCloseButton')).tap();
    await waitForId('WalletsList');

    // restart app — hide state must persist; swipe-left now exposes "Show" (hideBalance persisted as true)
    await device.launchApp({ newInstance: true });
    await waitForId('WalletsList');
    await element(by.id('cr34t3d')).longPress();
    await waitForId('NavigationCloseButton');
    await element(by.id('cr34t3d')).swipe('left', 'slow', 0.6);
    await waitForId('SwipeShowBalance');

    // restore visible state so subsequent tests are clean
    await element(by.id('SwipeShowBalance')).tap();
    await element(by.id('NavigationCloseButton')).tap();
    await waitForId('WalletsList');

    // address label persisted, reopen receive and verify it's still there
    await tapAndTapAgainIfElementIsNotVisible('cr34t3d', 'ReceiveButton');
    await element(by.id('ReceiveButton')).tap();
    await waitForId('BitcoinAddressQRCode');
    await waitForId('ReceiveAddressLabel');
    await expect(element(by.text('my recv label'))).toBeVisible();
    await goBack();

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('can encrypt storage, with plausible deniabilityl decrypt fake storage', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t4');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping', JSON.stringify('t4'), 'as it previously passed on Travis');
    }
    await device.clearKeychain();
    await device.launchApp({ delete: true }); // reinstalling the app just for any case to clean up app's storage
    await waitForId('WalletsList');

    // lets create a wallet
    await helperCreateWallet();

    // go to settings
    await expect(element(by.id('SettingsButton'))).toBeVisible();
    await element(by.id('SettingsButton')).tap();
    await expect(element(by.id('SecurityButton'))).toBeVisible();

    // go to Security page where we will enable encryption
    await element(by.id('SecurityButton')).tap();
    // await expect(element(by.id('EncyptedAndPasswordProtected'))).toBeVisible();
    await expect(element(by.id('PlausibleDeniabilityButton'))).toBeNotVisible();

    // lets encrypt the storage.
    // first, trying to mistype second password:
    await element(by.id('EncyptedAndPasswordProtectedSwitch')).tap();
    await element(by.id('IUnderstandButton')).tap();

    await element(by.id('PasswordInput')).replaceText('08902');
    await element(by.id('PasswordInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await element(by.id('ConfirmPasswordInput')).replaceText('666');
    await element(by.id('ConfirmPasswordInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await confirmPasswordDialog();

    // now, lets put correct passwords and encrypt the storage
    await element(by.id('PasswordInput')).clearText();
    await element(by.id('PasswordInput')).replaceText('qqq');
    await element(by.id('PasswordInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await element(by.id('ConfirmPasswordInput')).clearText();
    await element(by.id('ConfirmPasswordInput')).replaceText('qqq');
    await element(by.id('ConfirmPasswordInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await confirmPasswordDialog(); // might not always work the first time
    await sleep(1000); // propagate

    // relaunch app
    await device.launchApp({ newInstance: true });

    // trying to decrypt with incorrect password
    await waitForId('PasswordInput');
    await element(by.id('PasswordInput')).typeText('wrong\n');
    await waitForKeyboardToClose();
    await sleep(1000); // wait for shake animation and retry

    // correct password
    await element(by.id('PasswordInput')).typeText('qqq\n');
    await waitForKeyboardToClose();
    await waitForId('WalletsList');

    // previously created wallet should be visible
    await expect(element(by.id('cr34t3d'))).toBeVisible();

    // now lets enable plausible deniability feature

    // go to settings -> security screen -> plausible deniability screen
    await element(by.id('SettingsButton')).tap();
    await expect(element(by.id('SecurityButton'))).toBeVisible();
    await element(by.id('SecurityButton')).tap();
    // await expect(element(by.id('EncyptedAndPasswordProtected'))).toBeVisible();
    await expect(element(by.id('PlausibleDeniabilityButton'))).toBeVisible();
    await element(by.id('PlausibleDeniabilityButton')).tap();

    // trying to enable plausible denability
    await element(by.id('CreateFakeStorageButton')).tap();
    await waitForId('PasswordInput');

    // trying MAIN password: should fail, obviously
    await element(by.id('PasswordInput')).clearText();
    await element(by.id('PasswordInput')).replaceText('qqq');
    await element(by.id('PasswordInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await element(by.id('ConfirmPasswordInput')).clearText();
    await element(by.id('ConfirmPasswordInput')).replaceText('qqq');
    await element(by.id('ConfirmPasswordInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await confirmPasswordDialog(); // first time might not always work
    await sleep(1000); // propagate
    await expect(element(by.text('Password is currently in use. Please try a different password.'))).toBeVisible();
    await element(by.text('OK')).atIndex(0).tap();

    // trying new password, but will mistype
    await element(by.id('PasswordInput')).clearText();
    await element(by.id('PasswordInput')).replaceText('passwordForFakeStorage');
    await element(by.id('PasswordInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await element(by.id('ConfirmPasswordInput')).clearText();
    await element(by.id('ConfirmPasswordInput')).replaceText('passwordForFakeStorageWithTypo'); // retyping with typo
    await element(by.id('ConfirmPasswordInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await confirmPasswordDialog();

    // trying new password
    await element(by.id('PasswordInput')).clearText();
    await element(by.id('PasswordInput')).replaceText('passwordForFakeStorage');
    await element(by.id('PasswordInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await element(by.id('ConfirmPasswordInput')).clearText();
    await element(by.id('ConfirmPasswordInput')).replaceText('passwordForFakeStorage'); // retyping
    await element(by.id('ConfirmPasswordInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await confirmPasswordDialog(); // first time might not always work
    await sleep(1000); // propagate

    // created fake storage.
    // creating a wallet inside this fake storage
    await helperCreateWallet('fake_wallet');

    // relaunch the app, unlock with fake password, expect to see fake wallet

    // relaunch app
    await device.launchApp({ newInstance: true });
    await waitForId('PasswordInput');
    await element(by.id('PasswordInput')).typeText('qqq\n');
    await waitForKeyboardToClose();
    await waitForId('WalletsList');

    // previously created wallet IN MAIN STORAGE should be visible
    await expect(element(by.id('cr34t3d'))).toBeVisible();

    // relaunch app
    await device.launchApp({ newInstance: true });
    await waitForId('PasswordInput');
    await element(by.id('PasswordInput')).typeText('passwordForFakeStorage\n');
    await waitForKeyboardToClose();
    await waitForId('WalletsList');

    // previously created wallet in FAKE storage should be visible
    await expect(element(by.id('fake_wallet'))).toBeVisible();

    // now derypting it, to cleanup
    await element(by.id('SettingsButton')).tap();
    await element(by.id('SecurityButton')).tap();

    // correct password
    await element(by.id('EncyptedAndPasswordProtectedSwitch')).tap();
    await element(by.text('OK')).tap();
    await waitForId('PasswordInput');
    await element(by.id('PasswordInput')).replaceText('passwordForFakeStorage');
    await element(by.id('PasswordInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await confirmPasswordDialog(); // in case it didnt work first time
    await sleep(1000); // propagate
    await expect(element(by.text('fake_wallet'))).toBeVisible();

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('can encrypt storage, and decrypt storage works', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t5');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping', JSON.stringify('t5'), 'as it previously passed on Travis');
    }
    await device.clearKeychain();
    await device.launchApp({ delete: true }); // reinstalling the app just for any case to clean up app's storage
    await waitForId('WalletsList');
    await helperCreateWallet();
    await element(by.id('SettingsButton')).tap();
    await element(by.id('SecurityButton')).tap();

    // lets encrypt the storage.
    // lets put correct passwords and encrypt the storage
    await element(by.id('EncyptedAndPasswordProtectedSwitch')).tap();
    await element(by.id('IUnderstandButton')).tap();
    await element(by.id('PasswordInput')).replaceText('pass');
    await element(by.id('PasswordInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await element(by.id('ConfirmPasswordInput')).clearText();
    await element(by.id('ConfirmPasswordInput')).replaceText('pass');
    await element(by.id('ConfirmPasswordInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await confirmPasswordDialog();
    await sleep(1000); // propagate
    await element(by.id('PlausibleDeniabilityButton')).tap();

    // trying to enable plausible denability
    await element(by.id('CreateFakeStorageButton')).tap();
    await element(by.id('PasswordInput')).replaceText('fake');
    await element(by.id('PasswordInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await element(by.id('ConfirmPasswordInput')).clearText();
    await element(by.id('ConfirmPasswordInput')).replaceText('fake'); // retyping
    await element(by.id('ConfirmPasswordInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await confirmPasswordDialog();
    if (device.getPlatform() === 'ios') {
      // FIXME: WAllets does not exists on android
      await waitForId('Wallets');
    }
    await sleep(1000); // propagate
    // created fake storage.
    // creating a wallet inside this fake storage
    await helperCreateWallet('fake_wallet');

    // relaunch app
    await device.launchApp({ newInstance: true });
    //
    await waitForId('PasswordInput');
    await element(by.id('PasswordInput')).typeText('pass\n');
    await waitForKeyboardToClose();
    await waitForId('WalletsList');

    // previously created wallet IN MAIN STORAGE should be visible
    await expect(element(by.id('cr34t3d'))).toBeVisible();

    // now go to settings, and decrypt
    await element(by.id('SettingsButton')).tap();
    await element(by.id('SecurityButton')).tap();

    // putting FAKE storage password. should not succeed
    await element(by.id('EncyptedAndPasswordProtectedSwitch')).tap();
    await element(by.text('OK')).tap();
    await element(by.id('PasswordInput')).replaceText('fake');
    await element(by.id('PasswordInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await confirmPasswordDialog();
    await sleep(1000); // propagate
    await element(by.text('OK')).atIndex(0).tap(); // INCORRECT PASSWORD alert
    // correct password
    await element(by.id('PasswordInput')).clearText();
    await element(by.id('PasswordInput')).replaceText('pass');
    await element(by.id('PasswordInput')).tapReturnKey();
    await waitForKeyboardToClose();
    await confirmPasswordDialog();
    await sleep(1000); // propagate

    // relaunch app
    await device.launchApp({ newInstance: true });
    await waitForId('cr34t3d'); // success

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('can import 2of2 multisig using individual cosigners (1 signer, 1 xpub)', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('can import 2of2 multisig using individual cosigners (1 signer, 1 xpub)');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping as it previously passed on Travis');
    }
    await device.clearKeychain();
    await device.launchApp({ delete: true, permissions: { camera: 'YES', notifications: 'YES' } }); // reinstalling the app just for any case to clean up app's storage
    await waitForId('WalletsList');
    await waitFor(element(by.id('CreateAWallet')))
      .toBeVisible()
      .whileElement(by.id('WalletsList'))
      .scroll(500, 'right'); // in case emu screen is small and it doesnt fit
    // going to Import Wallet screen and importing Vault
    await tapAndTapAgainIfElementIsNotVisible('CreateAWallet', 'ActivateVaultButton');
    await element(by.id('ActivateVaultButton')).tap();
    await element(by.id('Create')).tap();
    // vault settings:
    await element(by.id('VaultAdvancedCustomize')).tap();
    await element(by.id('DecreaseN')).tap();
    await goBack();

    //
    await element(by.id('LetsStart')).tap();

    // key1 - seed:
    await element(by.id('VaultCosignerImport1')).tap();
    await waitForId('ScanOrOpenFile');
    await element(by.id('ScanOrOpenFile')).tap();

    await scanText('pipe goose bottom run seed curious thought kangaroo example family coral success');
    // scan auto-imports the seed via onBarScanned and navigates back to Step2

    // key2 - xpub:
    await waitForId('VaultCosignerImport2');
    await element(by.id('VaultCosignerImport2')).tap();
    await waitForId('ScanOrOpenFile');
    await element(by.id('ScanOrOpenFile')).tap();
    await scanText(
      'ur:crypto-account/oeadcypdlouebgaolytaadmetaaddloxaxhdclaxfdyksnwkuypkfevlfzfroyiyecoeosbakbpdcldawzhtcarkwsndcphphsbsdsayaahdcxfgjyckryosmwtdptlbflonbkimlsmovolslbytonayisprvoieftgeflzcrtvesbamtaaddyotadlocsdyykaeykaeykaoykaocypdlouebgaxaaaycyttatrnolimvetsst',
    );

    // scan auto-imports the xpub via onBarScanned and navigates back to Step2
    await waitForId('CreateButton');
    await element(by.id('CreateButton')).tap();
    await waitForText('OK');
    await tapIfTextPresent('OK');
    await waitForId('Multisig Vault');
    await element(by.id('Multisig Vault')).tap(); // go inside the wallet
    await waitForId('ReceiveButton');
    await element(by.id('ReceiveButton')).tap();

    await waitForLabel('bc1qmf06nt4jhvzz4387ak8fecs42k6jqygr2unumetfc7xkdup7ah9s8phlup');
    await goBack();

    await element(by.id('WalletDetails')).tap();
    await waitFor(element(by.text('Advanced')))
      .toBeVisible()
      .whileElement(by.id('WalletDetailsScroll'))
      .scroll(150, 'down');
    await element(by.text('Advanced')).tap();
    await waitFor(element(by.text('2 / 2 (native segwit)')))
      .toBeVisible()
      .whileElement(by.id('WalletDetailsScroll'))
      .scroll(100, 'down');

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('can import multisig setup from UR, and create tx, and sign on hw devices', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t6');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping', JSON.stringify('t6'), 'as it previously passed on Travis');
    }
    await device.clearKeychain();
    await device.launchApp({ delete: true, permissions: { camera: 'YES', notifications: 'YES' } }); // reinstalling the app just for any case to clean up app's storage
    await waitForId('WalletsList');
    await waitFor(element(by.id('CreateAWallet')))
      .toBeVisible()
      .whileElement(by.id('WalletsList'))
      .scroll(500, 'right'); // in case emu screen is small and it doesnt fit
    // going to Import Wallet screen and importing mnemonic
    await tapAndTapAgainIfElementIsNotVisible('CreateAWallet', 'ImportWallet');
    await element(by.id('ImportWallet')).tap();
    await element(by.id('ScanImport')).tap();

    const urs = [
      'UR:BYTES/1-3/LPADAXCFADRFCYFTCKECHSHDMWHKADRHCNCXFWJZKPIHHGHSJZJZIHJYCXGTKPJZJYINJKINIOCXJKIHJYKPJOCXIYINJZIHBKCNCXJYISINJKCXIYINJZIHCXIAJLJTJYHSINJTJKCXJLJTJZKKCXJOKPIDJZINIACXJEIHKKJKCXHSJTIECXINJKCXJKHSIYIHCXJYJLBKCNCXIEINJKJYJPINIDKPJYIHCXHSJNJLJTIOCXIAJLJKINIOJTIHJPJKBKCNBKGLHSJNIHFTCXGTKPJZJYINJKINIOCXHFHSKPJZJYBKGDJLJZINIAKKFTCLFMLUMD',
      'UR:BYTES/2-3/LPAOAXCFADRFCYFTCKECHSHDMWCXEYCXJLIYCXEYBKFYIHJPINKOHSJYINJLJTFTCXJNDLEEETDIDLDYDIDLDYDIDLEYDIBKFGJLJPJNHSJYFTCXGDEYHGGUFDBKBKFYEOEMFEFPFYETETFTCXHTJOKPIDEMEEINIMJOIYISFEGMGEGLIMISFXGRHDGMJKJOGHIEGSGEHFECIHJLFEJNGUGMHTIEFDJSFYKOJOESJEHFJYIEHFFEKKINHDJEEMJOHDKSGMIDIYHTKNGYKOJKFYFGJOIYFYFDFEFDHFJYHFJOKSEEFYKNESFYFLGOHGFLJTFWTDCLAY',
      'UR:BYTES/3-3/LPAXAXCFADRFCYFTCKECHSHDMWEYHDJEECKNFLECKPEEECGYGHGTJKHKGUEYKOIMJLISGLGYBKBKFWENETFPFGENFEEEFTCXHTJOKPIDEMEEKTESIEIYJLIHKPJPGRJPGRHDFEEOGUGDGMJOFGJSKPGSGDGHJEINFXKPGUKTFLKPISFYKNFWIOIDFEEEEYKTECGUISFWEYFGKSGTIMJNGEKKIMHTJOGUGEENHGISGSJYETKKEHGDIHFGFDGYFEGSFLIOJSEYFLJNJEJYKOINFGFYFDETKKFGHGHKGMHGIOEEKSGYINKTEOKOEOEOECBKBKVAZEGAZT',
    ];

    await waitFor(element(by.id('UrProgressBar'))).toBeNotVisible();

    try {
      await scanUrParts(urs);

      await waitForText('OK', 3 * 61000); // waiting for wallet import
      await element(by.text('OK')).tap();
    } finally {
      if (!(await restoreSynchronizationIfAnimatedQrClosed())) {
        console.warn('[detox] leaving sync disabled after multisig import: animated QR/scanner still open');
      }
    }
    // ok, wallet imported — left the UR / QR import UI

    // lets go inside wallet
    const expectedWalletLabel = 'Multisig Vault';
    await element(by.text(expectedWalletLabel)).tap();

    await waitForId('WalletBalance');
    if ((await extractTextFromElementById('WalletBalance')) === '0') {
      // This public fixture was fully spent on 2026-09-24. Keep its UR import
      // coverage, but creating a new transaction requires a live UTXO.
      console.warn('[detox] skipping multisig spend/sign assertions: the public test wallet has no spendable balance');
      process.env.CI && require('fs').writeFileSync(lockFile, '1');
      return;
    }

    // sending...

    await waitForId('SendButton');
    await element(by.id('SendButton')).tap();

    await waitForId('AddressInput');
    await element(by.id('AddressInput')).replaceText('bc1q063ctu6jhe5k4v8ka99qac8rcm2tzjjnuktyrl');
    await element(by.id('BitcoinAmountInput')).replaceText('0.00005');
    await element(by.id('BitcoinAmountInput')).tapReturnKey();
    await waitForKeyboardToClose();

    // setting fee rate:
    const feeRate = 3;
    await setCustomFeeRate(feeRate);

    await element(by.id('CreateTransactionButton')).tap();

    // Both vault keys are unsigned initially; select each row explicitly.
    await waitFor(element(by.id('ItemUnsigned')).atIndex(0))
      .toBeVisible()
      .withTimeout(33_000);
    await waitFor(element(by.id('ItemUnsigned')).atIndex(1))
      .toBeVisible()
      .withTimeout(33_000);
    await waitFor(element(by.id('ItemSigned')))
      .toBeNotVisible()
      .withTimeout(33_000); // not a single green checkmark

    await waitForId('ProvideSignature');
    await element(by.id('ProvideSignature')).tap();
    await waitFor(element(by.id('CosignedScanOrImportFile')))
      .toBeVisible()
      .whileElement(by.id('PsbtMultisigQRCodeScrollView'))
      .scroll(500, 'down'); // in case emu screen is small and it doesnt fit

    await tapAndTapAgainIfElementIsNotVisible('CosignedScanOrImportFile', 'ScanQrBackdoorButton');

    const ursSignedByPassport = [
      'UR:CRYPTO-PSBT/1-7/LPADATCFAACWCYTKONBWRDHDMSHKAACSJOJKIDJYZMADAEKIAOAEAEAEADRPTPTKQZZCHLWETSSPSPRLEHGYDALGOYBKZECLTNRHADJNGDWEENDISWKPAMHLPRAEAEAEAEAEZMZMZMZMAOLOBWAEAEAEAEAEAECMAEBBKBOTLPWFGMRNINIMPFYNWLGEBAVTVLSWTYPAGEGUJNBEAEAEAEAEAEAECPAECXMUJNYTGMWKKOSNSNAHLESWBGKSSOMHCEBZCMNTYKCKJNJNGOCWWTGSYTNBGOZSCFAEAEAEAEAEADAEZCHLADAOAEAEAEAEADADJSBWWKCLJKKN',
      'UR:CRYPTO-PSBT/2-7/LPAOATCFAACWCYTKONBWRDHDMSFEGUSKURLYTOISPKFHURYKOEOYGRGYCNWNADVYTNONDRMNAYLFWYTNHHGAPEAEAEAEAEAEZMZMZMZMADCADSAEAEAEAEAEAECPAECXEEESLTRDCFZSAACWBKLANDTTBEOXBWVYBALFYKRSIESWIYFXFGKSKKIAZEKGNDDIAAAEFDDYFEAOCLAETERHIAPRJTDYLAWMKOONLRSPRNYLCEJTIYUTOTCLRYVOGWKBLSRTIHDYCSHPSEEOAOCXHNKGAHVWISWKKGLUAODAVDKTMDHKHHKNGRPTNLCMIAKPHFHDJNLFCTIHDTFR',
      'UR:CRYPTO-PSBT/3-7/LPAXATCFAACWCYTKONBWRDHDMSLAGYIDGHTBFHADFLDYFYAOCXESBADSBSLPNEWFGRMKVEFYAEBWJPFPKGRYPYBYHEHNVEGYKEBSGSZMLEFWZMZMPTAOCXGLRHRKDPGDLFBGAXLYZTVTASWFGYKSLSOLRETOVETPDMCAPLHDOLPRENMSONOXSKADINGMCLAOPAKSGTGHBBBTBSFMLFURMDFXJYLTVTHECSWEMHMDKBYNYATTFYSGHLKIPFRTLUNECLAOTTSPGSPRPFWYCNRNMKYKVOKILNUYLEPKVECXDEIHVSWNTTGSGYVLEMUYJELADMNSCLAXSKSBIYTE',
      'UR:CRYPTO-PSBT/4-7/LPAAATCFAACWCYTKONBWRDHDMSPMPSPFHYIHGAROMWLEESGTCTPAMUKNCSSSMTBWTTOXHHTSMNAEJTNBZCMKDEUEBNGUPLAEAEAEAEADADDNCADSAEAEAEAEAEAECPAECXEEESLTRDCFZSAACWBKLANDTTBEOXBWVYBALFYKRSIESWIYFXFGKSKKIAZEKGNDDICPAOAXHEMTHSKITSMYGYHLYLCSKBBAMKZEKOWFFZSTIDNYDRDTDNYNIHTLTTVADKVADILTFLDYFYAOCXFHSKIOHPLARTBBWKTKJOJKVTTYKBLRBZDPEOYLDYMNOTJZKKKETKTPESBGASTL',
      'UR:CRYPTO-PSBT/5-7/LPAHATCFAACWCYTKONBWRDHDMSKEHLVYFYMTAOCXJLTIGLVACWIHSWCPWDDAMUJPEHVAHPCYPYLKDISAZEFNHSBWASLRJPBTETPDEMQDADADAHFLGMCLAXHEMTHSKITSMYGYHLYLCSKBBAMKZEKOWFFZSTIDNYDRDTDNYNIHTLTTVADKVADILTCLAXNDBZLDPMFXDMEOPTPSBGJNASSWFLGRDPWZLKEEDSEENLDTSNPKJSEMFZPAPAJKHPGMPLCPAMAXHEMTHSKITSMYGYHLYLCSKBBAMKZEKOWFFZSTIDNYDRDTDNYNIHTLTTVADKVADILTCERPPTMYYLWF',
      'UR:CRYPTO-PSBT/6-7/LPAMATCFAACWCYTKONBWRDHDMSLEYNVEDYAEAELAAEAEAELAAEAEAELAAOAEAELAAEAEAEAEAOAEAEAECPAMAXNDBZLDPMFXDMEOPTPSBGJNASSWFLGRDPWZLKEEDSEENLDTSNPKJSEMFZPAPAJKHPCETEKBPMLODYAEAELAAEAEAELAAEAEAELAAOAEAELAAEAEAEAEAOAEAEAEAEAEADADFLGMCLAOCKEOCAFLHHOTMWHDECOYVWUEAHWNSAWFAMMOCPGLBDSWPFGYNTSTCADKKPGOVTGRCLAXCSMYGWCMSGFWBTIENEOTRHHDFTVTLYTASNUYPLURMNPK',
      'UR:CRYPTO-PSBT/7-7/LPATATCFAACWCYTKONBWRDHDMSWZAMFSNLZSYLHGDKDWAYKBFYZTECGMPLCPAOAOCKEOCAFLHHOTMWHDECOYVWUEAHWNSAWFAMMOCPGLBDSWPFGYNTSTCADKKPGOVTGRCERPLEYNVEDYAEAELAAEAEAELAAEAEAELAAOAEAELAADAEAEAEAEAEAEAECPAOAXCSMYGWCMSGFWBTIENEOTRHHDFTVTLYTASNUYWZAMFSNLZSYLHGDKDWAYKBFYZTECCETEKBPMLODYAEAELAAEAEAELAAEAEAELAAOAEAELAADAEAEAEAEAEAEAEAEAEAEAEAEAEAEVTTNVLIN',
    ];

    // Keep sync disabled across animated QR cosign screens — re-enabling here
    // waits on pending layer animations and can hang the suite.
    try {
      await scanUrParts(ursSignedByPassport);
      await waitFor(element(by.id('ItemSigned')))
        .toBeVisible()
        .withTimeout(30_000);
      await waitForId('ProvideSignature');
      await element(by.id('ProvideSignature')).tap();
      // Wait for the cosign QR screen to mount before scrolling — with sync off
      // after UR scans, whileElement(...).scroll can race the navigation.
      await waitFor(element(by.id('PsbtMultisigQRCodeScrollView')))
        .toBeVisible()
        .withTimeout(30_000);
      await waitFor(element(by.id('CosignedScanOrImportFile')))
        .toBeVisible()
        .whileElement(by.id('PsbtMultisigQRCodeScrollView'))
        .scroll(500, 'down'); // in case emu screen is small and it doesnt fit
      await tapAndTapAgainIfElementIsNotVisible('CosignedScanOrImportFile', 'ScanQrBackdoorButton');

      const urSignedByPassportAndKeystone = [
        'UR:CRYPTO-PSBT/1-7/LPADATCFAALNCYHSGHLRKNHDOLHKAALSJOJKIDJYZMADAEKIAOAEAEAEADRPTPTKQZZCHLWETSSPSPRLEHGYDALGOYBKZECLTNRHADJNGDWEENDISWKPAMHLPRAEAEAEAEAEZMZMZMZMAOLOBWAEAEAEAEAEAECMAEBBKBOTLPWFGMRNINIMPFYNWLGEBAVTVLSWTYPAGEGUJNBEAEAEAEAEAEAECPAECXMUJNYTGMWKKOSNSNAHLESWBGKSSOMHCEBZCMNTYKCKJNJNGOCWWTGSYTNBGOZSCFAEAEAEAEAEADAEZCHLADAOAEAEAEAEADADJSBWFEGUSKURLYTOISPKFHURYKOEOYGRGYIHPKIDFP',
        'UR:CRYPTO-PSBT/2-7/LPAOATCFAALNCYHSGHLRKNHDOLCNWNADVYTNONDRMNAYLFWYTNHHGAPEAEAEAEAEAEZMZMZMZMADCADSAEAEAEAEAEAECPAECXEEESLTRDCFZSAACWBKLANDTTBEOXBWVYBALFYKRSIESWIYFXFGKSKKIAZEKGNDDIAAAEFDDYFEAOCLAETERHIAPRJTDYLAWMKOONLRSPRNYLCEJTIYUTOTCLRYVOGWKBLSRTIHDYCSHPSEEOAOCXHNKGAHVWISWKKGLUAODAVDKTMDHKHHKNGRPTNLCMIAKPHFHDJNLFLAGYIDGHTBFHADFLDYFYAOCXESBADSBSLPNEWFGRMKVEFYAEBWJPFPKGRYPYZEAXEEYT',
        'UR:CRYPTO-PSBT/3-7/LPAXATCFAALNCYHSGHLRKNHDOLBYHEHNVEGYKEBSGSZMLEFWZMZMPTAOCXGLRHRKDPGDLFBGAXLYZTVTASWFGYKSLSOLRETOVETPDMCAPLHDOLPRENMSONOXSKADINGMCLAOPAKSGTGHBBBTBSFMLFURMDFXJYLTVTHECSWEMHMDKBYNYATTFYSGHLKIPFRTLUNECLAOTTSPGSPRPFWYCNRNMKYKVOKILNUYLEPKVECXDEIHVSWNTTGSGYVLEMUYJELADMNSCLAXPMPSPFHYIHGAROMWLEESGTCTPAMUKNCSSSMTBWTTOXHHTSMNAEJTNBZCMKDEUEBNGUPLAEAEAEAEADADDNCADSAEAEMWUTLGGA',
        'UR:CRYPTO-PSBT/4-7/LPAAATCFAALNCYHSGHLRKNHDOLAEAEAEAECPAECXEEESLTRDCFZSAACWBKLANDTTBEOXBWVYBALFYKRSIESWIYFXFGKSKKIAZEKGNDDICPAOAXHEMTHSKITSMYGYHLYLCSKBBAMKZEKOWFFZSTIDNYDRDTDNYNIHTLTTVADKVADILTFLDYFYAOCXFHSKIOHPLARTBBWKTKJOJKVTTYKBLRBZDPEOYLDYMNOTJZKKKETKTPKEHLVYFYMTAOCXJLTIGLVACWIHSWCPWDDAMUJPEHVAHPCYPYLKDISAZEFNHSBWASLRJPBTETPDEMQDADCPAOAXNDBZLDPMFXDMEOPTPSBGJNASSWFLGRDPWZDKJYYTJK',
        'UR:CRYPTO-PSBT/5-7/LPAHATCFAALNCYHSGHLRKNHDOLLKEEDSEENLDTSNPKJSEMFZPAPAJKHPFLDYFYAOCXFTOLMHWSCYLPSEKNWDSOIMMOVOURJEBGOYBNLKLGPEYKSEWNADOEFSMUFHPRDMZTAOCXEHEEAAHPPSCFHPPTIDZMDLVORSWEZEKTDKQDFWRKLSGMHYYLBESBBZESRNKOPDATADADAHFLGMCLAXHEMTHSKITSMYGYHLYLCSKBBAMKZEKOWFFZSTIDNYDRDTDNYNIHTLTTVADKVADILTCLAXNDBZLDPMFXDMEOPTPSBGJNASSWFLGRDPWZLKEEDSEENLDTSNPKJSEMFZPAPAJKHPGMPLCPAMAXHEMTNNNEJEGD',
        'UR:CRYPTO-PSBT/6-7/LPAMATCFAALNCYHSGHLRKNHDOLHSKITSMYGYHLYLCSKBBAMKZEKOWFFZSTIDNYDRDTDNYNIHTLTTVADKVADILTCERPLEYNVEDYAEAELAAEAEAELAAEAEAELAAOAEAELAAEAEAEAEAOAEAEAECPAMAXNDBZLDPMFXDMEOPTPSBGJNASSWFLGRDPWZLKEEDSEENLDTSNPKJSEMFZPAPAJKHPCETEKBPMLODYAEAELAAEAEAELAAEAEAELAAOAEAELAAEAEAEAEAOAEAEAEAEAEADADFLGMCLAOCKEOCAFLHHOTMWHDECOYVWUEAHWNSAWFAMMOCPGLBDSWPFGYNTSTCADKKPGOVTGRCLAXCSLALDVELE',
        'UR:CRYPTO-PSBT/7-7/LPATATCFAALNCYHSGHLRKNHDOLMYGWCMSGFWBTIENEOTRHHDFTVTLYTASNUYWZAMFSNLZSYLHGDKDWAYKBFYZTECGMPLCPAOAOCKEOCAFLHHOTMWHDECOYVWUEAHWNSAWFAMMOCPGLBDSWPFGYNTSTCADKKPGOVTGRCERPLEYNVEDYAEAELAAEAEAELAAEAEAELAAOAEAELAADAEAEAEAEAEAEAECPAOAXCSMYGWCMSGFWBTIENEOTRHHDFTVTLYTASNUYWZAMFSNLZSYLHGDKDWAYKBFYZTECCETEKBPMLODYAEAELAAEAEAELAAEAEAELAAOAEAELAADAEAEAEAEAEAEAEAEAEAEAEAEWSEOCLBB',
      ];

      await scanUrParts(urSignedByPassportAndKeystone);
      await waitFor(element(by.id('ExportSignedPsbt')))
        .toBeVisible()
        .withTimeout(30_000);

      await element(by.id('PsbtMultisigConfirmButton')).tap();
    } finally {
      if (!(await restoreSynchronizationIfAnimatedQrClosed())) {
        console.warn('[detox] leaving sync disabled after UR cosign: animated QR/scanner still open');
      }
    }

    // created. verifying:
    await waitForId('TransactionValue');
    await expect(element(by.id('TransactionValue'))).toHaveText('0.00005');
    await element(by.id('TransactionDetailsButton')).tap();

    const txhex = await extractTextFromElementById('TxhexInput');

    const transaction = bitcoin.Transaction.fromHex(txhex);
    assert.ok(transaction.ins.length === 1);
    assert.strictEqual(transaction.outs.length, 2);
    assert.strictEqual(bitcoin.address.fromOutputScript(transaction.outs[0].script), 'bc1q063ctu6jhe5k4v8ka99qac8rcm2tzjjnuktyrl'); // to address
    assert.strictEqual(transaction.outs[0].value, 5000n);

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('multisig can co-sign transaction', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t_cosign_dialog');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) {
        return console.warn('skipping', JSON.stringify('t_cosign_dialog'), 'as it previously passed on Travis');
      }
    }
    if (!process.env.MNEMONICS_COBO) {
      console.error('process.env.MNEMONICS_COBO not set, skipped');
      return;
    }

    // 2-of-2 PSBT for the funded test wallet, signed only by the Keystone cosigner.
    // Pays 1000 sats to 13HaCAB4jf7FYSZexJxoczyDDnutzZigjS. The other cosigner is xpub-only.
    const keystoneSignedPsbt =
      'cHNidP8BAIACAAAAAbbYz7T9Xe3XyMi3MVEljaEK/iHauQFtUO02J8Z1Bl2yAAAAAAAAAACAAugDAAAAAAAAGXapFBkSnVPmMZuvGdugWb6tFm35Crj1iKzXIAAAAAAAACIAIJNt+VL0ds3NBYrGEnjJkBwVFp31Hm1tVRvwTPmgVfoZAAAAAAABAP1dAQIAAAAAAQFxE0VTxd+BzmiqP9/1oqFLUSPxAeHapSqOCILu2lxJrwAAAAAA/////wEdJgAAAAAAACIAIDQ5h7oZ+gQbCoCb0RCkE+EOgvW/ZMZmQ0Z4eWP+e5snBABIMEUCIQDTuWOybjCA63alhMi+9xxuZt2jIb3iT36DwGUwGFvBMwIgYHsF5Wj0e4sCJed3lVlcekupmRZjdVZYbYKAUWJU1j8BRzBEAiA5DiYPhZ/zS5jkRAATckF7vasRX2DkUXwPTP+KQv//qQIgTrm7LVCCEgOB/OAJ81F4g6a1zuTYLh2uWKayNpelpMUBaVIhArF4TVQUDQ8+gt+VQ3SH4F8Y7ZCVfvb40UTKXX2wwIufIQLRyEyysO4jvpj14n2G24qq5CAoZejx0UxR4zfba4AunCEDraywXmVJuJSKOU0fsZN6GMSWE9GkXNeOAG6g/Zgo3gxTrgAAAAABASsdJgAAAAAAACIAIDQ5h7oZ+gQbCoCb0RCkE+EOgvW/ZMZmQ0Z4eWP+e5snIgIDX5ZhfdePUV33GH4OmP5280DHYpoqKSv2ZdXR5iTmJ4dHMEQCIA1BQ6iOpikblzn+6Fpp9H+JpByZuypbK9r5fsamcxkMAiBc+M1UbTtfbdUdWj8yj0HJhP+Q2iVmesOF4D/K6Ly4hwEBBUdSIQNflmF9149RXfcYfg6Y/nbzQMdimiopK/Zl1dHmJOYnhyEDmxWJrUMuM6msEm0JxkdLLfKMNCY0mSnNqnE3QLGxc1tSriIGA1+WYX3Xj1Fd9xh+Dpj+dvNAx2KaKikr9mXV0eYk5ieHHLaK9uQwAACAAAAAgAAAAIACAACAAAAAAAIAAAAiBgObFYmtQy4zqawSbQnGR0st8ow0JjSZKc2qcTdAsbFzWxzTfq2IMAAAgAAAAIAAAACAAgAAgAAAAAACAAAAAAABAUdSIQIeMx1HXKOUWDWh5d4F8cLzBpIiTgvGsFGdxx0kdVXgSyEDGI9PFspCDWSfo7lYOuCB2c3b8gY9mfr3VyQsCH5E/DVSriICAh4zHUdco5RYNaHl3gXxwvMGkiJOC8awUZ3HHSR1VeBLHLaK9uQwAACAAAAAgAAAAIACAACAAQAAAAAAAAAiAgMYj08WykINZJ+juVg64IHZzdvyBj2Z+vdXJCwIfkT8NRzTfq2IMAAAgAAAAIAAAACAAgAAgAEAAAAAAAAAAA==';
    const keystoneCosigner = JSON.stringify({
      xfp: 'B68AF6E4',
      xpub: 'Zpub74w9dfoeurKrKXE3SPRpFquLPTkiCuSwGuhDzBgbE42w5ShB2FxMjmJyjZpSJ6WhLt8y1PeFHQELGgq2GmktviFDH8yFWYRWg4xQiw3v335',
      path: "m/48'/0'/0'/2'",
    });

    await device.clearKeychain();
    await device.launchApp({ delete: true, permissions: { camera: 'YES', notifications: 'YES' } });
    await waitForId('WalletsList');
    await assertSecretsHidden(); // scanCosigner types a seed into the scanner backdoor
    await waitFor(element(by.id('CreateAWallet')))
      .toBeVisible()
      .whileElement(by.id('WalletsList'))
      .scroll(500, 'right');

    await tapAndTapAgainIfElementIsNotVisible('CreateAWallet', 'ActivateVaultButton');
    await element(by.id('ActivateVaultButton')).tap();
    await element(by.id('Create')).tap();
    await element(by.id('VaultAdvancedCustomize')).tap();
    await element(by.id('DecreaseN')).tap();
    await goBack();
    await element(by.id('LetsStart')).tap();

    // Key 1: Cobo seed, so this device can co-sign. Key 2: Keystone xpub only.
    // Leave sync off until the scanner is gone. Turning it on while that modal or an
    // import alert is still up makes Create unhittable on iOS.
    const scanCosigner = async text => {
      await scanText(text, { restoreSynchronization: false });
      await waitForQrScannerClosed();
      if (device.getPlatform() === 'ios') {
        try {
          await element(by.text('OK')).tap();
        } catch (_) {}
        await device.enableSynchronization();
      }
    };

    await element(by.id('VaultCosignerImport1')).tap();
    await waitForId('ScanOrOpenFile');
    await element(by.id('ScanOrOpenFile')).tap();
    await scanCosigner(process.env.MNEMONICS_COBO);

    await waitForId('VaultCosignerImport2');
    await element(by.id('VaultCosignerImport2')).tap();
    await waitForId('ScanOrOpenFile');
    await element(by.id('ScanOrOpenFile')).tap();
    await scanCosigner(keystoneCosigner);

    await waitForId('CreateButton');
    await element(by.id('CreateButton')).tap();
    await waitForText('OK', 180_000);
    await tapIfTextPresent('OK');

    await waitForId('Multisig Vault');
    await element(by.id('Multisig Vault')).tap();
    await waitForId('SendButton');
    await element(by.id('SendButton')).tap();
    await waitForId('HeaderMenuButton');

    await tapHeaderMenuItem('Sign a transaction', {
      actionId: 'co_sign_transaction',
      restoreSynchronization: false,
    });
    // Restoring sync while the scanner is still closing hangs the iOS runner.
    await scanText(keystoneSignedPsbt, { restoreSynchronization: false });
    await waitForQrScannerClosed();
    if (device.getPlatform() === 'ios') {
      await device.enableSynchronization();
    }

    await waitFor(element(by.id('ItemSigned')).atIndex(0))
      .toBeVisible()
      .withTimeout(20_000);
    await waitFor(element(by.id('ItemSigned')).atIndex(1))
      .toBeVisible()
      .withTimeout(10_000);
    await expect(element(by.id('ItemUnsigned'))).not.toBeVisible();
    await waitForId('PsbtMultisigConfirmButton');
    await element(by.id('PsbtMultisigConfirmButton')).tap();

    await waitForId('TransactionValue');
    await expect(element(by.text('Send now'))).toBeVisible();
    await element(by.id('TransactionDetailsButton')).tap();
    await waitForId('TxhexInput');

    const txhex = await extractTextFromElementById('TxhexInput');
    const transaction = bitcoin.Transaction.fromHex(txhex);
    const paid = transaction.outs.find(output => {
      try {
        return bitcoin.address.fromOutputScript(output.script) === '13HaCAB4jf7FYSZexJxoczyDDnutzZigjS';
      } catch {
        return false;
      }
    });
    assert.ok(paid, 'broadcast-ready transaction is missing the destination output');
    assert.strictEqual(Number(paid.value), 1000);
    assert.ok(
      transaction.ins.every(input => input.witness.length >= 4),
      'transaction is not fully signed',
    );

    // Leave the Send now button alone.
    await goBack();
    await expect(element(by.text('Send now'))).toBeVisible();

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('can discover wallet account and import it', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t7');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping', JSON.stringify('t6'), 'as it previously passed on Travis');
    }
    await device.clearKeychain();
    await device.launchApp({ delete: true }); // reinstalling the app just for any case to clean up app's storage
    await waitForId('WalletsList');
    await waitFor(element(by.id('CreateAWallet')))
      .toBeVisible()
      .whileElement(by.id('WalletsList'))
      .scroll(500, 'right'); // in case emu screen is small and it doesnt fit
    // going to Import Wallet screen and importing mnemonic
    await tapAndTapAgainIfElementIsNotVisible('CreateAWallet', 'ScrollView');
    await waitFor(element(by.id('ImportWallet')))
      .toBeVisible()
      .whileElement(by.id('ScrollView'))
      .scroll(500, 'down'); // in case emu screen is small and it doesnt fit
    await element(by.id('ImportWallet')).tap();
    await element(by.id('MnemonicInput')).typeText('zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong');
    await tapIfTextPresent('Done');
    await element(by.id('HeaderMenuButton')).tap();
    // Detox does not wait for the iOS 26.4+ menu morph animation: poll instead of a one-shot expect (#9045).
    await waitFor(element(by.text('Search accounts')))
      .toBeVisible()
      .withTimeout(10000);
    await element(by.text('Passphrase')).tap();
    await element(by.id('DoImport')).tap();

    // cancel import and start over
    await waitFor(element(by.text('Cancel')))
      .toBeVisible()
      .withTimeout(10000);
    await element(by.text('Cancel')).tap();
    await element(by.id('DoImport')).tap();
    await waitFor(element(by.text('OK')))
      .toBeVisible()
      .withTimeout(10000);
    await element(by.text('OK')).tap();

    // wait for discovery to be completed
    await waitFor(element(by.text("m/84'/0'/0'")))
      .toBeVisible()
      .withTimeout(300 * 1000);
    await expect(element(by.text("m/44'/0'/0'"))).toBeVisible();
    await expect(element(by.id('Loading'))).not.toBeVisible();

    // open custom derivation path screen and import the wallet
    await element(by.id('CustomDerivationPathButton')).tap();
    await element(by.id('DerivationPathInput')).clearText();
    await element(by.id('DerivationPathInput')).typeText("m/44'/0'/0'\n");
    await waitForKeyboardToClose();
    await waitFor(element(by.text('Found'))) // wait for discovery to be completed
      .toExist()
      .withTimeout(300 * 1000);
    await element(by.text('Found')).tap();
    await element(by.id('ImportButton')).tap();
    await element(by.text('OK')).tap();

    // go to wallet and check derivation path
    await element(by.id('Imported HD Legacy (BIP44 P2PKH)')).tap();
    await element(by.id('WalletDetails')).tap();
    await waitFor(element(by.text('Advanced')))
      .toBeVisible()
      .whileElement(by.id('WalletDetailsScroll'))
      .scroll(150, 'down');
    await element(by.text('Advanced')).tap();
    await waitFor(element(by.text("m/44'/0'/0'")))
      .toBeVisible()
      .whileElement(by.id('WalletDetailsScroll'))
      .scroll(100, 'down');
    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('can create wallet, and use main screen SCAN button to scan address', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t8');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping', JSON.stringify('t8'), 'as it previously passed on Travis');
    }
    // QR parsing and wallet selection do not require a live custodial account.
    // Offline import prevents an unavailable public LNDHub from breaking routing coverage.
    await openElectrumSettings({ camera: 'YES' });
    await expectControlEnabled('ElectrumConnectionEnabledSwitch', true);
    if (await getSwitchValue('ElectrumConnectionEnabledSwitch')) {
      await element(by.id('ElectrumConnectionEnabledSwitch')).tap();
    } else if (
      await element(by.id('ElectrumStayOffline'))
        .getAttributes()
        .then(() => true)
        .catch(() => false)
    ) {
      await element(by.id('ElectrumStayOffline')).tap();
    }
    await waitForText('Offline Mode');
    await goBack();
    await goBack();
    await goBack();
    await waitForId('WalletsList');

    await helperCreateWallet();
    await tapAndTapAgainIfElementIsNotVisible('HomeScreenScanButton', 'ScanQrBackdoorButton');
    await scanText('bitcoin:bc1qzrtn3xwlunlrm0n0uu23lr00gmdx4lnlavdy75');
    await waitForId('AddressInput');
    await expect(element(by.id('AddressInput'))).toHaveText('bc1qzrtn3xwlunlrm0n0uu23lr00gmdx4lnlavdy75');

    // now, gona import second wallet (ln) and test bip21 with both onchain and offchain present

    await goBack();
    await waitForId('WalletsList');
    await waitFor(element(by.id('CreateAWallet')))
      .toBeVisible()
      .whileElement(by.id('WalletsList'))
      .scroll(500, 'right'); // in case emu screen is small and it doesnt fit
    // going to Import Wallet screen and importing mnemonic
    await tapAndTapAgainIfElementIsNotVisible('CreateAWallet', 'ImportWallet');
    await element(by.id('ImportWallet')).tap();
    await element(by.id('ScanImport')).tap();
    await scanText('lndhub://test-login:test-password@https://lndhub.invalid');
    await waitForText('OK', 30_000); // waiting for wallet import
    await element(by.text('OK')).tap();
    await waitForId('WalletsList');
    await waitForId('Imported Lightning');

    await tapAndTapAgainIfElementIsNotVisible('HomeScreenScanButton', 'ScanQrBackdoorButton');
    await scanText(
      'lightning:lnbc1p090vrqpp5yxpd5wjtln4r874a9grkpr772cs0uyn7ayva3ypleyut7z0a4rgsdpu235hqurfdcsx7an9wf6x7undv4h8ggpgw35hqurfdchx6eff9p6nzvfc8q5scqzpgxqyz5vqcy30v2txquuh06h6946pal4dlm4hyujqv8ec3cunetf46gfydpxswedv4sr2rlg8dwpcg3fq9gah3j42373w366e6yau37t30amp5zqqftd004',
    );
    await waitForId('AddressInput');
    await expect(element(by.id('AddressInput'))).toHaveText(
      'lnbc1p090vrqpp5yxpd5wjtln4r874a9grkpr772cs0uyn7ayva3ypleyut7z0a4rgsdpu235hqurfdcsx7an9wf6x7undv4h8ggpgw35hqurfdchx6eff9p6nzvfc8q5scqzpgxqyz5vqcy30v2txquuh06h6946pal4dlm4hyujqv8ec3cunetf46gfydpxswedv4sr2rlg8dwpcg3fq9gah3j42373w366e6yau37t30amp5zqqftd004',
    );

    // ok, time to test wallets selector
    if (device.getPlatform() === 'android') {
      await goBack();
    } else {
      // on ios we dont have close or back button on this screen, so just use pull to close
      await element(by.text('Send')).swipe('down', 'fast', 0.9);
    }
    await waitForId('WalletsList');
    await tapAndTapAgainIfElementIsNotVisible('HomeScreenScanButton', 'ScanQrBackdoorButton');
    await scanText(
      'bitcoin:1DamianM2k8WfNEeJmyqSe2YW1upB7UATx?amount=0.000001&lightning=lnbc1u1pwry044pp53xlmkghmzjzm3cljl6729cwwqz5hhnhevwfajpkln850n7clft4sdqlgfy4qv33ypmj7sj0f32rzvfqw3jhxaqcqzysxq97zvuq5zy8ge6q70prnvgwtade0g2k5h2r76ws7j2926xdjj2pjaq6q3r4awsxtm6k5prqcul73p3atveljkn6wxdkrcy69t6k5edhtc6q7lgpe4m5k4',
    );

    await waitForId('SelectWalletsList');
    await element(by.text('Imported Lightning')).tap();
    await waitForId('AddressInput');
    await expect(element(by.id('AddressInput'))).toHaveText(
      'lnbc1u1pwry044pp53xlmkghmzjzm3cljl6729cwwqz5hhnhevwfajpkln850n7clft4sdqlgfy4qv33ypmj7sj0f32rzvfqw3jhxaqcqzysxq97zvuq5zy8ge6q70prnvgwtade0g2k5h2r76ws7j2926xdjj2pjaq6q3r4awsxtm6k5prqcul73p3atveljkn6wxdkrcy69t6k5edhtc6q7lgpe4m5k4',
    ); // send screen, and ln invoice is prefilled!

    // now again, but chosing onchain

    if (device.getPlatform() === 'android') {
      await goBack();
    } else {
      // on ios we dont have close or back button on this screen, so just use pull to close
      await element(by.text('Send')).swipe('down', 'fast', 0.9);
    }
    await waitForId('WalletsList');
    await tapAndTapAgainIfElementIsNotVisible('HomeScreenScanButton', 'ScanQrBackdoorButton');
    await scanText(
      'bitcoin:1DamianM2k8WfNEeJmyqSe2YW1upB7UATx?amount=0.000001&lightning=lnbc1u1pwry044pp53xlmkghmzjzm3cljl6729cwwqz5hhnhevwfajpkln850n7clft4sdqlgfy4qv33ypmj7sj0f32rzvfqw3jhxaqcqzysxq97zvuq5zy8ge6q70prnvgwtade0g2k5h2r76ws7j2926xdjj2pjaq6q3r4awsxtm6k5prqcul73p3atveljkn6wxdkrcy69t6k5edhtc6q7lgpe4m5k4',
    );

    await waitForId('SelectWalletsList');
    await element(by.text('cr34t3d')).tap();
    await waitForId('AddressInput');
    await expect(element(by.id('AddressInput'))).toHaveText('1DamianM2k8WfNEeJmyqSe2YW1upB7UATx'); // send screen, and ONCHAIN invoice is prefilled!
    await expect(element(by.id('BitcoinAmountInput'))).toHaveText('0.000001');

    // let's test Azteco voucher scanning now, while we have a wallet
    await goBack();
    await waitForId('WalletsList');
    await tapAndTapAgainIfElementIsNotVisible('HomeScreenScanButton', 'ScanQrBackdoorButton');
    await scanText('https://azte.co/redeem?code=1111222233334444');
    await waitForId('AztecoCode');
    await expect(element(by.id('AztecoCode'))).toBeVisible();

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('can create wallet and delete wallet', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t9');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping', JSON.stringify('t8'), 'as it previously passed on Travis');
    }
    await device.clearKeychain();
    await device.launchApp({ delete: true }); // reinstalling the app just for any case to clean up app's storage
    await waitForId('WalletsList');
    await helperCreateWallet();
    // nop
    await helperDeleteWallet('cr34t3d');
    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('can provide dice entropy, undo rolls, mix it with system RNG and see provided bytes on Add Wallet screen', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t_entropy');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile))
        return console.warn('skipping', JSON.stringify('t_entropy'), 'as it previously passed on Travis');
    }
    await device.clearKeychain();
    await device.launchApp({ delete: true });
    await waitForId('WalletsList');

    // open Add Wallet screen
    await waitFor(element(by.id('CreateAWallet')))
      .toBeVisible()
      .whileElement(by.id('WalletsList'))
      .scroll(500, 'right');
    await assertSecretsHidden(); // the backup screen later shows the new phrase; the marker is on the wallets list
    await element(by.id('CreateAWallet')).tap();
    await waitForId('WalletNameInput');
    await element(by.id('WalletNameInput')).replaceText('entropy1');
    await waitForId('ActivateBitcoinButton');
    await element(by.id('ActivateBitcoinButton')).tap();

    // header menu -> Provide entropy via dice rolls -> 12 words
    await tapHeaderMenuItem('Provide entropy via dice rolls');
    await element(by.text('12 words')).tap();

    // BIP39: each seed word encodes 11 bits, so two leading "abandon" words require the first 22 bits
    // of entropy to be zero. We provide 28 zero bits using the zero-value input of every tab: coin
    // heads = 1 zero bit, d6 "1" = 2 zero bits, d20 "1" = 4 zero bits. 28 is NOT a multiple of 8, so
    // convertToBuffer trims the surplus 4 bits down to 3 whole bytes — this exercises the excess-bit
    // trimming path. All bits are zero, so the seed still starts "abandon abandon".

    // d6 tab is active by default; switch to the coin tab
    await waitForId('Tab0');
    await element(by.id('Tab0')).tap();
    await waitForId('CoinFlip0');
    for (let i = 0; i < 4; i++) {
      await element(by.id('CoinFlip0')).tap();
    }
    assert.ok((await extractTextFromElementById('EntropyCounter')).includes(' 4 of 128 bits'));

    // undo removes the last flip
    await element(by.id('UndoEntropy')).tap();
    assert.ok((await extractTextFromElementById('EntropyCounter')).includes(' 3 of 128 bits'));
    await element(by.id('CoinFlip0')).tap(); // back to 4 zero bits

    // d6 tab: 6 rolls of "1" = 12 more zero bits
    await element(by.id('Tab1')).tap();
    await waitForId('Dice6Roll1');
    for (let i = 0; i < 6; i++) {
      await element(by.id('Dice6Roll1')).tap();
    }
    assert.ok((await extractTextFromElementById('EntropyCounter')).includes('16 of 128 bits'));

    // d20 tab: 2 rolls of "1" = 8 more zero bits -> 24 zero bits total
    await element(by.id('Tab2')).tap();
    await waitForId('Dice20Roll1');
    await element(by.id('Dice20Roll1')).tap();
    await element(by.id('Dice20Roll1')).tap();
    assert.ok((await extractTextFromElementById('EntropyCounter')).includes('24 of 128 bits'));

    // one more d20 "1" = 4 more zero bits -> 28 bits total, NOT a multiple of 8
    await element(by.id('Dice20Roll1')).tap();
    assert.ok((await extractTextFromElementById('EntropyCounter')).includes('28 of 128 bits'));

    // save: 28 provided bits trim to 3 whole bytes (24 bits); remaining 13 bytes come from the system RNG
    await element(by.id('SaveEntropy')).tap();
    await waitFor(
      element(
        by.text('24 bits or 3 bytes of generated entropy. Remaining 13 bytes will be obtained from the System random number generator.'),
      ),
    )
      .toExist()
      .withTimeout(10000);
    await dismissAlertByText('OK');

    // back on Add Wallet: indicator shows only the trimmed whole-byte count, not the padded total
    await waitForId('EntropyMixedIndicator');
    await waitForText('3 bytes of provided entropy will be mixed into your new wallet.');

    // create the wallet; iOS 26 liquid glass sync workaround, same as helperCreateWallet
    const isIOS = device.getPlatform() === 'ios';
    if (isIOS) {
      await device.disableSynchronization();
    }
    try {
      await element(by.id('Create')).tap();
      try {
        await waitFor(element(by.id('PleaseBackupScrollView')))
          .toBeVisible()
          .withTimeout(15000);
      } catch (_) {
        await element(by.id('Create')).tap();
        await waitFor(element(by.id('PleaseBackupScrollView')))
          .toBeVisible()
          .withTimeout(15000);
      }

      // 24 leading zero bits cover the first 22 bits of the seed entropy -> seed starts with "abandon abandon"
      const seed = await extractTextFromElementById('Secret');
      const words = seed.split(' ');
      assert.strictEqual(words.length, 12);
      assert.strictEqual(words[0], 'abandon');
      assert.strictEqual(words[1], 'abandon');

      await waitFor(element(by.id('PleasebackupOk')))
        .toBeVisible()
        .whileElement(by.id('PleaseBackupScrollView'))
        .scroll(500, 'down');
      await element(by.id('PleasebackupOk')).tap();
      await waitForId('WalletsList');
    } finally {
      if (isIOS) {
        await device.enableSynchronization();
      }
    }
    await expect(element(by.id('WalletsList'))).toBeVisible();

    await helperDeleteWallet('entropy1');
    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('can create 2of3 multisig vault with generated keys, manage cosigners and export coordination setup; forgetting seed/restoring seed does not change receive address', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t10');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping', JSON.stringify('t10'), 'as it previously passed on Travis');
    }
    await device.clearKeychain();
    await device.launchApp({ delete: true, permissions: { camera: 'YES', notifications: 'YES' } });
    await waitForId('WalletsList');
    await waitFor(element(by.id('CreateAWallet')))
      .toBeVisible()
      .whileElement(by.id('WalletsList'))
      .scroll(500, 'right');

    // navigate to vault creation (default 2-of-3 native segwit)
    await element(by.id('CreateAWallet')).tap();
    await waitForId('ActivateVaultButton');
    await element(by.id('ActivateVaultButton')).tap();
    await element(by.id('Create')).tap();
    // skip advanced settings, use defaults (2-of-3, native segwit)
    await element(by.id('LetsStart')).tap();

    // key 1 - generate new
    await waitForId('VaultKeyGenerate');
    await element(by.id('VaultKeyGenerate')).tap();
    await waitForId('VaultKeyDone');
    await element(by.id('VaultKeyDone')).tap();

    // key 2 - generate new
    await waitForId('VaultKeyGenerate');
    await element(by.id('VaultKeyGenerate')).tap();
    await waitForId('VaultKeyDone');
    await element(by.id('VaultKeyDone')).tap();

    // key 3 - import seed via scan
    await waitForId('VaultCosignerImport3');
    await element(by.id('VaultCosignerImport3')).tap();
    await waitForId('ScanOrOpenFile');
    await element(by.id('ScanOrOpenFile')).tap();
    await scanText('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');

    // create vault
    await waitForId('CreateButton');
    await element(by.id('CreateButton')).tap();
    await waitForText('OK', 3 * 61000);
    await tapIfTextPresent('OK');

    // navigate into wallet
    await waitForId('Multisig Vault');
    await element(by.id('Multisig Vault')).tap();
    await waitForId('ReceiveButton');

    // verify wallet details
    await element(by.id('WalletDetails')).tap();
    await waitFor(element(by.text('Advanced')))
      .toBeVisible()
      .whileElement(by.id('WalletDetailsScroll'))
      .scroll(150, 'down');
    await element(by.text('Advanced')).tap();
    await waitFor(element(by.text('2 / 3 (native segwit)')))
      .toBeVisible()
      .whileElement(by.id('WalletDetailsScroll'))
      .scroll(100, 'down');

    // test Export Coordination Setup, it has animated qrcode, that uses setInterval, so we need to disable synchronization
    await waitFor(element(by.id('MultisigCoordinationSetup')))
      .toBeVisible()
      .whileElement(by.id('WalletDetailsScroll'))
      .scroll(150, 'down');
    // Tap high in the row: full-width list hitboxes near the bottom edge can extend into the system nav bar on Android.
    await element(by.id('MultisigCoordinationSetup')).tap({ x: 120, y: 18 });
    await device.disableSynchronization();
    await waitForId('ExportMultisigCoordinationSetupView');
    await element(by.id('NavigationCloseButton')).atIndex(0).tap();
    await device.enableSynchronization();

    // go to receive screen and capture current receive address
    await goBack();
    await waitForId('ReceiveButton');
    await element(by.id('ReceiveButton')).tap();
    await waitForId('AddressValue');
    const vaultReceiveAddress = await extractTextFromElementById('AddressValue');
    assert.ok(vaultReceiveAddress && vaultReceiveAddress.length > 20);
    await goBack();
    await waitForId('ReceiveButton');
    await element(by.id('WalletDetails')).tap();
    await waitFor(element(by.id('WalletDetailsScroll')))
      .toBeVisible()
      .withTimeout(20000);

    console.log('vaultReceiveAddress', vaultReceiveAddress);

    // test View/Edit Cosigners
    await waitFor(element(by.id('ViewEditCosigners')))
      .toBeVisible()
      .whileElement(by.id('WalletDetailsScroll'))
      .scroll(100, 'down');
    // Extra scroll moves the full-width row up so its hitbox no longer overlaps the Android system nav bar.
    await element(by.id('WalletDetailsScroll')).scroll(200, 'down');
    await element(by.id('ViewEditCosigners')).tap();
    // The key number is a separate pill, so the title is matched by its accessibility label, not by one text node
    await waitFor(element(by.label('Vault Key 1')))
      .toBeVisible()
      .withTimeout(33000);
    await expect(element(by.label('Vault Key 2'))).toBeVisible();
    await waitFor(element(by.label('Vault Key 3')))
      .toBeVisible()
      .whileElement(by.id('ViewEditMultisigCosignersFlatList'))
      .scroll(100, 'down');

    // forget seed for cosigner 3 (replaces seed with xpub)
    await waitFor(element(by.id('VaultCosignerForgetSeed3')))
      .toBeVisible()
      .whileElement(by.id('ViewEditMultisigCosignersFlatList'))
      .scroll(100, 'down');
    await element(by.id('VaultCosignerForgetSeed3')).tap();
    // after forget, "I have mnemonics" button should appear for this cosigner
    await waitFor(element(by.id('VaultCosignerImportMnemonics3')))
      .toBeVisible()
      .whileElement(by.id('ViewEditMultisigCosignersFlatList'))
      .scroll(100, 'down');

    // save changes
    await waitFor(element(by.id('VaultCosignersSave')))
      .toBeVisible()
      .withTimeout(33000);
    await element(by.id('VaultCosignersSave')).tap();
    await waitForId('WalletsList');

    // verify receive address remains unchanged after forgetting cosigner 3 seed
    await waitForId('Multisig Vault');
    await element(by.id('Multisig Vault')).tap();
    await waitForId('ReceiveButton');
    await element(by.id('ReceiveButton')).tap();
    await element(by.text('Yes, I have.')).tap();
    await waitForId('AddressValue');
    const vaultReceiveAddressAfterCosignerSave = await extractTextFromElementById('AddressValue');
    assert.strictEqual(vaultReceiveAddressAfterCosignerSave, vaultReceiveAddress);

    // go back to manage keys, restore seed for cosigner 3, and save
    await goBack();
    await waitForId('ReceiveButton');
    await element(by.id('WalletDetails')).tap();
    await waitFor(element(by.id('WalletDetailsScroll')))
      .toBeVisible()
      .withTimeout(20000);
    await waitFor(element(by.id('ViewEditCosigners')))
      .toBeVisible()
      .whileElement(by.id('WalletDetailsScroll'))
      .scroll(100, 'down');
    // Extra scroll moves the full-width row up so its hitbox no longer overlaps the Android system nav bar.
    await element(by.id('WalletDetailsScroll')).scroll(200, 'down');
    await element(by.id('ViewEditCosigners')).tap();
    await waitFor(element(by.id('VaultCosignerImportMnemonics3')))
      .toBeVisible()
      .whileElement(by.id('ViewEditMultisigCosignersFlatList'))
      .scroll(100, 'down');
    await element(by.id('VaultCosignerImportMnemonics3')).tap();
    await waitForId('MnemonicInputSheet');
    await element(by.id('MnemonicInputSheet')).replaceText(
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
    );
    await element(by.id('DoImportKeyButton')).tap();
    await waitFor(element(by.id('VaultCosignersSave')))
      .toBeVisible()
      .withTimeout(33000);
    await element(by.id('VaultCosignersSave')).tap();
    await waitForId('WalletsList');

    // verify receive address remains unchanged after restoring cosigner 3 seed
    await waitForId('Multisig Vault');
    await element(by.id('Multisig Vault')).tap();
    await waitForId('ReceiveButton');
    await element(by.id('ReceiveButton')).tap();
    await element(by.text('Yes, I have.')).tap();
    await waitForId('AddressValue');
    const vaultReceiveAddressAfterCosignerRestore = await extractTextFromElementById('AddressValue');
    assert.strictEqual(vaultReceiveAddressAfterCosignerRestore, vaultReceiveAddress);

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('can create wrapped segwit 2of2 vault via advanced settings', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t11');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping', JSON.stringify('t11'), ' as it previously passed on Travis');
    }
    await device.clearKeychain();
    await device.launchApp({ delete: true, permissions: { camera: 'YES', notifications: 'YES' } });
    await waitForId('WalletsList');
    await waitFor(element(by.id('CreateAWallet')))
      .toBeVisible()
      .whileElement(by.id('WalletsList'))
      .scroll(500, 'right');

    // navigate to vault creation
    await element(by.id('CreateAWallet')).tap();
    await waitForId('ActivateVaultButton');
    await element(by.id('ActivateVaultButton')).tap();
    await element(by.id('Create')).tap();

    // open advanced settings: change to wrapped segwit, 2-of-2
    await element(by.id('VaultAdvancedCustomize')).tap();
    await element(by.id('DecreaseN')).tap(); // 3 → 2
    await element(by.text('Wallet Type')).tap();
    await element(by.text('Best compatibility (p2sh-p2wsh)')).tap();
    await goBack();

    await element(by.id('LetsStart')).tap();

    // key 1 - import seed
    await element(by.id('VaultCosignerImport1')).tap();
    await waitForId('ScanOrOpenFile');
    await element(by.id('ScanOrOpenFile')).tap();
    await scanText('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');

    // key 2 - import seed
    await waitForId('VaultCosignerImport2');
    await element(by.id('VaultCosignerImport2')).tap();
    await waitForId('ScanOrOpenFile');
    await element(by.id('ScanOrOpenFile')).tap();
    await scanText('zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong');

    // create vault
    await waitForId('CreateButton');
    await element(by.id('CreateButton')).tap();
    await waitForText('OK', 3 * 61000);
    await tapIfTextPresent('OK');

    // navigate into wallet and verify format
    await waitForId('Multisig Vault');
    await element(by.id('Multisig Vault')).tap();
    await waitForId('ReceiveButton');
    await element(by.id('WalletDetails')).tap();
    await waitFor(element(by.text('Advanced')))
      .toBeVisible()
      .whileElement(by.id('WalletDetailsScroll'))
      .scroll(150, 'down');
    await element(by.text('Advanced')).tap();
    await waitFor(element(by.text('2 / 2 (wrapped segwit)')))
      .toBeVisible()
      .whileElement(by.id('WalletDetailsScroll'))
      .scroll(100, 'down');

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });
});
