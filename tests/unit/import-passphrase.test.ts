import { Platform } from 'react-native';
import presentAlert, { runAfterAlertDismissed } from '../../components/Alert';
import prompt from '../../helpers/prompt';
import { createImportPasswordHandler, PASSPHRASE_CANCELLED, requestImportPassphrase } from '../../helpers/import-passphrase';
import loc from '../../loc';

jest.mock('../../components/Alert', () => ({
  __esModule: true,
  default: jest.fn(),
  runAfterAlertDismissed: jest.fn(() => false),
}));
jest.mock('../../helpers/prompt', () => ({ __esModule: true, default: jest.fn() }));

type Listener = () => void;

const createNavigation = () => {
  const listeners: Listener[] = [];
  const navigation = {
    navigate: jest.fn(),
    goBack: jest.fn(),
    addListener: jest.fn((_event: string, cb: Listener) => {
      listeners.push(cb);
      return () => {
        const i = listeners.indexOf(cb);
        if (i >= 0) listeners.splice(i, 1);
      };
    }),
  };
  const emitFocus = () => [...listeners].forEach(l => l());
  return {
    navigation: navigation as unknown as Parameters<typeof requestImportPassphrase>[0]['navigation'],
    raw: navigation,
    emitFocus,
    listeners,
  };
};

const flush = async (times = 10) => {
  for (let i = 0; i < times; i++) await new Promise(resolve => setTimeout(resolve, 0));
};

type AlertCall = {
  title?: string;
  message: string;
  buttons: { text: string; onPress?: () => void }[];
  options: { onDismiss?: () => void };
};

const lastAlert = () => {
  const calls = jest.mocked(presentAlert).mock.calls;
  return calls[calls.length - 1][0] as AlertCall;
};

const pressButton = (text: string) => {
  const button = lastAlert().buttons.find(b => b.text === text);
  if (!button) throw new Error(`button not found: ${text}`);
  button.onPress?.();
};

const scanCallback = (raw: { navigate: jest.Mock }) =>
  (jest.mocked(raw.navigate).mock.calls[0][1] as { onBarScanned: (data: string) => void }).onBarScanned;

const baseParams = (navigation: ReturnType<typeof createNavigation>['navigation']) => ({
  navigation,
  title: 'T',
  message: 'M',
  kind: 'passphrase' as const,
  isActive: () => true,
});

