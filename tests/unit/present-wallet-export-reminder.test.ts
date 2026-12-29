import { Alert } from 'react-native';
import { presentWalletExportReminder } from '../../helpers/presentWalletExportReminder';
import loc from '../../loc';

describe('presentWalletExportReminder', () => {
  it('tells a dismissal apart from the two answers', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

    const cancelled = presentWalletExportReminder();
    alert.mock.calls[0][2]?.find(button => button.style === 'cancel')?.onPress?.();
    await expect(cancelled).resolves.toBe(false);

    const dismissed = presentWalletExportReminder();
    alert.mock.calls[1][3]?.onDismiss?.(); // android: a tap outside or the back button
    await expect(dismissed).resolves.toBe(false);

    // the callers take anything falsy for a dismissal, so the two answers must stay apart from it
    const saved = presentWalletExportReminder();
    alert.mock.calls[2][2]?.find(button => button.text === loc.pleasebackup.ask_yes)?.onPress?.();
    await expect(saved).resolves.toBe(true);

    const notSaved = presentWalletExportReminder();
    alert.mock.calls[3][2]?.find(button => button.text === loc.pleasebackup.ask_no)?.onPress?.();
    await expect(notSaved).rejects.toThrow();
  });
});
