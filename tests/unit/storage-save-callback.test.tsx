import { useContext } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { BlueApp } from '../../class/blue-app';
import * as ur from '../../blue_modules/ur';
import { SegwitBech32Wallet } from '../../class/wallets/segwit-bech32-wallet';
import { StorageContext, StorageProvider } from '../../components/Context/StorageProvider';

jest.mock('../../blue_modules/hapticFeedback', () => ({
  __esModule: true,
  default: jest.fn(),
  HapticFeedbackTypes: { NotificationSuccess: 'success', NotificationError: 'error', ImpactHeavy: 'heavy' },
}));
jest.mock('../../components/Alert', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../blue_modules/notifications', () => ({ majorTomToGroundControl: jest.fn(async () => {}), unsubscribe: jest.fn() }));

describe('wallet save completion', () => {
  it('notifies after persistence without waiting for the network refresh', async () => {
    const wallet = new SegwitBech32Wallet();
    await wallet.generate();
    let finishRefresh: () => void = () => {};
    jest.spyOn(wallet, 'fetchBalance').mockImplementation(
      () =>
        new Promise<void>(resolve => {
          finishRefresh = resolve;
        }),
    );
    const onSaved = jest.fn();
    const { result } = renderHook(() => useContext(StorageContext)!, { wrapper: StorageProvider });
    let saving: Promise<void> | undefined;
    act(() => {
      saving = result.current.addAndSaveWallet(wallet, false, onSaved);
    });
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(wallet.fetchBalance).toHaveBeenCalledTimes(1);
    await act(async () => {
      finishRefresh();
      await saving;
    });
  });

  it('preserves the BBQr import flag when reporting a successful save', async () => {
    const wallet = new SegwitBech32Wallet();
    await wallet.generate();
    jest.spyOn(wallet, 'fetchBalance').mockResolvedValue(undefined);
    const markBBQR = jest.spyOn(ur, 'setWalletIdMustUseBBQR').mockResolvedValue(undefined);
    const onSaved = jest.fn();
    const { result } = renderHook(() => useContext(StorageContext)!, { wrapper: StorageProvider });
    await act(async () => { await result.current.addAndSaveWallet(wallet, true, onSaved); });
    expect(markBBQR).toHaveBeenCalledWith(wallet.getID());
    expect(onSaved).toHaveBeenCalledTimes(1);
    markBBQR.mockRestore();
  });

  it('does not report a successful save if persistence fails', async () => {
    const wallet = new SegwitBech32Wallet();
    await wallet.generate();
    const save = jest.spyOn(BlueApp.getInstance(), 'saveToDisk').mockRejectedValueOnce(new Error('disk error'));
    const onSaved = jest.fn();
    const { result } = renderHook(() => useContext(StorageContext)!, { wrapper: StorageProvider });
    await act(async () => {
      await expect(result.current.addAndSaveWallet(wallet, false, onSaved)).rejects.toThrow('disk error');
    });
    expect(onSaved).not.toHaveBeenCalled();
    save.mockRestore();
  });
});
