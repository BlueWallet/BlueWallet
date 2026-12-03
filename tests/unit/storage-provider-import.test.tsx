import React, { useContext } from 'react';
import { act, renderHook } from '@testing-library/react-native';
import { BlueApp } from '../../class/blue-app';
import { LightningCustodianWallet } from '../../class/wallets/lightning-custodian-wallet';
import { StorageContext, StorageProvider } from '../../components/Context/StorageProvider';
import * as BlueElectrum from '../../blue_modules/BlueElectrum';
import { majorTomToGroundControl } from '../../blue_modules/notifications';
import presentAlert from '../../components/Alert';

jest.mock('../../blue_modules/BlueElectrum', () => ({ isDisabled: jest.fn() }));
jest.mock('../../blue_modules/notifications', () => ({ majorTomToGroundControl: jest.fn(async () => undefined) }));
jest.mock('../../blue_modules/arkade-background', () => ({ registerArkBackgroundTask: jest.fn(), stopArkBackgroundTask: jest.fn() }));
jest.mock('../../blue_modules/start-and-decrypt', () => ({ startAndDecrypt: jest.fn() }));
jest.mock('../../components/Alert', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../NavigationService', () => ({ navigationRef: { current: null } }));
jest.mock('../../blue_modules/hapticFeedback', () => ({ __esModule: true, default: jest.fn(), HapticFeedbackTypes: {} }));

describe('Saving imported wallets', () => {
  const storage = BlueApp.getInstance();
  beforeEach(() => {
    jest.clearAllMocks();
    storage.wallets = [];
    jest.spyOn(storage, 'saveToDisk').mockResolvedValue();
  });
  afterEach(() => jest.restoreAllMocks());

  it.each([true, false])('preserves the offline preference (%s) when saving an imported wallet', async offline => {
    jest.mocked(BlueElectrum.isDisabled).mockResolvedValue(offline);
    const wallet = new LightningCustodianWallet();
    wallet.setSecret('lndhub://test-login:test-password');
    wallet.setBaseURI('https://lndhub.invalid');
    const fetchBalance = jest.spyOn(wallet, 'fetchBalance').mockResolvedValue();
    const { result } = renderHook(() => useContext(StorageContext)!, {
      wrapper: ({ children }) => <StorageProvider>{children}</StorageProvider>,
    });
    await act(async () => result.current.addAndSaveWallet(wallet));

    expect(storage.saveToDisk).toHaveBeenCalledTimes(1);
    expect(result.current.wallets).toContain(wallet);
    expect(presentAlert).toHaveBeenCalledTimes(1);
    expect(fetchBalance).toHaveBeenCalledTimes(offline ? 0 : 1);
    expect(majorTomToGroundControl).toHaveBeenCalledTimes(offline ? 0 : 1);
  });
});
