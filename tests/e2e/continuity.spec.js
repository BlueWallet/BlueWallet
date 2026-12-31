import { element, waitFor } from 'detox';
import { goBack, sleep, waitForId, waitForSwitchValue } from './helperz';

// These activities contain test data only. Detox simulates delivery to the app;
// it does not exercise Apple's device discovery or Handoff transport.
const receiveActivity = {
  activityType: 'io.bluewallet.bluewallet.receiveonchain',
  userInfo: {
    address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
    customAmount: '0.001',
    customLabel: 'Continuity test',
    customUnit: 'BTC',
    bip21encoded: 'bitcoin:bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4?amount=0.001&label=Continuity%20test',
  },
};
const xpubActivity = {
  activityType: 'io.bluewallet.bluewallet.xpub',
  userInfo: {
    xpub: 'xpub6CDgeTHt97zmW24XoYdjH9PVFMUj6qcYAe9SZXMKRKJbvTNeZhutNkQqajLyZrQ9DCqdnGenKhBD6UTrT1nHnoLCfFHkdeX8hDsZx1je6b2',
    masterFingerprint: 'deadbeef',
    derivationPath: "m/84'/0'/0'",
    scriptType: 'p2wpkh',
  },
};

async function setHandoff(enabled) {
  await waitForId('WalletsList');
  await element(by.id('SettingsButton')).tap();
  await waitForId('GeneralSettings');
  await element(by.id('GeneralSettings')).tap();
  await waitForId('ContinuitySwitch');
  await expect(element(by.id('ContinuityLearnMore'))).toBeVisible();
  try {
    await expect(element(by.id('ContinuitySwitch'))).toHaveToggleValue(enabled);
  } catch (_) {
    await element(by.id('ContinuitySwitch')).tap();
    await waitForSwitchValue('ContinuitySwitch', enabled);
  }
  await goBack();
  await waitForId('SettingsRoot');
  await goBack();
  await waitForId('WalletsList');
}

describe('iOS Handoff', () => {
  beforeAll(async () => {
    if (device.getPlatform() !== 'ios') return;
    await device.clearKeychain();
    await device.launchApp({ delete: true });
    await waitForId('WalletsList');
    await setHandoff(true);
  });

  it('restores a receive request while running', async () => {
    if (device.getPlatform() !== 'ios') return;
    await device.sendUserActivity(receiveActivity);
    await waitForId('ReceiveDetailsScrollView');
    await waitFor(element(by.id('BitcoinAmountText')))
      .toHaveText('0.001 BTC')
      .withTimeout(15000);
    await expect(element(by.id('CustomAmountDescriptionText'))).toHaveText('Continuity test');
    await waitForId('ImportViewedWallet');
    await sleep(2500);
    await element(by.id('ImportViewedWallet')).tap();
    await waitForId('MnemonicInput');
    await expect(element(by.id('MnemonicInput'))).toHaveText(receiveActivity.userInfo.address);
    await goBack();
    await goBack();
  });

  it('restores a receive request on a cold launch', async () => {
    if (device.getPlatform() !== 'ios') return;
    await device.launchApp({
      newInstance: true,
      userActivity: receiveActivity,
    });
    // iOS liquid-glass transitions can keep the main queue busy after a cold launch.
    await device.disableSynchronization();
    try {
      await waitForId('ReceiveDetailsScrollView');
      await waitFor(element(by.id('BitcoinAmountText')))
        .toHaveText('0.001 BTC')
        .withTimeout(15000);
      await expect(element(by.id('CustomAmountDescriptionText'))).toHaveText('Continuity test');
      await goBack();
    } finally {
      await device.enableSynchronization();
    }
  });

  it('opens the public-key screen from an activity', async () => {
    if (device.getPlatform() !== 'ios') return;
    await device.sendUserActivity(xpubActivity);
    await waitForId('WalletXpubScreen');
    await waitForId('ImportViewedWallet');
    await sleep(2500);
    await element(by.id('ImportViewedWallet')).tap();
    await waitForId('MnemonicInput');
    await expect(element(by.id('MnemonicInput'))).toHaveText(`wpkh([deadbeef/84'/0'/0']${xpubActivity.userInfo.xpub})`);
    await goBack();
    await goBack();
  });

  it('ignores malformed activities and activities received while Handoff is off', async () => {
    if (device.getPlatform() !== 'ios') return;
    await device.sendUserActivity({ ...xpubActivity, userInfo: {} });
    await sleep(1000);
    await expect(element(by.id('WalletXpubScreen'))).not.toExist();
    await setHandoff(false);
    await device.sendUserActivity(xpubActivity);
    await sleep(1000);
    await expect(element(by.id('WalletXpubScreen'))).not.toExist();
    await expect(element(by.id('WalletsList'))).toBeVisible();
  });
});

