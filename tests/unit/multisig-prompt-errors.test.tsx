import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import AddMultisigStep2 from '../../screen/wallets/addMultisigStep2';
import ViewEditMultisigCosigners from '../../screen/wallets/ViewEditMultisigCosigners';
import prompt from '../../helpers/prompt';
import presentAlert from '../../components/Alert';
import loc from '../../loc';
import { retainScanResult } from '../../hooks/useScanQRCode';

const mnemonic = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const params: Record<string, any> = {};
const navigation = {
  setOptions: jest.fn(),
  setParams: jest.fn((updates: object) => Object.assign(params, updates)),
  navigate: jest.fn(),
  dispatch: jest.fn(),
  goBack: jest.fn(),
};

jest.mock('../../hooks/useScanQRCode', () => ({ takeScanResult: jest.fn(() => mnemonic) }));
jest.mock('../../helpers/prompt', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../components/Alert', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock('../../hooks/context/useStorage', () => ({ useStorage: () => ({ wallets: [], setWalletsWithNewOrder: jest.fn() }) }));
jest.mock('../../hooks/context/useSettings', () => ({ useSettings: () => ({}) }));
jest.mock('../../hooks/useBiometrics', () => ({ useBiometrics: () => ({ isBiometricUseCapableAndEnabled: jest.fn() }) }));
jest.mock('../../hooks/useScreenProtect', () => ({
  useScreenProtect: () => ({ enableScreenProtect: jest.fn(), disableScreenProtect: jest.fn() }),
}));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => navigation,
  useRoute: () => ({ params }),
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
  usePreventRemove: () => {},
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../components/Button', () => 'Button');
jest.mock('../../components/Icon', () => 'Icon');
jest.mock('../../components/MultipleStepsListItem', () => ({
  __esModule: true,
  default: 'MultipleStepsListItem',
  MultipleStepsListItemButtonType: {},
  MultipleStepsListItemDashType: {},
}));

describe('multisig prompt failures', () => {
  beforeEach(() => {
    Object.keys(params).forEach(key => delete params[key]);
    Object.assign(params, {
      m: 2,
      n: 0,
      walletLabel: 'test',
      format: 'p2wsh',
      walletID: 'test',
      sheetAction: 'importMnemonic',
      sheetImportText: mnemonic,
      sheetImportResultId: 'scan-result-id',
      sheetAskPassphrase: true,
    });
    jest.resetAllMocks();
    navigation.setParams.mockImplementation((updates: object) => Object.assign(params, updates));
  });

  it.each([
    ['add cosigner', AddMultisigStep2, 'CreateButton'],
    ['edit cosigner', ViewEditMultisigCosigners, 'VaultCosignersSave'],
  ])('clears loading and reports a prompt failure when importing from the sheet: %s', async (_name, Component, testID) => {
    if (Component === ViewEditMultisigCosigners) params.sheetImportResultId = retainScanResult(mnemonic);
    jest.mocked(prompt).mockRejectedValueOnce(new Error(loc.errors.prompt_failed));
    const screen = render(<Component />);
    await waitFor(() => expect(presentAlert).toHaveBeenCalledWith({ message: loc.errors.prompt_failed }));
    expect(screen.getByTestId(testID)).toBeTruthy();
  });

  it.each([
    ['add cosigner', AddMultisigStep2, 'CreateButton'],
    ['edit cosigner', ViewEditMultisigCosigners, 'VaultCosignersSave'],
  ])('clears loading without an alert when the prompt is cancelled: %s', async (_name, Component, testID) => {
    if (Component === ViewEditMultisigCosigners) params.sheetImportResultId = retainScanResult(mnemonic);
    jest.mocked(prompt).mockRejectedValueOnce(new Error('Cancel Pressed'));
    const screen = render(<Component />);
    await waitFor(() => {
      expect(prompt).toHaveBeenCalled();
      expect(screen.getByTestId(testID)).toBeTruthy();
    });
    expect(presentAlert).not.toHaveBeenCalled();
  });
});
