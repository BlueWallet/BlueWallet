import DefaultPreference from 'react-native-default-preference';
import loc from '../loc';

export const PUSH_STORAGE_GROUP = 'group.io.bluewallet.bluewallet';
export const PUSH_TEMPLATES_KEY = 'pushTemplates';
export const PUSH_REDACTED_KEY = 'pushRedacted';

/**
 * Encrypted pushes are decrypted by native code that runs while JS is dead, so it cannot ask `loc` for the texts.
 * We hand them over in advance, in the current language; native code only fills in {sat}, {address}, {txid} and {memo}.
 * Must be called again when the language changes.
 */
export const exportPushTemplates = async (): Promise<void> => {
  const templates = {
    generic: loc.notifications.push_generic,
    amount_title: loc.notifications.push_amount_title,
    invoice_paid: loc.notifications.push_invoice_paid,
    invoice_paid_no_memo: loc.notifications.push_invoice_paid_no_memo,
    received_on: loc.notifications.push_received_on,
    pending_title: loc.notifications.push_pending_title,
    pending_body: loc.notifications.push_pending_body,
    confirmed_title: loc.notifications.push_confirmed_title,
    confirmed_body: loc.notifications.push_confirmed_body,
    message_title: loc.notifications.push_message_title,
  };
  await DefaultPreference.setName(PUSH_STORAGE_GROUP);
  await DefaultPreference.set(PUSH_TEMPLATES_KEY, JSON.stringify(templates));
};
