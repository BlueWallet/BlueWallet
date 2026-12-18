import assert from 'assert';
import DefaultPreference from 'react-native-default-preference';

import { exportPushTemplates, PUSH_STORAGE_GROUP, PUSH_TEMPLATES_KEY } from '../../blue_modules/push-templates';
import loc, { saveLanguage } from '../../loc';

const storedTemplates = async () => {
  await DefaultPreference.setName(PUSH_STORAGE_GROUP);
  return JSON.parse(String(await DefaultPreference.get(PUSH_TEMPLATES_KEY)));
};

describe('push templates', () => {
  afterAll(async () => {
    await saveLanguage('en');
  });

  it('hands every notification text over to native code, with its placeholders', async () => {
    await exportPushTemplates();

    assert.deepStrictEqual(await storedTemplates(), {
      generic: 'You have a new notification',
      amount_title: '+{sat} sats',
      invoice_paid: 'Paid: {memo}',
      invoice_paid_no_memo: 'Paid: your invoice',
      received_on: 'Received on {address}',
      pending_title: 'New transaction - pending',
      pending_body: 'Received transaction on {address}',
      confirmed_title: 'Transaction confirmed',
      confirmed_body: 'Your transaction {txid} has been confirmed',
      message_title: 'Message',
    });
  });

  it('uses the language that is active at the moment', async () => {
    await saveLanguage('es');
    loc.notifications.push_generic = 'Tienes una notificación';

    await exportPushTemplates();

    assert.strictEqual((await storedTemplates()).generic, 'Tienes una notificación');
  });
});
