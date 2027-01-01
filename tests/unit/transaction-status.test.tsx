import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import { _setSkipUpdateExchangeRate } from '../../blue_modules/currency';
import { WatchOnlyWallet } from '../../class/wallets/watch-only-wallet';
import TransactionStatus from '../../screen/transactions/TransactionStatus';
import Clipboard from '@react-native-clipboard/clipboard';

const mockUseScreenMenuActions = jest.fn();
const mockPresentShare = jest.fn((..._args: unknown[]) => Promise.resolve());
const mockSetOptions = jest.fn();
const mockAlert = jest.fn();
let mockLanguage = 'en';
jest.mock('../../components/Alert', () => ({ __esModule: true, default: (...args: unknown[]) => mockAlert(...args) }));
jest.mock('../../hooks/useScreenMenuActions', () => ({
  __esModule: true,
  default: (...args: unknown[]) => mockUseScreenMenuActions(...args),
}));
jest.mock('../../blue_modules/NativeMenuActionsEmitter', () => ({
  __esModule: true,
  default: { presentShare: (...args: unknown[]) => mockPresentShare(...args) },
}));
jest.mock('../../class/hd-segwit-bech32-transaction', () => ({
  HDSegwitBech32Transaction: jest.fn().mockImplementation(() => ({
    isToUsTransaction: jest.fn().mockResolvedValue(true),
    isOurTransaction: jest.fn().mockResolvedValue(true),
    getRemoteConfirmationsNum: jest.fn().mockResolvedValue(0),
    isSequenceReplaceable: jest.fn().mockResolvedValue(true),
    canBumpTx: jest.fn().mockResolvedValue(true),
    canCancelTx: jest.fn().mockResolvedValue(true),
  })),
}));

// TransactionStatus renders fiat amounts via satoshiToLocalCurrency(), which
// kicks off a real exchange-rate fetch when no rate is cached — leaving a TLS
// socket open after the run ("Jest did not exit one second after...").
_setSkipUpdateExchangeRate();

type MockStorage = {
  wallets: any[];
  txMetadata: Record<string, any>;
  counterpartyMetadata: Record<string, any>;
  fetchAndSaveWalletTransactions: jest.Mock;
  getTransactions: jest.Mock;
  saveToDisk: jest.Mock;
};

const mockFetchAndSaveWalletTransactions = jest.fn(() => Promise.resolve());
let mockStorageState: MockStorage = {
  wallets: [],
  txMetadata: {},
  counterpartyMetadata: {},
  fetchAndSaveWalletTransactions: mockFetchAndSaveWalletTransactions,
  getTransactions: jest.fn(() => Promise.resolve([])),
  saveToDisk: jest.fn(() => Promise.resolve()),
};

jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => mockStorageState,
}));

let mockWalletSubscribe: any = null;

jest.mock('../../hooks/useWalletSubscribe', () => ({
  __esModule: true,
  default: () => mockWalletSubscribe,
}));

let routeParams: any = { hash: 'mock-tx', walletID: 'mock-wallet', key: 'transaction-status-test' };

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useRoute: () => ({ params: routeParams, key: routeParams.key }),
    useNavigation: () => ({
      navigate: jest.fn(),
      setOptions: mockSetOptions,
      setParams: jest.fn(),
      goBack: jest.fn(),
      addListener: jest.fn(),
    }),
    useFocusEffect: (effect: () => void | (() => void)) => effect(),
  };
});

jest.mock('../../hooks/context/useSettings', () => ({
  useSettings: () => ({
    selectedBlockExplorer: { url: 'https://block.explorer' },
    language: mockLanguage,
  }),
}));

jest.mock('../../components/themes', () => ({
  useTheme: () => ({
    colors: {
      alternativeTextColor2: '#fff',
      alternativeTextColor: '#aaa',
      foregroundColor: '#fff',
      success: '#0f0',
      successCheck: '#0f0',
      feeText: '#888',
      lightButton: '#222',
      buttonTextColor: '#000',
      elevated: '#111',
      buttonDisabledBackgroundColor: '#333',
      background: '#000',
      lightBorder: '#333',
      customHeader: '#000',
      transactionSentColor: '#d0021b',
      transactionReceivedColor: '#1e8a6a',
      transactionPendingColor: '#f5a623',
      outgoingForegroundColor: '#d0021b',
      incomingForegroundColor: '#1e8a6a',
      outgoingBackgroundColor: '#330000',
      incomingBackgroundColor: '#003300',
      transactionPendingBackgroundColor: '#332200',
      cardSectionHeaderBackground: '#222',
      cardSectionBackground: '#111',
      cardBorderColor: '#333',
      transactionStateBumpButtonBackground: '#444',
      transactionStateCancelButtonBackground: '#444',
    },
  }),
}));

