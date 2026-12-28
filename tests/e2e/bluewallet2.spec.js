import assert from 'assert';
import * as bitcoin from 'bitcoinjs-lib';
import { system } from 'detox';

import { uint8ArrayToHex } from '../../blue_modules/uint8array-extras';
import {
  assertSecretsHidden,
  countElements,
  dismissAlertByText,
  extractTextFromElementById,
  getSwitchValue,
  goBack,
  hashIt,
  helperImportWallet,
  scanText,
  setCustomFeeRate,
  sleep,
  tapAndTapAgainIfElementIsNotVisible,
  tapAndTapAgainIfTextIsNotVisible,
  tapHeaderMenuItem,
  tapIfTextPresent,
  typeTextIntoAlertInput,
  waitForId,
  waitForKeyboardToClose,
  waitForSwitchValue,
  waitForText,
} from './helperz';

// if loglevel is set to `error`, this kind of logging will still get through
console.warn = console.log = (...args) => {
  let output = '';
  args.map(arg => (output += String(arg)));

  process.stdout.write('\n\t\t' + output + '\n');
};

/**
 * in this suite each test requires that there is one specific wallet present, thus, we import it
 * before anything else.
 * we dont clean it up as we expect other test suites to do clean install of the app
 */
beforeAll(async () => {
  // return;
  if (!process.env.HD_MNEMONIC_BIP84) {
    console.error('process.env.HD_MNEMONIC_BIP84 not set, skipped');
    return;
  }
  // reinstalling the app just for any case to clean up app's storage
  await device.clearKeychain();
  await device.launchApp({
    delete: true,
    permissions: { notifications: 'YES', camera: 'YES' },
  });

  console.log('before all - importing bip84...');
  await helperImportWallet(process.env.HD_MNEMONIC_BIP84, 'HDsegwitBech32', 'Imported HD SegWit (BIP84 Bech32 Native)', '0.00105526');
  console.log('...imported!');
  await goBack();
  // wait for transactions to be loaded
  try {
    await waitFor(element(by.id('NoTransactionsMessage')))
      .not.toExist()
      .withTimeout(15_000);
    await sleep(1000);
  } catch (_) {}
}, 1200_000);

