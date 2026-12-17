import { Alert } from 'react-native';
import loc from '../loc';

/** Resolves with true when the backup is saved and with false when the alert is dismissed, rejects when the user asks to see the backup. */
export const presentWalletExportReminder = (): Promise<boolean> => {
  return new Promise<boolean>((resolve, reject) => {
    Alert.alert(
      loc.wallets.details_title,
      loc.pleasebackup.ask,
      [
        { text: loc.pleasebackup.ask_yes, onPress: () => resolve(true), style: 'default' },
        { text: loc.pleasebackup.ask_no, onPress: () => reject(new Error('User has denied saving the wallet backup.')) },
        { text: loc._.cancel, onPress: () => resolve(false), style: 'cancel' },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
};