jest.mock('lottie-react-native', () => 'LottieView');
jest.mock('react-native-linear-gradient', () => 'LinearGradient');

jest.mock('../../components/BlueCard', () => {
  const { View } = require('react-native');
  return { __esModule: true, default: ({ children }: { children: React.ReactNode }) => <View>{children}</View> };
});
jest.mock('../../components/BlueText', () => {
  const { Text } = require('react-native');
  return { __esModule: true, default: ({ children }: { children: React.ReactNode }) => <Text>{children}</Text> };
});

jest.mock('../../components/Button', () => 'Button');
jest.mock('../../components/HandOffComponent', () => 'HandOffComponent');
jest.mock('../../components/HeaderRightButton', () => 'HeaderRightButton');
jest.mock('../../components/BlueSpacing', () => ({
  BlueSpacing10: 'BlueSpacing10',
  BlueSpacing20: 'BlueSpacing20',
}));
jest.mock('../../components/BlueLoading', () => ({ BlueLoading: 'BlueLoading' }));
jest.mock('../../components/SafeArea', () => ({ children }: { children: React.ReactNode }) => <>{children}</>);
jest.mock('../../components/SafeAreaScrollView', () => ({ children }: { children: React.ReactNode }) => <>{children}</>);

jest.mock('../../components/icons/TransactionIncomingIcon', () => 'TransactionIncomingIcon');
jest.mock('../../components/icons/TransactionOutgoingIcon', () => 'TransactionOutgoingIcon');
jest.mock('../../components/icons/TransactionPendingIcon', () => 'TransactionPendingIcon');

jest.mock('../../blue_modules/hapticFeedback', () => ({
  __esModule: true,
  default: jest.fn(),
  HapticFeedbackTypes: {
    ImpactLight: 'impactLight',
    NotificationSuccess: 'notificationSuccess',
    NotificationError: 'notificationError',
  },
}));

const mockPrompt = jest.fn();
jest.mock('../../helpers/prompt', () => ({
  __esModule: true,
  default: (...args: unknown[]) => mockPrompt(...args),
}));

jest.mock('../../blue_modules/BlueElectrum', () => ({
  multiGetTransactionByTxid: jest.fn((txids: string[]) =>
    Promise.resolve(Object.fromEntries(txids.map(txid => [txid, { hash: txid, value: 1200, confirmations: 1, vin: [], vout: [] }]))),
  ),
  getMempoolTransactionsByAddress: jest.fn(() => Promise.resolve([])),
  estimateFees: jest.fn(() => Promise.resolve({ fast: 1, medium: 1, slow: 1 })),
  getConfirmedBlockHeight: jest.fn(() => Promise.resolve({ height: 800000, tip: 800002 })),
  getBlockTimestamps: jest.fn((heights: number[]) => Promise.resolve(Object.fromEntries(heights.map((h: number) => [h, 1700000000])))),
}));