describe('BlueWallet UI Tests - import BIP84 wallet', () => {
  it('can create a transaction; can scanQR with bip21; can switch units', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t21');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping', JSON.stringify('t21'), 'as it previously passed on Travis');
    }
    if (!process.env.HD_MNEMONIC_BIP84) {
      console.error('process.env.HD_MNEMONIC_BIP84 not set, skipped');
      return;
    }

    await device.launchApp({ newInstance: true });

    // go inside the wallet
    await waitForText('Imported HD SegWit (BIP84 Bech32 Native)');
    await element(by.text('Imported HD SegWit (BIP84 Bech32 Native)')).tap();

    // lets create real transaction:
    await waitForId('SendButton');
    await element(by.id('SendButton')).tap();
    await element(by.id('AddressInput')).replaceText('bc1q063ctu6jhe5k4v8ka99qac8rcm2tzjjnuktyrl');
    await element(by.id('BitcoinAmountInput')).replaceText('0.0001\n');
    await waitForKeyboardToClose();

    // setting fee rate:
    const feeRate = 2;
    await setCustomFeeRate(feeRate);
    await element(by.id('CreateTransactionButton')).tap();

    // created. verifying:
    await waitForId('TransactionValue');
    await expect(element(by.id('TransactionValue'))).toHaveText('0.0001');
    const transactionFee = await extractTextFromElementById('TransactionFee');
    assert.ok(transactionFee.startsWith('Fee: 0.00000292 BTC'), 'Unexpected tx fee: ' + transactionFee);
    await element(by.id('TransactionDetailsButton')).tap();

    let txhex = await extractTextFromElementById('TxhexInput');

    let transaction = bitcoin.Transaction.fromHex(txhex);
    assert.ok(transaction.ins.length === 1 || transaction.ins.length === 2); // depending on current fees gona use either 1 or 2 inputs
    assert.strictEqual(transaction.outs.length, 2);
    assert.strictEqual(bitcoin.address.fromOutputScript(transaction.outs[0].script), 'bc1q063ctu6jhe5k4v8ka99qac8rcm2tzjjnuktyrl'); // to address
    assert.strictEqual(transaction.outs[0].value, 10000n);

    // checking fee rate:
    const totalIns = 69909; // we hardcode it since we know it in advance
    const totalOuts = transaction.outs.map(el => Number(el.value)).reduce((a, b) => a + b, 0);
    const tx = bitcoin.Transaction.fromHex(txhex);
    assert.strictEqual(Math.round((totalIns - totalOuts) / tx.virtualSize()), feeRate);
    assert.strictEqual(transactionFee.split(' ')[1] * 100000000, totalIns - totalOuts);

    // now, testing scanQR with bip21:
    await goBack();
    await goBack();
    await element(by.id('changeAmountUnitButton')).tap(); // switched to SATS
    await element(by.id('BlueAddressInputScanQrButton')).tap();

    await scanText('bitcoin:bc1qnapskphjnwzw2w3dk4anpxntunc77v6qrua0f7?amount=0.00015&pj=https://btc.donate.kukks.org/BTC/pj');

    await element(by.id('CreateTransactionButton')).tap();
    // created. verifying:
    await waitForId('TransactionValue');
    await waitForId('PayjoinSwitch');
    await element(by.id('TransactionDetailsButton')).tap();
    txhex = await extractTextFromElementById('TxhexInput');
    transaction = bitcoin.Transaction.fromHex(txhex);
    assert.strictEqual(bitcoin.address.fromOutputScript(transaction.outs[0].script), 'bc1qnapskphjnwzw2w3dk4anpxntunc77v6qrua0f7');
    assert.strictEqual(transaction.outs[0].value, 15000n);

    // now, testing scanQR with just address after amount set to 1.1 USD. Denomination should not change after qrcode scan

    await goBack();
    await goBack();
    await element(by.id('changeAmountUnitButton')).tap(); // switched to SATS
    await element(by.id('changeAmountUnitButton')).tap(); // switched to FIAT
    await element(by.id('BitcoinAmountInput')).replaceText('1.1');
    await element(by.id('BlueAddressInputScanQrButton')).tap();

    await scanText('bc1qnapskphjnwzw2w3dk4anpxntunc77v6qrua0f7');

    await element(by.id('CreateTransactionButton')).tap();
    // created. verifying:
    await waitForId('TransactionValue');
    // dont verify payjoin since we scanned different address that didnt have `&pj=xxxxxx`
    await element(by.id('TransactionDetailsButton')).tap();
    txhex = await extractTextFromElementById('TxhexInput');
    transaction = bitcoin.Transaction.fromHex(txhex);
    assert.strictEqual(bitcoin.address.fromOutputScript(transaction.outs[0].script), 'bc1qnapskphjnwzw2w3dk4anpxntunc77v6qrua0f7');
    assert.notEqual(transaction.outs[0].value, 110000000n); // check that it is 1.1 USD, not 1 BTC
    assert.ok(Number(transaction.outs[0].value) < 10000); // 1.1 USD ~ 0,00001964 sats in march 2021

    // now, testing units switching, and then creating tx with SATS:

    await goBack();
    await goBack();
    await element(by.id('changeAmountUnitButton')).tap(); // switched to BTC
    await element(by.id('BitcoinAmountInput')).replaceText('0.00015');
    await element(by.id('changeAmountUnitButton')).tap(); // switched to sats
    assert.strictEqual(await extractTextFromElementById('BitcoinAmountInput'), '15000');
    await element(by.id('changeAmountUnitButton')).tap(); // switched to FIAT
    await element(by.id('changeAmountUnitButton')).tap(); // switched to BTC
    assert.strictEqual(await extractTextFromElementById('BitcoinAmountInput'), '0.00015');
    await element(by.id('changeAmountUnitButton')).tap(); // switched to sats
    await element(by.id('BitcoinAmountInput')).replaceText('50000');

    await element(by.id('CreateTransactionButton')).tap();
    // created. verifying:
    await waitForId('TransactionValue');
    await element(by.id('TransactionDetailsButton')).tap();
    txhex = await extractTextFromElementById('TxhexInput');
    transaction = bitcoin.Transaction.fromHex(txhex);
    assert.strictEqual(transaction.outs.length, 2);
    assert.strictEqual(transaction.outs[0].value, 50000n);

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('can batch send', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t_batch_send');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping as it previously passed on Travis');
    }
    if (!process.env.HD_MNEMONIC_BIP84) {
      console.error('process.env.HD_MNEMONIC_BIP84 not set, skipped');
      return;
    }

    await device.launchApp({ newInstance: true });

    // Go inside the wallet
    await waitForText('Imported HD SegWit (BIP84 Bech32 Native)');
    await element(by.text('Imported HD SegWit (BIP84 Bech32 Native)')).tap();
    await waitForId('SendButton');
    await element(by.id('SendButton')).tap();

    // Add a few recipients initially
    await element(by.id('AddressInput')).replaceText('bc1qnapskphjnwzw2w3dk4anpxntunc77v6qrua0f7');
    await element(by.id('BitcoinAmountInput')).replaceText('0.0001\n');
    await waitForKeyboardToClose();

    await tapHeaderMenuItem('Add Recipient');
    await waitForId('Transaction1');
    await element(by.id('AddressInput').withAncestor(by.id('Transaction1'))).replaceText('bc1q063ctu6jhe5k4v8ka99qac8rcm2tzjjnuktyrl');
    await element(by.id('BitcoinAmountInput').withAncestor(by.id('Transaction1'))).replaceText('0.0002');
    await waitForKeyboardToClose();

    // Now remove all recipients before proceeding
    await tapHeaderMenuItem('Remove All Recipients');
    await element(by.text('OK')).tap();

    // Now, let's proceed with the batch send process again
    // Let's create a real transaction again:
    await element(by.id('AddressInput')).replaceText('bc1qnapskphjnwzw2w3dk4anpxntunc77v6qrua0f7');
    await element(by.id('BitcoinAmountInput')).replaceText('0.0001');
    await waitForKeyboardToClose();

    // Setting fee rate:
    const feeRate = 2;
    await setCustomFeeRate(feeRate);

    // Let's add another two outputs
    await tapHeaderMenuItem('Add Recipient');
    await waitForId('Transaction1'); // Adding a recipient autoscrolls it to the last one
    await element(by.id('AddressInput').withAncestor(by.id('Transaction1'))).replaceText('bc1q063ctu6jhe5k4v8ka99qac8rcm2tzjjnuktyrl');
    await element(by.id('BitcoinAmountInput').withAncestor(by.id('Transaction1'))).replaceText('0.0002');
    await waitForKeyboardToClose();

    await tapHeaderMenuItem('Add Recipient');
    await waitForId('Transaction2'); // Adding a recipient autoscrolls it to the last one
    await element(by.id('AddressInput').withAncestor(by.id('Transaction2'))).replaceText('bc1qh6tf004ty7z7un2v5ntu4mkf630545gvhs45u7');
    await element(by.id('BitcoinAmountInput').withAncestor(by.id('Transaction2'))).replaceText('0.0003');
    await waitForKeyboardToClose();

    // Remove last output, check if second output is shown
    await tapHeaderMenuItem('Remove Recipient');
    await waitForId('Transaction1');

    // Add it again
    await tapHeaderMenuItem('Add Recipient');
    await waitForId('Transaction2'); // Adding a recipient autoscrolls it to the last one
    await element(by.id('AddressInput').withAncestor(by.id('Transaction2'))).replaceText('bc1qh6tf004ty7z7un2v5ntu4mkf630545gvhs45u7');
    await element(by.id('BitcoinAmountInput').withAncestor(by.id('Transaction2'))).replaceText('0.0003');
    await waitForKeyboardToClose();

    // Remove second output
    await element(by.id('Transaction2')).swipe('right', 'fast', NaN, 0.2);
    await sleep(1000);
    await tapHeaderMenuItem('Remove Recipient');

    // Creating and verifying. tx should have 3 outputs
    await element(by.id('CreateTransactionButton')).tap();
    await waitForId('TransactionDetailsButton');
    await element(by.id('TransactionDetailsButton')).tap();
    const txhex = await extractTextFromElementById('TxhexInput');
    const transaction = bitcoin.Transaction.fromHex(txhex);
    assert.strictEqual(transaction.outs.length, 3);
    assert.strictEqual(bitcoin.address.fromOutputScript(transaction.outs[0].script), 'bc1qnapskphjnwzw2w3dk4anpxntunc77v6qrua0f7');
    assert.strictEqual(transaction.outs[0].value, 10000n);
    assert.strictEqual(bitcoin.address.fromOutputScript(transaction.outs[1].script), 'bc1qh6tf004ty7z7un2v5ntu4mkf630545gvhs45u7');
    assert.strictEqual(transaction.outs[1].value, 30000n, `got txhex ${txhex}`);

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('can sendMAX', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t_sendMAX');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping as it previously passed on Travis');
    }
    if (!process.env.HD_MNEMONIC_BIP84) {
      console.error('process.env.HD_MNEMONIC_BIP84 not set, skipped');
      return;
    }

    await device.launchApp({ newInstance: true });

    // go inside the wallet
    await waitForText('Imported HD SegWit (BIP84 Bech32 Native)');
    await element(by.text('Imported HD SegWit (BIP84 Bech32 Native)')).tap();
    await waitForId('SendButton');
    await element(by.id('SendButton')).tap();

    // set fee rate
    const feeRate = 2;
    await setCustomFeeRate(feeRate);

    // first send MAX output
    await element(by.id('AddressInput')).replaceText('bc1qnapskphjnwzw2w3dk4anpxntunc77v6qrua0f7');
    await element(by.id('BitcoinAmountInput')).replaceText('0.0001');
    await waitForKeyboardToClose();
    await tapHeaderMenuItem('Use Full Balance');
    await element(by.text('OK')).tap();

    await element(by.id('CreateTransactionButton')).tap();
    // created. verifying:
    await waitForId('TransactionDetailsButton');
    await element(by.id('TransactionDetailsButton')).tap();
    let txhex = await extractTextFromElementById('TxhexInput');
    let transaction = bitcoin.Transaction.fromHex(txhex);
    assert.strictEqual(transaction.outs.length, 1, 'should be single output, no change');
    assert.ok(Number(transaction.outs[0].value) > 100000);

    // add second output with amount
    await goBack();
    await goBack();
    await tapHeaderMenuItem('Add Recipient');
    await waitForId('Transaction1');
    await element(by.id('AddressInput').withAncestor(by.id('Transaction1'))).replaceText('bc1q063ctu6jhe5k4v8ka99qac8rcm2tzjjnuktyrl');
    await element(by.id('BitcoinAmountInput').withAncestor(by.id('Transaction1'))).replaceText('0.0001');
    await waitForKeyboardToClose();

    await element(by.id('CreateTransactionButton')).tap();
    // created. verifying:
    await waitForId('TransactionDetailsButton');
    await element(by.id('TransactionDetailsButton')).tap();
    txhex = await extractTextFromElementById('TxhexInput');
    transaction = bitcoin.Transaction.fromHex(txhex);
    assert.strictEqual(transaction.outs.length, 2, 'should be single output, no change');
    assert.strictEqual(bitcoin.address.fromOutputScript(transaction.outs[0].script), 'bc1qnapskphjnwzw2w3dk4anpxntunc77v6qrua0f7');
    assert.ok(transaction.outs[0].value > 50000n);
    assert.strictEqual(bitcoin.address.fromOutputScript(transaction.outs[1].script), 'bc1q063ctu6jhe5k4v8ka99qac8rcm2tzjjnuktyrl');
    assert.strictEqual(transaction.outs[1].value, 10000n);

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('can cosign psbt', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t_cosign');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping as it previously passed on Travis');
    }
    if (!process.env.HD_MNEMONIC_BIP84) {
      console.error('process.env.HD_MNEMONIC_BIP84 not set, skipped');
      return;
    }

    await device.launchApp({ newInstance: true });

    // go inside the wallet
    await waitForText('Imported HD SegWit (BIP84 Bech32 Native)');
    await element(by.text('Imported HD SegWit (BIP84 Bech32 Native)')).tap();
    await waitForId('SendButton');
    await element(by.id('SendButton')).tap();

    await tapHeaderMenuItem('Sign a transaction', {
      actionId: 'sign_psbt',
      restoreSynchronization: false,
    });

    // 1 input, 2 outputs. wallet can fully sign this tx
    const psbt =
      'cHNidP8BAFICAAAAAXYa7FEQBAQ2X0B48aHHKKgzkVuHfQ2yCOi3v9RR0IqlAQAAAAAAAACAAegDAAAAAAAAFgAUSnH40G+jiJfreeRb36cs641KFm8AAAAAAAEBH5YVAAAAAAAAFgAUTKHjDm4OJQSbvy9uzyLYi5i5XIoiBgMQcGrP5TIMrdvb73yB4WnZvkPzKr1EzJXJYBHWmlPJZRgAAAAAVAAAgAAAAIAAAACAAQAAAD4AAAAAAA==';
    await scanText(psbt);

    // this is fully-signed tx, "this is tx hex" help text should appear
    await waitForId('DynamicCode');

    const txhex = await extractTextFromElementById('TxhexInput');
    console.warn(txhex);
    const transaction = bitcoin.Transaction.fromHex(txhex);
    assert.strictEqual(transaction.ins.length, 1);
    assert.strictEqual(transaction.outs.length, 1);
    assert.strictEqual(bitcoin.address.fromOutputScript(transaction.outs[0].script), 'bc1qffcl35r05wyf06meu3dalfevawx559n0ufrxcw'); // to address
    assert.strictEqual(transaction.outs[0].value, 1000n);

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('payment codes & manage contacts', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t_manage_contacts');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping as it previously passed on Travis');
    }
    if (!process.env.HD_MNEMONIC_BIP84) {
      console.error('process.env.HD_MNEMONIC_BIP84 not set, skipped');
      return;
    }

    await device.launchApp({ newInstance: true });

    // go inside the wallet
    await waitForText('Imported HD SegWit (BIP84 Bech32 Native)');
    await element(by.text('Imported HD SegWit (BIP84 Bech32 Native)')).tap();
    await element(by.id('WalletDetails')).tap();

    // switch on BIP47 slider if its not switched
    if (!(await getSwitchValue('BIP47Switch'))) {
      await expect(element(by.text('Contacts'))).not.toBeVisible();
      // scrollTo instead of swipes: Detox does not wait for scroll deceleration, tap gets swallowed (#9045).
      await element(by.id('WalletDetailsScroll')).scrollTo('bottom');
      await waitFor(element(by.id('BIP47Switch')))
        .toBeVisible()
        .withTimeout(5000);
      await element(by.id('BIP47Switch')).tap();
      await waitFor(element(by.text('Contacts')))
        .toExist()
        .withTimeout(10000);
      await goBack();
    } else {
      await goBack();
    }

    // go to receive screen and check that payment code is there
    await waitForId('ReceiveButton');
    await element(by.id('ReceiveButton')).tap();
    await element(by.text('Payment Code')).tap();
    await element(by.id('ReceiveDetailsScrollView')).swipe('up', 'fast', 1); // in case emu screen is small and it doesnt fit
    await sleep(200);
    await expect(
      element(
        by.text('PM8TJbcHbQFgBL5mAYUCxJEhsz8F66abWAnVqiq6Pa8Rav8qG6XjaJQmSzNqgc1k63ipiEnobNpAoxNJVzRkdoUEANj9KyBEjLt4hL99RMoa8iJXwwwM'),
      ),
    ).toBeVisible();

    // now, testing contacts list
    await goBack();
    await goBack();
    await element(by.text('Imported HD SegWit (BIP84 Bech32 Native)')).tap();
    await element(by.id('WalletDetails')).tap();
    await waitFor(element(by.text('Contacts')))
      .toBeVisible()
      .whileElement(by.id('WalletDetailsScroll'))
      .scroll(500, 'down');

    await tapAndTapAgainIfTextIsNotVisible('Contacts', 'Add Contact');

    await expect(element(by.id('ContactListItem0'))).not.toBeVisible();

    let contact0added = false;
    let counter = 0;
    do {
      await element(by.text('Add Contact')).tap();
      await typeTextIntoAlertInput('13HaCAB4jf7FYSZexJxoczyDDnutzZigjS');
      try {
        await element(by.text('OK')).tap();
      } catch (_) {}
      await sleep(3_000); // propagate
      try {
        await expect(element(by.id('ContactListItem0'))).toBeVisible();
        contact0added = true;
      } catch (_) {}
    } while (!contact0added && counter++ < 10);

    let contact1added = false;
    let counter1 = 0;
    do {
      await element(by.text('Add Contact')).tap();
      await typeTextIntoAlertInput(
        'sp1qqgste7k9hx0qftg6qmwlkqtwuy6cycyavzmzj85c6qdfhjdpdjtdgqjuexzk6murw56suy3e0rd2cgqvycxttddwsvgxe2usfpxumr70xc9pkqwv',
      );
      try {
        await element(by.text('OK')).tap();
      } catch (_) {}
      await sleep(3_000); // propagate

      try {
        await expect(element(by.id('ContactListItem1'))).toBeVisible();
        contact1added = true;
      } catch (_) {}
    } while (!contact1added && counter1++ < 10);

    let contact2added = false;
    let counter2 = 0;
    do {
      await element(by.text('Add Contact')).tap();
      await typeTextIntoAlertInput(
        'PM8TJS2JxQ5ztXUpBBRnpTbcUXbUHy2T1abfrb3KkAAtMEGNbey4oumH7Hc578WgQJhPjBxteQ5GHHToTYHE3A1w6p7tU6KSoFmWBVbFGjKPisZDbP97',
      );
      try {
        await element(by.text('OK')).tap();
      } catch (_) {}
      await sleep(3_000); // propagate

      try {
        await waitForText('On-chain transaction needed');
        contact2added = true;
      } catch (_) {}
    } while (!contact2added && counter2++ < 10);
    await element(by.text('Cancel')).tap();

    try {
      await sleep(1_000); // propagate
      await element(by.text('Cancel')).tap(); // again, sometimes it doesnt work the 1st time
    } catch (_) {}

    // testing renaming contact:
    await element(by.id('ContactListItem0')).tap();
    await element(by.text('Rename contact')).tap();
    await typeTextIntoAlertInput('c0ntact');
    try {
      await element(by.text('OK')).tap();
    } catch (_) {}
    await waitForText('c0ntact');

    // now, doing a real transaction with our contacts

    await goBack();
    await goBack();
    await goBack();

    await element(by.text('Imported HD SegWit (BIP84 Bech32 Native)')).tap();
    await waitForId('SendButton');

    await tapAndTapAgainIfElementIsNotVisible('SendButton', 'HeaderMenuButton');
    await tapHeaderMenuItem('Insert Contact', { actionId: 'insert_contact' });
    await tapAndTapAgainIfElementIsNotVisible('ContactListItem0', 'BitcoinAmountInput');
    await element(by.id('BitcoinAmountInput')).replaceText('0.0001');
    await waitForKeyboardToClose();

    await tapHeaderMenuItem('Add Recipient', { actionId: 'AddRecipient' });
    await tapHeaderMenuItem('Insert Contact', { actionId: 'insert_contact' });
    await element(by.id('ContactListItem1')).tap();
    await element(by.id('BitcoinAmountInput')).atIndex(1).replaceText('0.0002');
    await waitForKeyboardToClose();
    // setting fee rate:
    await setCustomFeeRate(1);
    await element(by.id('CreateTransactionButton')).tap();
    await waitForId('TransactionDetailsButton');
    await element(by.id('TransactionDetailsButton')).tap();

    const txhex1 = await extractTextFromElementById('TxhexInput');
    const tx1 = bitcoin.Transaction.fromHex(txhex1);
    assert.strictEqual(tx1.outs.length, 3);
    assert.strictEqual(uint8ArrayToHex(tx1.outs[0].script), '76a91419129d53e6319baf19dba059bead166df90ab8f588ac');
    assert.strictEqual(tx1.outs[0].value, 10000n);
    assert.strictEqual(uint8ArrayToHex(tx1.outs[1].script), '5120b81959cd9a4954cd525916cd636b4ffe9466600412ccd162653a0f464489f1a8');
    assert.strictEqual(tx1.outs[1].value, 20000n);

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('can do basic wallet-details operations', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t_walletdetails');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping as it previously passed on Travis');
    }
    if (!process.env.HD_MNEMONIC_BIP84) {
      console.error('process.env.HD_MNEMONIC_BIP84 not set, skipped');
      return;
    }

    await device.launchApp({ newInstance: true });

    // go inside the wallet
    await waitForText('Imported HD SegWit (BIP84 Bech32 Native)');
    await element(by.text('Imported HD SegWit (BIP84 Bech32 Native)')).tap();

    // let's test wallet details screens
    await element(by.id('WalletDetails')).tap();

    // rename test: tap edit, enter new name in prompt, tap OK
    await element(by.id('WalletNameEditButton')).tap();
    await typeTextIntoAlertInput('testname');
    await element(by.text('OK')).tap();
    await waitForKeyboardToClose();
    await goBack();
    await waitForText('testname');
    await element(by.id('WalletDetails')).tap();

    // rename back
    await element(by.id('WalletNameEditButton')).tap();
    await typeTextIntoAlertInput('Imported HD SegWit (BIP84 Bech32 Native)');
    await element(by.text('OK')).tap();
    await waitForKeyboardToClose();
    await goBack();
    await waitForText('Imported HD SegWit (BIP84 Bech32 Native)');
    await element(by.id('WalletDetails')).tap();

    // wallet export
    await waitFor(element(by.id('WalletExport')))
      .toBeVisible()
      .whileElement(by.id('WalletDetailsScroll'))
      .scroll(500, 'down');
    await tapAndTapAgainIfElementIsNotVisible('WalletExport', 'WalletExportScroll');
    await element(by.id('WalletExportScroll')).swipe('up', 'fast', 1);
    await sleep(200); // bounce animation
    await assertSecretsHidden();
    // assert.ok with a fixed message: a mismatch must not print the mnemonic into the CI log (toHaveText would).
    assert.ok(
      (await extractTextFromElementById('Secret')) === process.env.HD_MNEMONIC_BIP84,
      'WalletExport does not show the imported mnemonic',
    );
    await goBack();

    // XPUB
    await waitFor(element(by.id('XpubButton')))
      .toBeVisible()
      .whileElement(by.id('WalletDetailsScroll'))
      .scroll(500, 'down');
    await tapAndTapAgainIfElementIsNotVisible('XpubButton', 'CopyTextToClipboard');
    await goBack();

    // sign an empty message (typing opens the keyboard, which hides the buttons), then verify the signature
    await waitFor(element(by.id('SignVerify')))
      .toBeVisible()
      .whileElement(by.id('WalletDetailsScroll'))
      .scroll(500, 'down');
    await tapAndTapAgainIfElementIsNotVisible('SignVerify', 'Message');
    await element(by.text('Sign')).tap();
    await waitForText('Share...');
    await element(by.text('Verify')).tap();
    await waitForText('Verification successful!');
    await dismissAlertByText('OK');
    await goBack();
    await goBack();
    await goBack();

    // ManageWallets — open via long-press, verify header + drag hint render
    await waitForId('WalletsList');
    await element(by.text('Imported HD SegWit (BIP84 Bech32 Native)')).longPress();
    await waitForId('NavigationCloseButton');
    await expect(element(by.id('Imported HD SegWit (BIP84 Bech32 Native)'))).toBeVisible();
    await element(by.id('NavigationCloseButton')).tap();
    await waitForId('WalletsList');

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('should handle URL successfully', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t22');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping', JSON.stringify('t22'), 'as it previously passed on Travis');
    }
    if (!process.env.HD_MNEMONIC_BIP84) {
      console.error('process.env.HD_MNEMONIC_BIP84 not set, skipped');
      return;
    }

    const url = 'bitcoin:BC1QH6TF004TY7Z7UN2V5NTU4MKF630545GVHS45U7?amount=0.0001&label=Yo';

    // cold: URL arrives with launch options
    await device.launchApp({ newInstance: true, url });
    await waitForId('chooseFee');

    // warm: app already running. Detox device.openURL calls the app delegate directly, which RN 0.88 ignores in a
    // scene app, so on iOS let the simulator open it the way the system does: through scene(_:openURLContexts:)
    await device.launchApp({ newInstance: true });
    await waitForId('WalletsList');
    if (device.getPlatform() === 'ios') {
      require('child_process').execFileSync('xcrun', ['simctl', 'openurl', device.id, url]);
      // iOS asks "Open in BlueWallet?" until the simulator has been answered once
      for (let i = 0; i < 5; i++) {
        try {
          await system.element(by.system.label('Open')).tap();
          break;
        } catch (_) {
          await sleep(1000);
        }
      }
    } else {
      await device.openURL({ url });
    }
    await waitForId('chooseFee');

    // Wait for the send screen to load after deep link
    await waitForId('chooseFee');

    // setting fee rate:
    const feeRate = 2;
    await setCustomFeeRate(feeRate);
    await element(by.id('CreateTransactionButton')).tap();

    // created. verifying:
    await waitForId('TransactionValue');
    await expect(element(by.id('TransactionValue'))).toHaveText('0.0001');
    await expect(element(by.id('TransactionAddress'))).toHaveText('BC1QH6TF004TY7Z7UN2V5NTU4MKF630545GVHS45U7');

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('opens the wallet when a push notification is tapped', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t26');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping', JSON.stringify('t26'), 'as it previously passed on Travis');
    }
    if (!process.env.HD_MNEMONIC_BIP84) {
      console.error('process.env.HD_MNEMONIC_BIP84 not set, skipped');
      return;
    }
    // Detox taps notifications only on iOS
    if (device.getPlatform() !== 'ios') return;

    await device.launchApp({ newInstance: true });
    await waitForText('Imported HD SegWit (BIP84 Bech32 Native)');
    await element(by.text('Imported HD SegWit (BIP84 Bech32 Native)')).tap();
    await waitForId('ReceiveButton');
    await element(by.id('ReceiveButton')).tap();
    await waitForId('AddressValue');
    const address = (await extractTextFromElementById('AddressValue')).replace(/\s/g, ''); // the text has whitespace in it
    // a push with the same txid is dropped as a duplicate
    const push = txid => ({ trigger: { type: 'push' }, title: 'title', body: 'body', payload: { data: { type: 2, address, txid } } });

    // cold: the tap launches the app
    await device.launchApp({ newInstance: true, userNotification: push('a'.repeat(64)) });
    await waitForId('ReceiveButton');

    // warm: the tap brings the app back from background
    await goBack();
    await waitForId('WalletsList');
    // Detox answers only when the app is idle, in background on CI it never is
    await device.disableSynchronization();
    await device.sendToHome();
    // launchApp({ userNotification }) never delivers to a scene app
    await device.sendUserNotification(push('b'.repeat(64)));
    await device.launchApp({ newInstance: false });
    await device.enableSynchronization();
    await waitForId('ReceiveButton');

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('can manage UTXO', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t23');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping', JSON.stringify('t23'), 'as it previously passed on Travis');
    }
    if (!process.env.HD_MNEMONIC_BIP84) {
      console.error('process.env.HD_MNEMONIC_BIP84 not set, skipped');
      return;
    }

    await device.launchApp({ newInstance: true });
    // go inside the wallet
    await waitForText('Imported HD SegWit (BIP84 Bech32 Native)');
    await element(by.text('Imported HD SegWit (BIP84 Bech32 Native)')).tap();

    await waitFor(element(by.id('NoTxBuyBitcoin')))
      .not.toExist()
      .withTimeout(300 * 1000);

    // change note of 0.00069909 tx output (new UI: tap "add" to open note prompt, type in alert, tap OK)
    await element(by.text('0.00069909')).atIndex(0).tap();
    const txidToVerify = '8b0ab2c7196312e021e0d3dc73f801693826428782970763df6134457bd2ec20';
    const shortenedTxidToVerify = `${txidToVerify.slice(0, 10)}...${txidToVerify.slice(-10)}`;
    // Transaction ID is intentionally shortened in UI; verify the full txid is present via accessibility label.
    await waitFor(element(by.text(shortenedTxidToVerify)))
      .toBeVisible()
      .withTimeout(10000);
    const txidAttrs = await element(by.id('TransactionIdCopyButton')).getAttributes();
    assert.strictEqual(txidAttrs.label, txidToVerify, `Unexpected txid label: ${txidAttrs.label}`);
    await element(by.text('add')).tap();
    await typeTextIntoAlertInput('Test1');
    await element(by.text('OK')).tap();
    await waitForKeyboardToClose();

    // Terminate and reopen the app to confirm the note is persisted
    await device.launchApp({ newInstance: true });
    await waitForText('Imported HD SegWit (BIP84 Bech32 Native)');
    await element(by.text('Imported HD SegWit (BIP84 Bech32 Native)')).tap();
    await waitForId('SendButton');
    await element(by.id('SendButton')).tap();
    await tapHeaderMenuItem('Coin Control', { actionId: 'coin_control' });
    await waitFor(element(by.id('Loading'))) // wait for outputs to be loaded
      .not.toExist()
      .withTimeout(300 * 1000);
    if (device.getPlatform() === 'ios') {
      // FIXME. For ios and android we need to ckeck if text present on the CC screen
      await expect(element(by.text('Test1')).atIndex(1)).toExist();
    } else {
      await expect(element(by.text('Test1')).atIndex(0)).toBeVisible();
    }

    // change output note and freeze it
    if (device.getPlatform() === 'ios') {
      // FIXME. For ios and android we need to ckeck if text present on the CC screen
      await element(by.text('Test1')).atIndex(1).tap();
    } else {
      await element(by.text('Test1')).atIndex(0).tap();
    }
    await element(by.id('OutputMemo')).clearText();
    await element(by.id('OutputMemo')).typeText('Test2');
    await element(by.id('OutputMemo')).tapReturnKey();
    await waitForKeyboardToClose();
    await element(by.id('FreezeSwitch')).tap(); // freeze switch
    await waitForSwitchValue('FreezeSwitch', true);
    await goBack();
    await waitFor(element(by.id('OutputMemo')))
      .not.toBeVisible()
      .withTimeout(20000);
    await expect(element(by.id('OutputMemoLabel').and(by.text('Test2')))).toBeVisible();
    await expect(element(by.id('FrozenBadge'))).toBeVisible();

    // A frozen coin cannot be spent. Unfreeze it, then use that coin.
    await element(by.text('Test2')).atIndex(0).tap();
    await element(by.id('FreezeSwitch')).tap();
    await waitForSwitchValue('FreezeSwitch', false);
    await element(by.id('UseCoin')).tap();
    await element(by.id('AddressInput')).replaceText('bc1q063ctu6jhe5k4v8ka99qac8rcm2tzjjnuktyrl');
    await tapHeaderMenuItem('Use Full Balance');
    await element(by.text('OK')).tap();
    // setting fee rate:
    await setCustomFeeRate(1);
    await element(by.id('CreateTransactionButton')).tap();
    await waitForId('TransactionDetailsButton');
    await element(by.id('TransactionDetailsButton')).tap();

    const txhex1 = await extractTextFromElementById('TxhexInput');
    const tx1 = bitcoin.Transaction.fromHex(txhex1);
    assert.strictEqual(tx1.outs.length, 1);
    assert.strictEqual(uint8ArrayToHex(tx1.outs[0].script), '00147ea385f352be696ab0f6e94a0ee0e3c6d4b14a53');
    assert.strictEqual(tx1.outs[0].value, 69797n);
    assert.strictEqual(tx1.ins.length, 1);
    assert.strictEqual(uint8ArrayToHex(tx1.ins[0].hash), '20ecd27b453461df63079782874226386901f873dcd3e021e0126319c7b20a8b');
    assert.strictEqual(tx1.ins[0].index, 0);

    // back to wallet screen
    await goBack();
    await goBack();
    await goBack();

    // Freeze that coin again so full balance skips it and spends the other coins.
    await waitForId('SendButton');
    await element(by.id('SendButton')).tap();
    await tapHeaderMenuItem('Coin Control', { actionId: 'coin_control' });
    await waitFor(element(by.id('Loading')))
      .not.toExist()
      .withTimeout(300 * 1000);
    await element(by.text('Test2')).atIndex(0).tap();
    await element(by.id('FreezeSwitch')).tap();
    await waitForSwitchValue('FreezeSwitch', true);
    await goBack();
    await goBack();

    // create tx with the remaining unfrozen inputs
    await waitForId('AddressInput');
    await element(by.id('AddressInput')).replaceText('bc1q063ctu6jhe5k4v8ka99qac8rcm2tzjjnuktyrl');
    await tapHeaderMenuItem('Use Full Balance');
    await element(by.text('OK')).tap();
    // setting fee rate:
    await setCustomFeeRate(1);
    await element(by.id('CreateTransactionButton')).tap();
    await waitForId('TransactionDetailsButton');
    await element(by.id('TransactionDetailsButton')).tap();

    const txhex2 = await extractTextFromElementById('TxhexInput');
    const tx2 = bitcoin.Transaction.fromHex(txhex2);

    assert.strictEqual(tx2.outs.length, 1);
    assert.strictEqual(uint8ArrayToHex(tx2.outs[0].script), '00147ea385f352be696ab0f6e94a0ee0e3c6d4b14a53');
    assert.strictEqual(tx2.outs[0].value, 35369n);
    assert.strictEqual(tx2.ins.length, 3);
    const tx2InputHashes = tx2.ins.map(input => uint8ArrayToHex(input.hash));
    // Full balance must skip the frozen coin. Input order follows the latest UTXO fetch, so don't require a specific input to be first.
    assert.ok(!tx2InputHashes.includes('20ecd27b453461df63079782874226386901f873dcd3e021e0126319c7b20a8b'));
    assert.ok(tx2InputHashes.includes('d479264875a0f7c4a84e47141be005404531a8655f2388ae21e89a9701f14c10'));

    process.env.CI && require('fs').writeFileSync(lockFile, '1');
  });

  it('can purge txs and balance, then refetch data from tx list screen and see data on screen update', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t24');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping', JSON.stringify('t24'), 'as it previously passed on Travis');
    }
    if (!process.env.HD_MNEMONIC_BIP84) {
      console.error('process.env.HD_MNEMONIC_BIP84 not set, skipped');
      return;
    }

    await device.launchApp({ newInstance: true });
    // go inside the wallet
    await waitForText('Imported HD SegWit (BIP84 Bech32 Native)');
    await element(by.text('Imported HD SegWit (BIP84 Bech32 Native)')).tap();
    await element(by.id('WalletDetails')).tap();

    // tapping backdoor button to purge txs and balance:
    for (let c = 0; c <= 10; c++) {
      await element(by.id('PurgeBackdoorButton')).tap();
    }

    await waitForText('OK');
    await tapIfTextPresent('OK');
    await goBack();

    // asserting there are no transactions and balance is 0:
    await expect(element(by.id('WalletBalance'))).toHaveText('0');
    await waitForId('TransactionsListEmpty');
    assert.strictEqual(await countElements('TransactionListItem'), 0);

    await waitFor(element(by.id('TransactionsListEmpty'))).toBeVisible();
    await element(by.id('TransactionsListEmpty')).swipe('down', 'slow'); // pul-to-refresh

    // asserting balance and txs loaded:
    await waitForText('0.00105526'); // the wait inside allows network request to propagate
    await waitFor(element(by.id('TransactionsListEmpty')))
      .not.toBeVisible()
      .withTimeout(25_000);
    await expect(element(by.id('WalletBalance'))).toHaveText('0.00105526');
    await expect(element(by.id('TransactionsListEmpty'))).not.toBeVisible();
    assert.ok((await countElements('TransactionListItem')) >= 3); // 3 is arbitrary, real txs on screen depend on screen size
  });

  it('can purge txs and balance, then restart the app and witness it to refetch tx list screen and balance', async () => {
    const lockFile = '/tmp/travislock.' + hashIt('t25');
    if (process.env.CI) {
      if (require('fs').existsSync(lockFile)) return console.warn('skipping', JSON.stringify('t25'), 'as it previously passed on Travis');
    }
    if (!process.env.HD_MNEMONIC_BIP84) {
      console.error('process.env.HD_MNEMONIC_BIP84 not set, skipped');
      return;
    }

    await device.launchApp({ newInstance: true });
    // go inside the wallet
    await waitForText('Imported HD SegWit (BIP84 Bech32 Native)');
    await element(by.text('Imported HD SegWit (BIP84 Bech32 Native)')).tap();
    await element(by.id('WalletDetails')).tap();

    // tapping backdoor button to purge txs and balance:
    for (let c = 0; c <= 10; c++) {
      await element(by.id('PurgeBackdoorButton')).tap();
    }

    await waitForText('OK');
    await tapIfTextPresent('OK');
    await goBack();

    // asserting there are no transactions and balance is 0:

    await expect(element(by.id('WalletBalance'))).toHaveText('0');
    await waitForId('TransactionsListEmpty');
    assert.strictEqual(await countElements('TransactionListItem'), 0);

    // now, restarting the app:
    await device.launchApp({ newInstance: true });
    // ^^^ its supposed to refetch txs and balance

    // asserting balance and txs loaded:
    await waitForText('0.00105526 BTC '); // the wait inside allows network request to propagate. also, stupid space in the end of the string
    assert.ok((await countElements('TransactionListItem')) >= 2); // 2 is arbitrary, real txs on screen depend on screen size
  });
});