describe('Android continuity compatibility', () => {
  it('starts the app and opens settings on supported Android versions', async () => {
    if (device.getPlatform() !== 'android') return;
    await device.launchApp({ newInstance: true });
    await waitForId('WalletsList');
    await element(by.id('SettingsButton')).tap();
    await element(by.id('GeneralSettings')).tap();
    await waitForId('GeneralSettingsScreen');
    await waitForId('ClipboardSwitch');
  });
});
// Detox injects a test NSUserActivity; this does not exercise cross-device transport.
it('restores an address request and explains how to enable Electrum', async () => {
  if (device.getPlatform() !== 'ios') return;
  await device.clearKeychain();
  await device.launchApp({ delete: true });
  await waitForId('WalletsList');
  await element(by.id('SettingsButton')).tap();
  await waitForId('GeneralSettings');
  await element(by.id('GeneralSettings')).tap();
  await waitForId('ContinuitySwitch');
  try {
    await expect(element(by.id('ContinuitySwitch'))).toHaveToggleValue(true);
  } catch (_) {
    await element(by.id('ContinuitySwitch')).tap();
    await waitForSwitchValue('ContinuitySwitch', true);
  }
  await goBack();
  await waitForId('NetworkSettings');
  await element(by.id('NetworkSettings')).tap();
  await waitForId('ElectrumSettings');
  await element(by.id('ElectrumSettings')).tap();
  await waitForId('ElectrumConnectionEnabledSwitch');
  try {
    await expect(element(by.id('ElectrumConnectionEnabledSwitch'))).toHaveToggleValue(true);
  } catch (_) {
    await element(by.id('ElectrumConnectionEnabledSwitch')).tap();
    await waitForSwitchValue('ElectrumConnectionEnabledSwitch', true);
  }
  await goBack();
  await goBack();
  await goBack();
  await waitForId('WalletsList');
  await device.sendUserActivity({
    activityType: 'io.bluewallet.bluewallet.receiveonchain',
    userInfo: {
      address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
      customAmount: '0.001',
      customLabel: 'Continuity test',
      customUnit: 'BTC',
      bip21encoded: 'bitcoin:bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4?amount=0.001&label=Continuity%20test',
    },
  });
  await device.disableSynchronization();
  try {
    await waitForId('ReceiveDetailsScrollView');
    await waitFor(element(by.text('Turn off Electrum Offline Mode to load current transaction information on this device.')))
      .toBeVisible()
      .withTimeout(15000);
    await sleep(3000);
    await element(by.text('Cancel')).tap();
    await waitForId('WalletsList');
    await device.sendUserActivity({
      activityType: 'io.bluewallet.bluewallet.receiveonchain',
      userInfo: { address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', view: 'addressHistory' },
    });
    await waitForId('AddressHistoryScreen');
    await waitFor(element(by.text('Turn off Electrum Offline Mode to load this address’s transaction history.')))
      .toBeVisible()
      .withTimeout(15000);
    await sleep(3000);
    await element(by.text('Enable Electrum')).tap();
    await waitFor(element(by.text('Turn off Electrum Offline Mode to load this address’s transaction history.')))
      .not.toExist()
      .withTimeout(15000);
    await sleep(3000);
  } finally {
    await device.enableSynchronization();
  }
});