jest.mock('../../loc', () => ({
  __esModule: true,
  default: {
    formatString: (template: string, params: Record<string, any>) => {
      return Object.entries(params).reduce((acc, [key, value]) => acc.replace(`{${key}}`, String(value)), template);
    },
    transactions: {
      eta_10m: '10 minutes',
      eta_3h: '3 hours',
      eta_1d: '1 day',
      status_bump: 'Bump Fee',
      status_cancel: 'Cancel',
      details_title: 'Transaction Details',
      confirmations_lowercase: 'confirmations: {confirmations}',
      transaction_loading_error: 'loading error',
      transaction_not_available: 'not available',
      copy_link: 'copy link',
      to: 'to {counterparty}',
      from: 'from {counterparty}',
      details_to: 'To',
      details_from: 'From',
      txid: 'txid',
      details_copy_txid: 'Copy Transaction ID',
      details_received: 'received',
      details_sent: 'sent',
      details_inputs: 'inputs',
      details_outputs: 'outputs',
      details_inputs_count: 'Inputs ({count})',
      details_outputs_count: 'Outputs ({count})',
      details_address_poisoning_warning_title: 'Possible address poisoning',
      details_address_poisoning_warning: 'Do not copy addresses from this transaction.',
      details_share: 'Share Transaction',
      details_view_in_browser: 'view in browser',
      details_note: 'Note',
      details_add_note: 'Add note',
      details_section: 'Details',
      details_explorer: 'Explorer',
      details_network_fee: 'Network Fee',
      details_to_address: 'To',
      details_id: 'ID',
      details_fee_rate: 'Fee Rate',
      details_size: 'Size',
      details_virtual_size: 'Virtual Size',
      details_tx_hex: 'TX Hex',
      details_copy: 'Copy',
      details_advanced: 'Advanced',
      details_eta_analyzing: 'Analyzing...',
      pending: 'Pending',
      open_url_error: 'Unable to open URL',
      share_error: 'Unable to share',
      blocks_load_error: 'Could not load block details. Tap to try again.',
      blocks_confirmed_latest: 'Confirmed in the latest block ({blockHeight}).',
      blocks_confirmed_summary: 'Included in block {blockHeight}.',
      blocks_confirmed_fee_summary: 'With a size of {vsize} and a fee rate of {feeRate}, paying {fee} fee.',
    },
    send: {
      create_details: 'Details',
      create_fee: 'Fee',
      details_note_placeholder: 'Note to Self',
    },
    _: {
      ok: 'OK',
      cancel: 'Cancel',
      copied: 'Copied',
    },
  },
  formatBalance: (value: number | string, unit: string) => `${value} ${unit}`,
  formatBalanceWithoutSuffix: (value: number | string) => String(value),
}));

const mockTxBase = {
  hash: 'mock-tx',
  value: 1200,
  fee: 10,
  counterparty: undefined,
};

const setup = (confirmations: number, lastFetch: number, allowRBF = false, value = mockTxBase.value) => {
  let currentConfirmations = confirmations;
  let currentLastFetch = lastFetch;

  const walletMock = {
    getID: () => 'mock-wallet',
    getTransactions: jest.fn(() => [{ ...mockTxBase, value, confirmations: currentConfirmations }]),
    getLastTxFetch: jest.fn(() => currentLastFetch),
    allowRBF: jest.fn(() => allowRBF),
    preferredBalanceUnit: 'BTC',
  } as any;

  mockStorageState = {
    ...mockStorageState,
    wallets: [walletMock],
  };

  mockWalletSubscribe = walletMock;

  const view = render(<TransactionStatus />);

  const update = async (nextConfirmations: number, nextFetch: number) => {
    currentConfirmations = nextConfirmations;
    currentLastFetch = nextFetch;

    // Create a new proxy to simulate what useWalletSubscribe does when lastTxFetch changes
    mockWalletSubscribe = new Proxy(walletMock, {});

    mockStorageState = {
      ...mockStorageState,
      wallets: [walletMock],
    };
    view.rerender(<TransactionStatus />);
    await waitFor(() => {
      expect(walletMock.getTransactions).toHaveBeenCalled();
    });
    return view;
  };

  return { walletMock, view, update };
};

