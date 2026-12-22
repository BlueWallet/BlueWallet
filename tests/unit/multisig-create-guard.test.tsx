import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import WalletsAddMultisigStep2 from '../../screen/wallets/addMultisigStep2';
import prompt from '../../helpers/prompt';
import confirm from '../../helpers/confirm';
import { runAfterAlertDismissed } from '../../components/Alert';

let preventRemove = false;
let removeCallback: (event: any) => void = () => {};
const dispatch = jest.fn();
const parentGoBack = jest.fn();
const addAndSaveWallet = jest.fn();
let routeParams: any = {};
const navigation = {
  dispatch,
  getParent: () => ({ goBack: parentGoBack }),
  navigate: jest.fn(),
  setParams: jest.fn((params: any) => Object.assign(routeParams, params)),
};

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => navigation,
  useRoute: () => ({ params: routeParams }),
  useFocusEffect: (callback: () => void) => {
    require('react').useEffect(callback, [callback]);
  },
  usePreventRemove: (prevent: boolean, callback: (event: any) => void) => {
    preventRemove = prevent;
    removeCallback = callback;
  },
}));
jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({ addAndSaveWallet, sleep: async () => {}, setSharedCosigner: jest.fn() }),
}));
jest.mock('../../hooks/context/useSettings', () => ({ useSettings: () => ({ isElectrumDisabled: true, isPrivacyBlurEnabled: false }) }));
jest.mock('../../hooks/useScreenProtect', () => ({
  useScreenProtect: () => ({ enableScreenProtect: jest.fn(), disableScreenProtect: jest.fn() }),
}));
jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: { elevated: '#fff' } }) }));
jest.mock('../../components/Button', () => {
  const React = require('react');
  const { Pressable } = require('react-native');
  return ({ onPress, testID }: any) => React.createElement(Pressable, { onPress, testID });
});
jest.mock('../../helpers/confirm', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../helpers/prompt', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../components/Alert', () => ({ __esModule: true, default: jest.fn(), runAfterAlertDismissed: jest.fn(() => false) }));
jest.mock('../../components/AnimatedCollapsible', () => () => null);
jest.mock('../../components/MultipleStepsListItem', () => ({
  __esModule: true,
  default: () => null,
  MultipleStepsListItemButtonType: {},
  MultipleStepsListItemDashType: {},
}));
jest.mock('../../blue_modules/hapticFeedback', () => ({
  __esModule: true,
  default: jest.fn(),
  HapticFeedbackTypes: { NotificationSuccess: 'success' },
}));
jest.mock('../../class/wallets/multisig-hd-wallet', () => ({
  MultisigHDWallet: class {
    static FORMAT_P2WSH = 'native';
    static PATH_NATIVE_SEGWIT = 'path';

    static isXpubValid() {
      return true;
    }

    static isXpubForMultisig() {
      return true;
    }

    setM() {}
    setNativeSegwit() {}
    setDerivationPath() {}
    setLabel() {}
  },
}));

