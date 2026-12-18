import React from 'react';
import { render, waitFor } from '@testing-library/react-native';

import { ThemeProvider } from '@react-navigation/native';
import ReceiveDetails from '../../screen/receive/ReceiveDetails';
import { BlueDefaultTheme } from '../../components/themes';
import { HDSegwitBech32Wallet } from '../../class/wallets/hd-segwit-bech32-wallet';
import { SLIP39SegwitBech32Wallet } from '../../class/wallets/slip39-wallets';
import { TWallet } from '../../class/wallets/types';

const ADDRESS = 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu';

// a SLIP39 secret is a list of shares, not a BIP39 phrase: no payment code can be made of it
const slip39Wallet = new SLIP39SegwitBech32Wallet();
slip39Wallet.setSecret(
  'eraser senior beard romp adorn nuclear spill corner cradle style ancient family general leader ambition exchange unusual garlic promise voice\n' +
    'eraser senior ceramic snake clay various huge numb argue hesitate auction category timber browser greatest hanger petition script leaf pickup\n' +
    'eraser senior ceramic shaft dynamic become junior wrist silver peasant force math alto coal amazing segment yelp velvet image paces\n' +
    'eraser senior ceramic round column hawk trust auction smug shame alive greatest sheriff living perfect corner chest sled fumes adequate',
);

const bip39Wallet = new HDSegwitBech32Wallet();
bip39Wallet.setSecret('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
bip39Wallet.switchBIP47(true);

let mockWallets: TWallet[] = [];
let routeParams: Record<string, unknown> = {};

const noop = () => {};
const navigationMock = {
  setParams: noop,
  setOptions: noop,
  navigate: noop,
  goBack: noop,
  dispatch: noop,
  addListener: () => noop,
};

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const { useEffect } = require('react');
  return {
    ...actual,
    useNavigation: () => navigationMock,
    useRoute: () => ({ params: routeParams, name: 'ReceiveDetails' }),
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    useLocale: () => ({ direction: 'ltr' }),
  };
});

jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({
    wallets: mockWallets,
    sleep: async () => {},
    saveToDisk: async () => {},
    fetchAndSaveWalletTransactions: async () => {},
    addressMetadata: {},
  }),
}));

jest.mock('../../hooks/context/useSettings', () => ({
  useSettings: () => ({ isElectrumDisabled: true }),
}));

jest.mock('../../blue_modules/BlueElectrum', () => ({
  isDisabled: async () => true,
  estimateFees: async () => ({ fast: 3, medium: 2, slow: 1 }),
  ensureConnected: async () => true,
  getBalanceByAddress: async () => ({ confirmed: 0, unconfirmed: 0 }),
  getMempoolTransactionsByAddress: async () => [],
  multiGetTransactionByTxid: async () => ({}),
}));

jest.mock('../../blue_modules/notifications', () => ({
  majorTomToGroundControl: async () => {},
  tryToObtainPermissions: async () => false,
}));

jest.mock('../../hooks/useScreenMenuActions', () => ({
  __esModule: true,
  default: () => {},
}));

jest.mock('../../components/HandOffComponent', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => {} },
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../components/Alert', () => () => {});
jest.mock('../../blue_modules/hapticFeedback', () => ({
  __esModule: true,
  default: () => {},
  HapticFeedbackTypes: { ImpactLight: 'ImpactLight', NotificationSuccess: 'NotificationSuccess', Selection: 'Selection' },
}));

const tree = () => (
  <ThemeProvider value={BlueDefaultTheme}>
    <ReceiveDetails />
  </ThemeProvider>
);

describe('ReceiveDetails payment code', () => {
  beforeAll(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'debug').mockImplementation(() => {});
  });
  afterAll(() => jest.restoreAllMocks());

  it('renders for a SLIP39 wallet, without asking it for a payment code', async () => {
    const getBIP47PaymentCode = jest.spyOn(SLIP39SegwitBech32Wallet.prototype, 'getBIP47PaymentCode');
    // asking for it throws: this is what Receive did on every render
    expect(() => slip39Wallet.getBIP47PaymentCode()).toThrow();
    getBIP47PaymentCode.mockClear();

    mockWallets = [slip39Wallet];
    routeParams = { walletID: slip39Wallet.getID(), address: ADDRESS };
    const screen = render(tree());
    await waitFor(() => expect(screen.getByTestId('ReceiveDetailsScrollView')).toBeTruthy());
    expect(getBIP47PaymentCode).not.toHaveBeenCalled();
    getBIP47PaymentCode.mockRestore();
  });

  it('still asks a BIP39 wallet with payment codes on for its payment code', async () => {
    const getBIP47PaymentCode = jest.spyOn(HDSegwitBech32Wallet.prototype, 'getBIP47PaymentCode');

    mockWallets = [bip39Wallet];
    routeParams = { walletID: bip39Wallet.getID(), address: ADDRESS };
    const screen = render(tree());
    await waitFor(() => expect(screen.getByTestId('ReceiveDetailsScrollView')).toBeTruthy());
    expect(getBIP47PaymentCode).toHaveBeenCalled();
    expect(getBIP47PaymentCode.mock.results[0].value).toMatch(/^PM8T/);
    getBIP47PaymentCode.mockRestore();
  });
});
