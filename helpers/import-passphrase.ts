import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Platform } from 'react-native';
import presentAlert, { runAfterAlertDismissed } from '../components/Alert';
import type { AlertButton } from 'react-native';
import type { TPasswordKind } from '../class/wallet-import';
import type { AddWalletStackParamList } from '../navigation/AddWalletStack';
import loc from '../loc';
import prompt from './prompt';
import { errorMessage } from './errorMessage';

export const PASSPHRASE_CANCELLED = 'Cancel Pressed';

/** Upper bound for waiting on another dialog. Protects against a stale alert flag that never clears. */
const ALERT_WAIT_TIMEOUT_MS = 5000;

export type PassphraseSource = 'scan' | 'manual';

type ImportNavigation = NativeStackNavigationProp<AddWalletStackParamList, 'ImportWalletDiscovery'>;

/**
 * Resolves once no native alert is on screen, or after ALERT_WAIT_TIMEOUT_MS if the alert state
 * never clears. Presenting a dialog while another one is visible is silently dropped by iOS, so
 * every dialog in this flow waits for the previous one to finish.
 */
const waitForAlertDismissal = (): Promise<void> =>
  new Promise(resolve => {
    const finish = () => {
      clearTimeout(timer);
      resolve();
    };
    if (!runAfterAlertDismissed(finish)) {
      resolve();
      return;
    }
    const timer = setTimeout(finish, ALERT_WAIT_TIMEOUT_MS);
  });

/**
 * Resolves after two animation frames. Used after a screen pop or a native picker closes, so the
 * next dialog is not presented while the previous transition is still running.
 */
const waitForFrames = (): Promise<void> =>
  new Promise(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });

const chooseSource = (notice?: string): Promise<PassphraseSource> =>
  new Promise((resolve, reject) => {
    let settled = false;
    const settle = (action: () => void) => {
      if (settled) return;
      settled = true;
      action();
    };
    const pick = (source: PassphraseSource) => () => settle(() => resolve(source));
    const cancel = () => settle(() => reject(new Error(PASSPHRASE_CANCELLED)));

    const buttons: AlertButton[] = [
      { text: loc.wallets.import_passphrase_scan_qr, onPress: pick('scan') },
      { text: loc.wallets.import_passphrase_enter_manually, onPress: pick('manual') },
    ];
    // Android dismisses on back press / outside tap (onDismiss), so the explicit cancel button is iOS only.
    if (Platform.OS === 'ios') buttons.push({ text: loc._.cancel, onPress: cancel, style: 'cancel' });

    presentAlert({
      title: loc.wallets.import_passphrase_source_title,
      message: notice ?? loc.wallets.import_passphrase_source_message,
      buttons,
      options: { cancelable: true, onDismiss: cancel },
    });
  });

/**
 * Opens the scanner and resolves with the scanned text, or undefined if the user dismissed it.
 * The scanner pops itself after a successful read, so returning to this screen without a result
 * means the scan was cancelled.
 */
const scanPassphrase = (navigation: ImportNavigation): Promise<string | undefined> =>
  new Promise(resolve => {
    let settled = false;
    const finish = (value: string | undefined) => {
      if (settled) return;
      settled = true;
      unsubscribe();
      resolve(value);
    };
    const unsubscribe = navigation.addListener('focus', () => finish(undefined));
    navigation.navigate('ScanQRCode', { onBarScanned: (data: string) => finish(data), rawText: true });
  });

const askPassphrase = (title: string, message: string): Promise<string> => prompt(title, message, {});

export type RequestPassphraseParams = {
  navigation: ImportNavigation;
  title: string;
  message: string;
  kind: TPasswordKind;
  /** Returns false once the import screen is gone; the flow then aborts instead of opening dialogs. */
  isActive: () => boolean;
};

/**
 * Asks the user for an import secret.
 * - kind 'password' (BIP38 key password, AEZEED password): opens the existing prompt directly.
 * - kind 'passphrase' (BIP39/SLIP39/Electrum seed passphrase): offers scan / manual entry first.
 *   - Scan with a value: resolves immediately with the scanned text, no dialog (the user does not press OK).
 *   - Scan with an empty value: shows a notice and returns to the chooser.
 *   - Manual: opens the passphrase dialog empty.
 *   - Cancelling the scanner, choosing "choose again", or an empty result returns to the chooser.
 *   - Cancelling the chooser rejects with PASSPHRASE_CANCELLED (same as cancelling the prompt).
 */
export const requestImportPassphrase = async ({ navigation, title, message, kind, isActive }: RequestPassphraseParams): Promise<string> => {
  if (kind === 'password') {
    if (!isActive()) throw new Error(PASSPHRASE_CANCELLED);
    return askPassphrase(title, message);
  }

  let notice: string | undefined;

  for (;;) {
    await waitForAlertDismissal();
    if (!isActive()) throw new Error(PASSPHRASE_CANCELLED);

    const source = await chooseSource(notice);
    notice = undefined;

    if (source === 'manual') {
      await waitForFrames();
      await waitForAlertDismissal();
      return askPassphrase(title, message);
    }

    const value = await scanPassphrase(navigation);
    await waitForFrames();
    if (!isActive()) throw new Error(PASSPHRASE_CANCELLED);

    if (value === undefined) continue; // dismissed: back to the chooser

    if (value === '') {
      notice = loc.wallets.import_passphrase_not_found;
      continue;
    }

    return value;
  }
};

export type ImportPasswordHandlerParams = {
  navigation: ImportNavigation;
  /** Returns false once the import screen is unmounted. */
  isActive: () => boolean;
  onResult: (password: string) => void;
};

/**
 * Builds the `onPassword` callback handed to the import engine. Overlapping requests share one
 * in-flight dialog flow. Cancelling goes back to the previous screen, unless the screen is gone.
 */
export const createImportPasswordHandler = ({ navigation, isActive, onResult }: ImportPasswordHandlerParams) => {
  let pending: Promise<string> | null = null;

  return (title: string, message: string, kind: TPasswordKind = 'password'): Promise<string> => {
    if (pending) return pending;
    pending = requestImportPassphrase({ navigation, title, message, kind, isActive })
      .then(password => {
        onResult(password);
        return password;
      })
      .catch(e => {
        if (errorMessage(e) === PASSPHRASE_CANCELLED && isActive()) navigation.goBack();
        throw e;
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  };
};