describe('import passphrase helper', () => {
  beforeAll(() => {
    // Animation frames are not driven by jest's fake timers here; a macrotask is close enough.
    (global as unknown as { requestAnimationFrame: (cb: () => void) => void }).requestAnimationFrame = cb => setTimeout(cb, 0);
  });

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(runAfterAlertDismissed).mockReturnValue(false);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('passphrase kind (BIP39 / SLIP39 / Electrum)', () => {
    it('offers scan and manual options with cancel on iOS', async () => {
      const { navigation } = createNavigation();
      const pending = requestImportPassphrase(baseParams(navigation));
      await flush();
      const alert = lastAlert();
      expect(alert.buttons.map(b => b.text)).toEqual([
        loc.wallets.import_passphrase_scan_qr,
        loc.wallets.import_passphrase_enter_manually,
        loc._.cancel,
      ]);
      expect(alert.message).toBe(loc.wallets.import_passphrase_source_message);
      pressButton(loc.wallets.import_passphrase_enter_manually);
      jest.mocked(prompt).mockResolvedValue('typed');
      await expect(pending).resolves.toBe('typed');
      expect(prompt).toHaveBeenCalledWith('T', 'M', {});
    });

    it('manual entry opens the existing prompt empty', async () => {
      const { navigation } = createNavigation();
      const pending = requestImportPassphrase(baseParams(navigation));
      await flush();
      pressButton(loc.wallets.import_passphrase_enter_manually);
      jest.mocked(prompt).mockResolvedValue('typed');
      await pending;
      expect(prompt).toHaveBeenCalledWith('T', 'M', {});
    });

    it('scanned QR text resolves immediately without opening any dialog', async () => {
      const { navigation, raw } = createNavigation();
      const pending = requestImportPassphrase(baseParams(navigation));
      await flush();
      pressButton(loc.wallets.import_passphrase_scan_qr);
      await flush();
      expect(raw.navigate).toHaveBeenCalledWith(
        'ScanQRCode',
        expect.objectContaining({ onBarScanned: expect.any(Function), rawText: true }),
      );

      const onBarScanned = scanCallback(raw);
      onBarScanned('scanned pass');
      onBarScanned('scanned pass'); // duplicate camera frames must not re-open dialogs

      await expect(pending).resolves.toBe('scanned pass');
      expect(prompt).not.toHaveBeenCalled();
      expect(jest.mocked(presentAlert).mock.calls).toHaveLength(1); // only the chooser
    });

    it('returns to the chooser when the scanner is dismissed without a result', async () => {
      const { navigation, emitFocus, listeners } = createNavigation();
      const pending = requestImportPassphrase(baseParams(navigation));
      await flush();
      pressButton(loc.wallets.import_passphrase_scan_qr);
      await flush();
      emitFocus(); // back on the import screen with no scan result
      await flush();
      expect(listeners).toHaveLength(0);
      expect(jest.mocked(presentAlert).mock.calls).toHaveLength(2);

      pressButton(loc.wallets.import_passphrase_enter_manually);
      jest.mocked(prompt).mockResolvedValue('typed');
      await expect(pending).resolves.toBe('typed');
    });

    it('shows a notice and returns to the chooser when the scan is empty', async () => {
      const { navigation, raw } = createNavigation();
      const pending = requestImportPassphrase(baseParams(navigation));
      await flush();
      pressButton(loc.wallets.import_passphrase_scan_qr);
      await flush();
      scanCallback(raw)('');
      await flush();
      expect(lastAlert().message).toBe(loc.wallets.import_passphrase_not_found);
      expect(prompt).not.toHaveBeenCalled();

      pressButton(loc.wallets.import_passphrase_enter_manually);
      jest.mocked(prompt).mockResolvedValue('typed');
      await expect(pending).resolves.toBe('typed');
    });

    it('dismissing the chooser rejects with the cancel error', async () => {
      const { navigation } = createNavigation();
      const pending = requestImportPassphrase(baseParams(navigation));
      await flush();
      lastAlert().options.onDismiss?.();
      await expect(pending).rejects.toThrow(PASSPHRASE_CANCELLED);
      expect(prompt).not.toHaveBeenCalled();
    });

    it('Android chooser has no cancel button and cancels through onDismiss', async () => {
      const replaced = jest.replaceProperty(Platform, 'OS', 'android');
      try {
        const { navigation } = createNavigation();
        const pending = requestImportPassphrase(baseParams(navigation));
        await flush();
        expect(lastAlert().buttons.map(b => b.text)).toEqual([
          loc.wallets.import_passphrase_scan_qr,
          loc.wallets.import_passphrase_enter_manually,
        ]);
        expect(lastAlert().options).toEqual(expect.objectContaining({ onDismiss: expect.any(Function) }));
        lastAlert().options.onDismiss?.();
        await expect(pending).rejects.toThrow(PASSPHRASE_CANCELLED);
      } finally {
        replaced.restore();
      }
    });

    it('waits for a visible alert to dismiss before showing the chooser', async () => {
      let dismissed: (() => void) | undefined;
      jest.mocked(runAfterAlertDismissed).mockImplementation(cb => {
        dismissed = cb as () => void;
        return true;
      });
      const { navigation } = createNavigation();
      requestImportPassphrase(baseParams(navigation));
      await flush();
      expect(presentAlert).not.toHaveBeenCalled();
      dismissed?.();
      await flush();
      expect(presentAlert).toHaveBeenCalledTimes(1);
    });

    it('stops waiting for a stale alert flag after the timeout', async () => {
      jest.useFakeTimers();
      jest.mocked(runAfterAlertDismissed).mockReturnValue(true); // callback never fires
      const { navigation } = createNavigation();
      requestImportPassphrase(baseParams(navigation));
      await jest.advanceTimersByTimeAsync(4999);
      expect(presentAlert).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      expect(presentAlert).toHaveBeenCalledTimes(1);
    });

    it('aborts without showing dialogs once the screen is gone', async () => {
      const { navigation } = createNavigation();
      await expect(requestImportPassphrase({ ...baseParams(navigation), isActive: () => false })).rejects.toThrow(PASSPHRASE_CANCELLED);
      expect(presentAlert).not.toHaveBeenCalled();
      expect(prompt).not.toHaveBeenCalled();
    });
  });

  describe('password kind (BIP38 / AEZEED)', () => {
    it('opens the prompt directly without the scan/manual chooser', async () => {
      const { navigation } = createNavigation();
      jest.mocked(prompt).mockResolvedValue('secret');
      await expect(requestImportPassphrase({ ...baseParams(navigation), kind: 'password' })).resolves.toBe('secret');
      expect(presentAlert).not.toHaveBeenCalled();
      expect(prompt).toHaveBeenCalledWith('T', 'M', {});
    });

    it('rejects with the cancel error when the prompt is cancelled', async () => {
      const { navigation } = createNavigation();
      jest.mocked(prompt).mockRejectedValue(new Error(PASSPHRASE_CANCELLED));
      await expect(requestImportPassphrase({ ...baseParams(navigation), kind: 'password' })).rejects.toThrow(PASSPHRASE_CANCELLED);
    });
  });

  describe('createImportPasswordHandler', () => {
    it('resolves, reports the result, and does not go back', async () => {
      const { navigation, raw } = createNavigation();
      const onResult = jest.fn();
      const handler = createImportPasswordHandler({ navigation, isActive: () => true, onResult });
      jest.mocked(prompt).mockResolvedValue('secret');
      await expect(handler('T', 'M', 'password')).resolves.toBe('secret');
      expect(onResult).toHaveBeenCalledWith('secret');
      expect(raw.goBack).not.toHaveBeenCalled();
    });

    it('defaults to the password kind when no kind is given', async () => {
      const { navigation } = createNavigation();
      const handler = createImportPasswordHandler({ navigation, isActive: () => true, onResult: jest.fn() });
      jest.mocked(prompt).mockResolvedValue('secret');
      await handler('', 'enter password');
      expect(presentAlert).not.toHaveBeenCalled();
      expect(prompt).toHaveBeenCalledWith('', 'enter password', {});
    });

    it('goes back when the user cancels and the screen is still mounted', async () => {
      const { navigation, raw } = createNavigation();
      const onResult = jest.fn();
      const handler = createImportPasswordHandler({ navigation, isActive: () => true, onResult });
      jest.mocked(prompt).mockRejectedValue(new Error(PASSPHRASE_CANCELLED));
      await expect(handler('T', 'M', 'password')).rejects.toThrow(PASSPHRASE_CANCELLED);
      expect(raw.goBack).toHaveBeenCalledTimes(1);
      expect(onResult).not.toHaveBeenCalled();
    });

    it('does not go back when the cancel happens after unmount', async () => {
      const { navigation, raw } = createNavigation();
      let mounted = true;
      const handler = createImportPasswordHandler({ navigation, isActive: () => mounted, onResult: jest.fn() });
      mounted = false;
      await expect(handler('T', 'M', 'passphrase')).rejects.toThrow(PASSPHRASE_CANCELLED);
      expect(raw.goBack).not.toHaveBeenCalled();
      expect(presentAlert).not.toHaveBeenCalled();
    });

    it('does not go back on non-cancel errors', async () => {
      const { navigation, raw } = createNavigation();
      const handler = createImportPasswordHandler({ navigation, isActive: () => true, onResult: jest.fn() });
      jest.mocked(prompt).mockRejectedValue(new Error('boom'));
      await expect(handler('T', 'M', 'password')).rejects.toThrow('boom');
      expect(raw.goBack).not.toHaveBeenCalled();
    });

    it('shares one in-flight dialog flow between overlapping requests', async () => {
      const { navigation } = createNavigation();
      const handler = createImportPasswordHandler({ navigation, isActive: () => true, onResult: jest.fn() });
      jest.mocked(prompt).mockResolvedValue('once');
      const first = handler('T', 'M', 'password');
      const second = handler('T', 'M', 'password');
      expect(second).toBe(first);
      await expect(first).resolves.toBe('once');
      expect(prompt).toHaveBeenCalledTimes(1);
    });

    it('starts a new flow after the previous one settles', async () => {
      const { navigation } = createNavigation();
      const handler = createImportPasswordHandler({ navigation, isActive: () => true, onResult: jest.fn() });
      jest.mocked(prompt).mockResolvedValueOnce('a').mockResolvedValueOnce('b');
      await expect(handler('T', 'M', 'password')).resolves.toBe('a');
      await expect(handler('T', 'M', 'password')).resolves.toBe('b');
      expect(prompt).toHaveBeenCalledTimes(2);
    });
  });
});
