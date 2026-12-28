import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import { ThemeProvider } from '@react-navigation/native';
import LNDViewInvoice from '../../screen/lnd/lndViewInvoice';
import { BlueDefaultTheme } from '../../components/themes';
import { LightningArkWallet } from '../../class/wallets/lightning-ark-wallet';
import loc from '../../loc';

const wallet = new LightningArkWallet();
wallet.setSecret('arkade://abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');

const ROW = { txid: 'swap-rfq:q', type: 'payment_request', ispaid: false, value: -1000, timestamp: 1_700_000_000, expire_time: 3600 };

const mockSetParams = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ setParams: mockSetParams, navigate: () => {}, goBack: () => {} }),
    useRoute: () => ({ params: { walletID: wallet.getID(), invoice: ROW }, name: 'LNDViewInvoice' }),
    useLocale: () => ({ direction: 'ltr' }),
  };
});
jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({ wallets: [wallet], fetchAndSaveWalletTransactions: async () => {} }),
}));
jest.mock('../../screen/send/success', () => ({ SuccessView: () => null }));
jest.mock('../../components/SafeAreaScrollView', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
const mockAlert = jest.fn();
jest.mock('../../components/Alert', () => (options: unknown) => mockAlert(options));
jest.mock('../../blue_modules/hapticFeedback', () => ({
  __esModule: true,
  default: () => {},
  HapticFeedbackTypes: { NotificationError: 'NotificationError', NotificationSuccess: 'NotificationSuccess' },
}));

const renderWith = (outcome: string) => {
  jest.spyOn(wallet, 'getSwapById').mockReturnValue({ id: 'rfq:q', outcome, record: { refundLocktime: 1_700_000_000 } } as any);
  return render(
    <ThemeProvider value={BlueDefaultTheme}>
      <LNDViewInvoice />
    </ThemeProvider>,
  );
};

describe('LNDViewInvoice recovery of an Arkade send', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(wallet, 'subscribeToSwapEvents').mockReturnValue(() => {});
    mockAlert.mockClear();
  });
  afterEach(() => jest.restoreAllMocks());

  it('offers recovery for a failed send, saying it failed', () => {
    const screen = renderWith('failed');
    expect(screen.getByText(loc.lndViewInvoice.payment_failed)).toBeTruthy();
    expect(screen.getByText(loc.lndViewInvoice.recover_funds)).toBeTruthy();
  });

  it.each(['paid', 'refunded'])('offers none for a %s send', outcome => {
    expect(renderWith(outcome).queryByText(loc.lndViewInvoice.recover_funds)).toBeNull();
  });

  it('replaces the button with the refunded message once recovered, though the swap still reads failed', async () => {
    jest.spyOn(wallet, 'recoverSwap').mockResolvedValue({ recovered: true } as any);
    const screen = renderWith('failed');

    fireEvent.press(screen.getByText(loc.lndViewInvoice.recover_funds));

    await waitFor(() => expect(screen.getByText(loc.lndViewInvoice.payment_refunded)).toBeTruthy());
    expect(screen.queryByText(loc.lndViewInvoice.recover_funds)).toBeNull();
  });

  it('keeps the button when the round did not include this swap', async () => {
    jest.spyOn(wallet, 'recoverSwap').mockResolvedValue({ recovered: false } as any);
    const screen = renderWith('failed');

    fireEvent.press(screen.getByText(loc.lndViewInvoice.recover_funds));

    await waitFor(() => expect(mockAlert).toHaveBeenCalledWith({ message: loc.lndViewInvoice.recovery_deferred }));
    await waitFor(() => expect(screen.getByText(loc.lndViewInvoice.recover_funds)).toBeTruthy());
  });

  it('keeps the button when there is nothing to recover', async () => {
    jest
      .spyOn(wallet, 'recoverSwap')
      .mockRejectedValue(Object.assign(new Error('refused'), { name: 'SwapDriveRefusedError', reason: 'nothing-swept' }));
    const screen = renderWith('failed');

    fireEvent.press(screen.getByText(loc.lndViewInvoice.recover_funds));

    await waitFor(() => expect(mockAlert).toHaveBeenCalledWith({ message: loc.lndViewInvoice.recovery_nothing_to_recover }));
    await waitFor(() => expect(screen.getByText(loc.lndViewInvoice.recover_funds)).toBeTruthy());
  });
});