describe('TransactionStatus regression', () => {
  beforeEach(() => {
    mockStorageState = {
      wallets: [],
      txMetadata: {},
      counterpartyMetadata: {},
      fetchAndSaveWalletTransactions: mockFetchAndSaveWalletTransactions,
      getTransactions: jest.fn(() => Promise.resolve([])),
      saveToDisk: jest.fn(() => Promise.resolve()),
    };
    mockWalletSubscribe = null;
    routeParams = { hash: 'mock-tx', walletID: 'mock-wallet' };
    mockLanguage = 'en';
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('ignores a transaction left in merged route params for a different hash', () => {
    routeParams = { hash: 'new-tx', walletID: 'mock-wallet', tx: { hash: 'old-tx', value: 1000 } };
    render(<TransactionStatus />);

    expect(mockUseScreenMenuActions.mock.lastCall?.[0].shareTransaction).toBeUndefined();
    expect(mockUseScreenMenuActions.mock.lastCall?.[0].copyTransactionId).toBeUndefined();
  });

  it('updates the header after in-place transaction and language changes', async () => {
    const transaction = { ...mockTxBase, value: 1000, timestamp: 100 };
    routeParams.tx = transaction;
    const view = render(<TransactionStatus />);
    await waitFor(() => expect(mockSetOptions).toHaveBeenCalled());
    const initialHeader = mockSetOptions.mock.lastCall?.[0].headerTitle;
    expect(initialHeader().props.direction).toBe('received');
    transaction.value = -1000;
    transaction.timestamp = 200;
    view.rerender(<TransactionStatus />);
    await waitFor(() => expect(mockSetOptions.mock.lastCall?.[0].headerTitle).not.toBe(initialHeader));
    const updatedHeader = mockSetOptions.mock.lastCall?.[0].headerTitle;
    expect(updatedHeader().props.direction).toBe('sent');
    mockLanguage = 'es';
    view.rerender(<TransactionStatus />);
    await waitFor(() => expect(mockSetOptions.mock.lastCall?.[0].headerTitle).not.toBe(updatedHeader));
  });

  it('reports a share sheet failure with a share-specific message', async () => {
    mockPresentShare.mockRejectedValueOnce(new Error('presentation failed'));
    setup(3, 1000);
    await waitFor(() => expect(mockUseScreenMenuActions.mock.lastCall?.[0].shareTransaction).toEqual(expect.any(Function)));
    mockUseScreenMenuActions.mock.lastCall?.[0].shareTransaction();
    await waitFor(() => expect(mockAlert).toHaveBeenCalledWith({ message: 'Unable to share' }));
  });

  it('confirms copying transaction hex after advanced details are collapsed', async () => {
    const BlueElectrum = require('../../blue_modules/BlueElectrum');
    const originalImplementation = BlueElectrum.multiGetTransactionByTxid.getMockImplementation();
    (BlueElectrum.multiGetTransactionByTxid as jest.Mock).mockImplementation((ids: string[], verbose: boolean) =>
      Promise.resolve(
        Object.fromEntries(ids.map(id => [id, verbose ? { hash: id, value: 1200, confirmations: 1, vin: [], vout: [] } : 'deadbeef'])),
      ),
    );
    setup(3, 1000);
    await waitFor(() => expect(mockUseScreenMenuActions.mock.lastCall?.[0].toggleAdvancedDetails).toEqual(expect.any(Function)));
    act(() => mockUseScreenMenuActions.mock.lastCall?.[0].toggleAdvancedDetails());
    await waitFor(() => expect(mockUseScreenMenuActions.mock.lastCall?.[0].copyTransactionHex).toEqual(expect.any(Function)));
    act(() => mockUseScreenMenuActions.mock.lastCall?.[0].toggleAdvancedDetails());
    act(() => mockUseScreenMenuActions.mock.lastCall?.[0].copyTransactionHex());
    expect(Clipboard.setString).toHaveBeenCalledWith('deadbeef');
    expect(mockAlert).toHaveBeenCalledWith(expect.objectContaining({ message: 'Copied' }));
    BlueElectrum.multiGetTransactionByTxid.mockImplementation(originalImplementation);
  });

  it('re-fetches wallet transactions when lastTxFetch changes', async () => {
    const { view, update, walletMock } = setup(1, 1000);

    await waitFor(() => {
      expect(view.getByText('confirmations: 1')).toBeTruthy();
    });

    const initialCalls = walletMock.getTransactions.mock.calls.length;

    await update(4, 2000);

    await waitFor(() => {
      expect(walletMock.getTransactions).toHaveBeenCalledTimes(initialCalls + 1);
      expect(view.getByText('confirmations: 4')).toBeTruthy();
    });
  });

  it('when editing a note, passes current memo as default value in the input (not in alert message)', async () => {
    const existingMemo = 'My existing note';
    mockStorageState.txMetadata = { 'mock-tx': { memo: existingMemo } };
    const { view } = setup(1, 1000);

    await waitFor(
      () => {
        expect(view.getByText(existingMemo)).toBeTruthy();
      },
      { timeout: 3000 },
    );

    mockPrompt.mockResolvedValue(undefined);

    const noteText = view.getByText(existingMemo);
    fireEvent.press(noteText);

    await waitFor(() => {
      expect(mockPrompt).toHaveBeenCalledTimes(1);
    });

    expect(mockPrompt).toHaveBeenCalledWith(
      'Note to Self',
      '', // message empty so content is not in alert body
      { type: 'plain-text', defaultValue: existingMemo }, // defaultValue: pre-fill input for easy editing
    );
  });

  it('saves a note entered through the alert', async () => {
    mockPrompt.mockResolvedValue('Saved from alert');
    const { view } = setup(1, 1000);

    fireEvent.press(view.getByText('Add note'));

    await waitFor(() => {
      expect(mockStorageState.saveToDisk).toHaveBeenCalledTimes(1);
    });
    expect(mockStorageState.txMetadata['mock-tx']).toEqual({ memo: 'Saved from alert' });
  });

  it('renders while transaction metadata is still unavailable', async () => {
    mockStorageState = { ...mockStorageState, txMetadata: undefined } as unknown as MockStorage;

    const { view } = setup(1, 1000);

    await waitFor(() => {
      expect(view.getByText('received')).toBeTruthy();
    });
  });

  it('keeps a hash-only transaction on screen when electrum answers after the loading watchdog', async () => {
    const BlueElectrum = require('../../blue_modules/BlueElectrum');
    jest.useFakeTimers();
    (BlueElectrum.multiGetTransactionByTxid as jest.Mock).mockImplementationOnce(
      (txids: string[]) =>
        new Promise(resolve =>
          setTimeout(
            () => resolve(Object.fromEntries(txids.map(txid => [txid, { hash: txid, value: 1200, confirmations: 1, vin: [], vout: [] }]))),
            11000,
          ),
        ),
    );
    routeParams = { hash: 'mock-tx' };
    const view = render(<TransactionStatus />);

    await act(async () => {
      jest.advanceTimersByTime(10001);
    });
    expect(view.getByText('loading error')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await waitFor(() => {
      expect(view.getByText('confirmations: 1')).toBeTruthy();
    });
    expect(view.queryByText('loading error')).toBeNull();
    jest.useRealTimers();
  });

  it('keeps a hash-only transaction when the watchdog fires during the previous-output lookup', async () => {
    const BlueElectrum = require('../../blue_modules/BlueElectrum');
    jest.useFakeTimers();
    const row = { hash: 'mock-tx', value: 1200, confirmations: 1, vin: [{ txid: 'prev-tx', vout: 0 }], vout: [] };
    (BlueElectrum.multiGetTransactionByTxid as jest.Mock)
      // the tx itself lands just before the watchdog
      .mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve({ 'mock-tx': row }), 9999)))
      // the previous outputs land well after it
      .mockImplementationOnce(
        () =>
          new Promise(resolve =>
            setTimeout(() => resolve({ 'prev-tx': { vout: [{ value: 0.5, scriptPubKey: { addresses: ['bc1qprev'] } }] } }), 5000),
          ),
      );
    routeParams = { hash: 'mock-tx' };
    const view = render(<TransactionStatus />);

    await act(async () => {
      jest.advanceTimersByTime(10001);
    });
    expect(view.getByText('confirmations: 1')).toBeTruthy();
    expect(view.queryByText('loading error')).toBeNull();

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(view.getByText('confirmations: 1')).toBeTruthy();
    expect(view.queryByText('loading error')).toBeNull();
    expect(BlueElectrum.multiGetTransactionByTxid).toHaveBeenCalledTimes(2);
    jest.useRealTimers();
  });

  it('shows a hash-only transaction whose electrum row has no vin/vout instead of the loading error', async () => {
    const BlueElectrum = require('../../blue_modules/BlueElectrum');
    (BlueElectrum.multiGetTransactionByTxid as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({ 'mock-tx': { hash: 'mock-tx', value: 1200, confirmations: 1 } }),
    );
    routeParams = { hash: 'mock-tx' };
    const view = render(<TransactionStatus />);

    await waitFor(() => {
      expect(view.getByText('confirmations: 1')).toBeTruthy();
    });
    expect(view.queryByText('loading error')).toBeNull();
  });

  it('warns about address poisoning for a hash-only transaction once electrum has loaded it', async () => {
    const BlueElectrum = require('../../blue_modules/BlueElectrum');
    const ourAddress = 'bc1qr9xkxanfstzqpfd5ce0t3evwc45pnmsr2wua0h';
    const wallet = new WatchOnlyWallet();
    wallet.setSecret(ourAddress);
    mockStorageState = { ...mockStorageState, wallets: [wallet] };
    // real poisoning transaction 96e7a7a0...c419d8
    (BlueElectrum.multiGetTransactionByTxid as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({
        'mock-tx': {
          hash: 'mock-tx',
          value: 1200,
          confirmations: 1,
          vin: [{ addresses: ['bc1qr9wuw4zkjflet80lr9cr5ec8620c4fg52wua0h'] }],
          vout: [{ value: 0.00001, scriptPubKey: { addresses: [ourAddress] } }],
        },
      }),
    );
    routeParams = { hash: 'mock-tx' };
    const view = render(<TransactionStatus />);
    expect(view.queryByText(/Possible address poisoning/)).toBeNull();

    await waitFor(() => {
      expect(view.getByText(/Possible address poisoning/)).toBeTruthy();
    });
  });

  it('renders an Arkade row as received (not pending) and never queries Electrum for its synthetic id', async () => {
    const BlueElectrum = require('../../blue_modules/BlueElectrum');
    const arkRow = { txid: 'ark-deadbeef', type: 'bitcoind_tx', value: 1200, walletID: 'mock-wallet', timestamp: 1700000000 };
    routeParams = { tx: arkRow, hash: 'ark-deadbeef', walletID: 'mock-wallet' };

    const walletMock = {
      getID: () => 'mock-wallet',
      getTransactions: jest.fn(() => [arkRow]),
      getLastTxFetch: jest.fn(() => 1000),
      allowRBF: jest.fn(() => false),
      preferredBalanceUnit: 'BTC',
    } as any;
    mockStorageState = { ...mockStorageState, wallets: [walletMock] };
    mockWalletSubscribe = walletMock;

    const view = render(<TransactionStatus />);

    // #1: the row shows its real direction (received), not a false "Pending".
    await waitFor(() => {
      expect(view.getByText('received')).toBeTruthy();
    });
    // #1/#3: no "confirmations" sub-value for an off-chain row (would have rendered "NaN confirmations").
    expect(view.queryByText(/confirmations/)).toBeNull();
    // #2: the synthetic id is never handed to Electrum (the source of "hash ark-… not found").
    expect(BlueElectrum.multiGetTransactionByTxid).not.toHaveBeenCalled();
  });

  it('does not fetch block accordion data until the user expands it', async () => {
    const BlueElectrum = require('../../blue_modules/BlueElectrum');
    setup(3, 1000);

    await waitFor(() => {
      expect(BlueElectrum.getConfirmedBlockHeight).not.toHaveBeenCalled();
    });
  });

  it('registers available screen buttons as native menu commands and publishes toggle state', async () => {
    setup(3, 1000);

    await waitFor(() => {
      const handlers = mockUseScreenMenuActions.mock.lastCall?.[0];
      expect(handlers).toEqual(
        expect.objectContaining({
          copyTransactionId: expect.any(Function),
          openTransactionInExplorer: expect.any(Function),
          shareTransaction: expect.any(Function),
          editTransactionNote: expect.any(Function),
          toggleBlockDetails: expect.any(Function),
          toggleAdvancedDetails: expect.any(Function),
        }),
      );
    });
    expect(mockUseScreenMenuActions.mock.lastCall?.[2]).toEqual({
      toggleBlockDetails: { checked: false },
      toggleAdvancedDetails: { checked: false },
    });

    mockUseScreenMenuActions.mock.lastCall?.[0].shareTransaction();
    expect(mockPresentShare).toHaveBeenCalledWith('https://block.explorer/tx/mock-tx', 'Copy Transaction ID: mock-tx', 'Share Transaction');
  });

  it('removes fee-bump and cancel commands when a pending transaction becomes confirmed', async () => {
    const { update } = setup(0, 1000, true, -1200);

    await waitFor(() => {
      expect(mockUseScreenMenuActions.mock.lastCall?.[0]).toEqual(
        expect.objectContaining({
          bumpFeeRbf: expect.any(Function),
          bumpFeeCpfp: expect.any(Function),
          cancelTransaction: expect.any(Function),
        }),
      );
    });

    await update(1, 2000);

    await waitFor(() => {
      expect(mockUseScreenMenuActions.mock.lastCall?.[0]).toEqual(
        expect.objectContaining({
          bumpFeeRbf: undefined,
          bumpFeeCpfp: undefined,
          cancelTransaction: undefined,
        }),
      );
    });
  });

  it('fetches and shows block summary after expanding the accordion header', async () => {
    const BlueElectrum = require('../../blue_modules/BlueElectrum');
    const { view } = setup(3, 1000);

    await waitFor(() => {
      expect(view.getByText('confirmations: 3')).toBeTruthy();
    });

    fireEvent.press(view.getByText('received'));

    await waitFor(() => {
      expect(BlueElectrum.getConfirmedBlockHeight).toHaveBeenCalledWith('mock-tx');
      expect(BlueElectrum.getBlockTimestamps).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(view.getByText(/Included in block 800000\./)).toBeTruthy();
    });
  });

  it('does not refetch block data when collapsing and re-expanding', async () => {
    const BlueElectrum = require('../../blue_modules/BlueElectrum');
    const { view } = setup(3, 1000);

    await waitFor(() => {
      expect(view.getByText('received')).toBeTruthy();
    });

    fireEvent.press(view.getByText('received'));
    await waitFor(() => {
      expect(BlueElectrum.getConfirmedBlockHeight).toHaveBeenCalledTimes(1);
    });

    fireEvent.press(view.getByText('received'));
    fireEvent.press(view.getByText('received'));

    await waitFor(() => {
      expect(view.getByText(/Included in block 800000\./)).toBeTruthy();
    });
    expect(BlueElectrum.getConfirmedBlockHeight).toHaveBeenCalledTimes(1);
  });

  it('collapses accordion when navigating to another tx so Electrum is not auto-fetched', async () => {
    const BlueElectrum = require('../../blue_modules/BlueElectrum');
    const walletMock = {
      getID: () => 'mock-wallet',
      getTransactions: jest.fn(() => [
        { ...mockTxBase, hash: 'mock-tx', confirmations: 3 },
        { ...mockTxBase, hash: 'other-tx', confirmations: 5 },
      ]),
      getLastTxFetch: jest.fn(() => 1000),
      allowRBF: jest.fn(() => false),
      preferredBalanceUnit: 'BTC',
    } as any;
    routeParams = { hash: 'mock-tx', walletID: 'mock-wallet' };
    mockStorageState = { ...mockStorageState, wallets: [walletMock] };
    mockWalletSubscribe = walletMock;

    const view = render(<TransactionStatus />);

    await waitFor(() => {
      expect(view.getByText('received')).toBeTruthy();
    });

    fireEvent.press(view.getByText('received'));
    await waitFor(() => {
      expect(BlueElectrum.getConfirmedBlockHeight).toHaveBeenCalledTimes(1);
    });

    routeParams = { hash: 'other-tx', walletID: 'mock-wallet' };
    view.rerender(<TransactionStatus />);

    await act(async () => {
      await Promise.resolve();
    });

    expect(BlueElectrum.getConfirmedBlockHeight).toHaveBeenCalledTimes(1);
  });

  it('does not fetch block accordion data for off-chain Ark rows', async () => {
    const BlueElectrum = require('../../blue_modules/BlueElectrum');
    const arkRow = { txid: 'ark-deadbeef', type: 'bitcoind_tx', value: 1200, walletID: 'mock-wallet', timestamp: 1700000000 };
    routeParams = { tx: arkRow, hash: 'ark-deadbeef', walletID: 'mock-wallet' };

    const walletMock = {
      getID: () => 'mock-wallet',
      getTransactions: jest.fn(() => [arkRow]),
      getLastTxFetch: jest.fn(() => 1000),
      allowRBF: jest.fn(() => false),
      preferredBalanceUnit: 'BTC',
    } as any;
    mockStorageState = { ...mockStorageState, wallets: [walletMock] };
    mockWalletSubscribe = walletMock;

    const view = render(<TransactionStatus />);

    await waitFor(() => {
      expect(view.getByText('received')).toBeTruthy();
    });

    fireEvent.press(view.getByText('received'));

    await act(async () => {
      await Promise.resolve();
    });

    expect(BlueElectrum.getConfirmedBlockHeight).not.toHaveBeenCalled();
    expect(BlueElectrum.getBlockTimestamps).not.toHaveBeenCalled();
  });

  it('opens mempool.space when an unconfirmed tx cannot be sped up in-app', async () => {
    const { Linking } = require('react-native');
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);

    const walletMock = {
      getID: () => 'mock-wallet',
      getTransactions: jest.fn(() => [{ ...mockTxBase, confirmations: 0 }]),
      getLastTxFetch: jest.fn(() => 1000),
      allowRBF: jest.fn(() => false),
      preferredBalanceUnit: 'BTC',
      type: 'watchOnly',
    } as any;
    mockStorageState = { ...mockStorageState, wallets: [walletMock] };
    mockWalletSubscribe = walletMock;

    const view = render(<TransactionStatus />);

    await waitFor(() => {
      expect(view.getByText('Pending')).toBeTruthy();
      expect(view.getByText('Bump Fee')).toBeTruthy();
    });

    fireEvent.press(view.getByText('Bump Fee'));

    expect(openURL).toHaveBeenCalledWith('https://mempool.space/tx/mock-tx#accelerate&partnerCode=bluewallet');
    openURL.mockRestore();
  });

  it('warns about address poisoning for a lookalike sender but not for a normal transaction', async () => {
    const ourAddress = 'bc1qr9xkxanfstzqpfd5ce0t3evwc45pnmsr2wua0h';
    const lookalike = 'bc1qr9wuw4zkjflet80lr9cr5ec8620c4fg52wua0h';
    const unrelated = 'bc1qatswv5uv7qetzz4n8u9u2x2ckmaxvc8qng5s7r';
    const wallet = new WatchOnlyWallet();
    wallet.setSecret(ourAddress);
    mockStorageState = { ...mockStorageState, wallets: [wallet] };
    mockWalletSubscribe = wallet;

    const BlueElectrum = require('../../blue_modules/BlueElectrum');
    const originalImplementation = BlueElectrum.multiGetTransactionByTxid.getMockImplementation();

    const renderTransaction = async (from: string[], to: string[]) => {
      const vin = from.map(address => ({ addresses: [address] }));
      const vout = to.map(address => ({ value: 0.00001, scriptPubKey: { addresses: [address] } }));
      wallet._txs_by_external_index = { 0: [{ txid: 'mock-tx', confirmations: 1, inputs: vin, outputs: vout }] } as any;
      // the hash-only loader must see the same transaction, otherwise it overwrites the address list with an empty one
      (BlueElectrum.multiGetTransactionByTxid as jest.Mock).mockImplementation((txids: string[]) =>
        Promise.resolve(Object.fromEntries(txids.map(txid => [txid, { hash: txid, value: 1200, confirmations: 1, vin, vout }]))),
      );
      const view = render(<TransactionStatus />);
      await waitFor(() => expect(view.getByText('confirmations: 1')).toBeTruthy());
      return view;
    };

    try {
      // real poisoning transaction 96e7a7a0...c419d8
      const poisoned = await renderTransaction([lookalike], [ourAddress]);
      expect(poisoned.getByText(/Possible address poisoning/)).toBeTruthy();
      poisoned.unmount();

      // two coins spent from the same lookalike address are still one sender
      const repeatedInput = await renderTransaction([lookalike, lookalike], [ourAddress]);
      expect(repeatedInput.getByText(/Possible address poisoning/)).toBeTruthy();
      repeatedInput.unmount();

      const normal = await renderTransaction([unrelated], [ourAddress, 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4']);
      expect(normal.queryByText(/Possible address poisoning/)).toBeNull();
      normal.unmount();

      const plainReceive = await renderTransaction([unrelated], [ourAddress]);
      expect(plainReceive.queryByText(/Possible address poisoning/)).toBeNull();
    } finally {
      BlueElectrum.multiGetTransactionByTxid.mockImplementation(originalImplementation);
    }
  });
});