describe('multisig creation removal guard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    preventRemove = false;
    routeParams = { m: 0, n: 0, walletLabel: 'test', format: 'native' };
    (confirm as jest.Mock).mockResolvedValue(false);
  });

  it('blocks back during save and replays the successful close', async () => {
    let finishSave: () => void = () => {};
    addAndSaveWallet.mockImplementation(
      (_wallet: unknown, _importWasBBQR: boolean, onSaved: () => void) =>
        new Promise<void>(resolve => {
          finishSave = () => { onSaved(); resolve(); };
        }),
    );
    const screen = render(<WalletsAddMultisigStep2 />);
    expect(preventRemove).toBe(false);
    await act(async () => {
      fireEvent.press(screen.getByTestId('CreateButton'));
    });
    await waitFor(() => expect(addAndSaveWallet).toHaveBeenCalled());
    expect(preventRemove).toBe(true);
    const action = { type: 'GO_BACK' };
    act(() => removeCallback({ data: { action } }));
    expect(dispatch).not.toHaveBeenCalled();
    await act(async () => finishSave());
    expect(parentGoBack).toHaveBeenCalled();
    act(() => removeCallback({ data: { action } }));
    expect(dispatch).toHaveBeenCalledWith(action);
  });

  it('closes after the save even if background wallet refresh is still running', async () => {
    let markSaved: () => void = () => {};
    addAndSaveWallet.mockImplementation((_wallet: unknown, _importWasBBQR: boolean, onSaved: () => void) => {
      markSaved = onSaved;
      return new Promise<void>(() => {});
    });
    const screen = render(<WalletsAddMultisigStep2 />);
    await act(async () => { fireEvent.press(screen.getByTestId('CreateButton')); });
    await waitFor(() => expect(addAndSaveWallet).toHaveBeenCalled());
    expect(parentGoBack).not.toHaveBeenCalled();
    act(() => markSaved());
    expect(parentGoBack).toHaveBeenCalledTimes(1);
  });

  it('waits for the success alert to close before leaving', async () => {
    let dismissAlert: () => void = () => {};
    (runAfterAlertDismissed as jest.Mock).mockImplementationOnce(callback => { dismissAlert = callback; return true; });
    addAndSaveWallet.mockImplementation(async (_wallet: unknown, _importWasBBQR: boolean, onSaved: () => void) => { onSaved(); });
    const screen = render(<WalletsAddMultisigStep2 />);
    await act(async () => { fireEvent.press(screen.getByTestId('CreateButton')); });
    expect(parentGoBack).not.toHaveBeenCalled();
    act(() => dismissAlert());
    expect(parentGoBack).toHaveBeenCalledTimes(1);
  });

  it('allows a confirmed exit while saving is stuck without navigating again after completion', async () => {
    let finishSave: () => void = () => {};
    addAndSaveWallet.mockImplementation(
      (_wallet: unknown, _importWasBBQR: boolean, onSaved: () => void) =>
        new Promise<void>(resolve => {
          finishSave = () => { onSaved(); resolve(); };
        }),
    );
    (confirm as jest.Mock).mockResolvedValue(true);
    const screen = render(<WalletsAddMultisigStep2 />);
    await act(async () => {
      fireEvent.press(screen.getByTestId('CreateButton'));
    });
    await waitFor(() => expect(addAndSaveWallet).toHaveBeenCalled());
    const action = { type: 'GO_BACK' };
    await act(async () => {
      removeCallback({ data: { action } });
    });
    expect(confirm).toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith(action);
    await act(async () => finishSave());
    expect(parentGoBack).not.toHaveBeenCalled();
  });

  it('restores the form if storage reports a duplicate wallet', async () => {
    addAndSaveWallet.mockResolvedValueOnce(undefined);
    const screen = render(<WalletsAddMultisigStep2 />);
    await act(async () => { fireEvent.press(screen.getByTestId('CreateButton')); });
    await waitFor(() => expect(addAndSaveWallet).toHaveBeenCalled());
    expect(preventRemove).toBe(false);
    expect(screen.getByTestId('CreateButton')).toBeTruthy();
    expect(parentGoBack).not.toHaveBeenCalled();
  });

  it('allows leaving again if saving the wallet fails', async () => {
    addAndSaveWallet.mockRejectedValueOnce(new Error('save failed'));
    const screen = render(<WalletsAddMultisigStep2 />);
    await act(async () => {
      fireEvent.press(screen.getByTestId('CreateButton'));
    });
    await waitFor(() => expect(addAndSaveWallet).toHaveBeenCalled());
    await waitFor(() => expect(preventRemove).toBe(false));
    expect(parentGoBack).not.toHaveBeenCalled();
  });

  it('allows back navigation during cosigner import prompts', async () => {
    let cancelPrompt: (error: Error) => void = () => {};
    (prompt as jest.Mock).mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          cancelPrompt = reject;
        }),
    );
    routeParams = { ...routeParams, sheetAction: 'importMnemonic', sheetImportText: 'xpub-test' };
    render(<WalletsAddMultisigStep2 />);
    await waitFor(() => expect(prompt).toHaveBeenCalled());
    expect(preventRemove).toBe(false);
    await act(async () => cancelPrompt(new Error('cancelled')));
  });
});
