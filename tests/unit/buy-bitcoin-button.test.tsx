import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Linking, StyleSheet } from 'react-native';

import { BitcoinRampButtons } from '../../components/BitcoinRampButtons';
import {
  BuyBitcoinButton,
  MOONPAY_API_KEY,
  buyBitcoinButtonVariant,
  resolveBuyBitcoinReceiveAddress,
} from '../../components/BuyBitcoinButton';
import { SellBitcoinButton, canOfferSellBitcoin } from '../../components/SellBitcoinButton';
import { Chain } from '../../models/bitcoinUnits';

jest.mock('../../components/themes', () => {
  const actual = jest.requireActual('../../components/themes');
  return {
    ...actual,
    useTheme: () => actual.BlueDefaultTheme,
  };
});

jest.mock('../../loc', () => ({
  __esModule: true,
  default: {
    errors: { error: 'Error' },
    receive: { address_not_found: 'Unable to generate receiving address.' },
    transactions: { open_url_error: 'Unable to open the link.' },
    wallets: {
      buy_bitcoin: 'Buy Bitcoin',
      sell_bitcoin: 'Sell Bitcoin',
    },
  },
}));

const RECEIVE_ADDRESS = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';

describe('buyBitcoinButtonVariant', () => {
  it('places a filled button under the empty text for a new on-chain wallet', () => {
    expect(buyBitcoinButtonVariant(Chain.ONCHAIN, 0, 'DE')).toBe('empty');
  });

  it('places a quiet button above the transaction list once an on-chain wallet has transactions', () => {
    expect(buyBitcoinButtonVariant(Chain.ONCHAIN, 2, 'DE')).toBe('list');
  });

  it('hides the button on lightning wallets', () => {
    expect(buyBitcoinButtonVariant(Chain.OFFCHAIN, 0, 'GB')).toBeNull();
    expect(buyBitcoinButtonVariant(Chain.OFFCHAIN, 4, 'US')).toBeNull();
  });

  it('hides the button in the UK', () => {
    expect(buyBitcoinButtonVariant(Chain.ONCHAIN, 3, 'GB')).toBeNull();
    expect(buyBitcoinButtonVariant(Chain.ONCHAIN, 0, 'gb')).toBeNull();
  });
});

describe('resolveBuyBitcoinReceiveAddress', () => {
  const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

  it('uses the scanned address and persists it when electrum answers in time', async () => {
    const saveToDisk = jest.fn(async () => undefined);
    const getAddress = jest.fn(() => 'bc1qunused');
    const address = await resolveBuyBitcoinReceiveAddress(
      {
        getAddressAsync: async () => RECEIVE_ADDRESS,
        getAddress,
      },
      { isElectrumDisabled: false, sleep: () => new Promise(() => undefined), saveToDisk },
    );

    expect(address).toBe(RECEIVE_ADDRESS);
    expect(saveToDisk).toHaveBeenCalledTimes(1);
    expect(getAddress).not.toHaveBeenCalled();
  });

  it('derives a local address when electrum does not answer before the timeout', async () => {
    const saveToDisk = jest.fn(async () => undefined);
    const address = await resolveBuyBitcoinReceiveAddress(
      {
        getAddressAsync: () => new Promise(() => undefined),
        _getExternalAddressByIndex: index => `bc1q-index-${index}`,
        getNextFreeAddressIndex: () => 4,
        getAddress: () => 'bc1qcached',
      },
      { isElectrumDisabled: false, sleep, saveToDisk, timeoutMs: 20 },
    );

    expect(address).toBe('bc1q-index-4');
    expect(saveToDisk).not.toHaveBeenCalled();
  });

  it('skips electrum when it is disabled and reads the cached address', async () => {
    const getAddressAsync = jest.fn(async () => RECEIVE_ADDRESS);
    const address = await resolveBuyBitcoinReceiveAddress(
      {
        getAddressAsync,
        getAddress: () => 'bc1qcached',
      },
      { isElectrumDisabled: true, sleep, saveToDisk: jest.fn(), timeoutMs: 20 },
    );

    expect(address).toBe('bc1qcached');
    expect(getAddressAsync).not.toHaveBeenCalled();
  });
});

describe('BuyBitcoinButton', () => {
  beforeEach(() => {
    jest.spyOn(Linking, 'openURL').mockClear().mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('opens moonpay in the external browser with the receive address', async () => {
    const { getByTestId } = render(<BuyBitcoinButton variant="empty" getReceiveAddress={async () => RECEIVE_ADDRESS} />);
    fireEvent.press(getByTestId('BuyBitcoinButton'));
    await waitFor(() => {
      expect(Linking.openURL).toHaveBeenCalledTimes(1);
    });
    const opened = new URL((Linking.openURL as jest.Mock).mock.calls[0][0]);
    expect(opened.origin).toBe('https://moonpay-redirect.herokuapp.com');
    expect(opened.pathname).toBe('/');
    expect(opened.searchParams.get('apiKey')).toBe(MOONPAY_API_KEY);
    expect(opened.searchParams.get('walletAddress')).toBe(RECEIVE_ADDRESS);
  });

  it('does not open the browser when no receive address is available', async () => {
    const { getByTestId } = render(<BuyBitcoinButton variant="list" getReceiveAddress={async () => undefined} />);
    fireEvent.press(getByTestId('BuyBitcoinButton'));
    await waitFor(() => {
      expect(Linking.openURL).not.toHaveBeenCalled();
    });
  });

  it('ignores extra taps and shows a spinner while the address is loading', async () => {
    let resolveAddress: (address: string) => void = () => undefined;
    const getReceiveAddress = jest.fn(
      () =>
        new Promise<string>(resolve => {
          resolveAddress = resolve;
        }),
    );
    const { getByTestId, queryByText, findByText } = render(<BuyBitcoinButton variant="empty" getReceiveAddress={getReceiveAddress} />);

    fireEvent.press(getByTestId('BuyBitcoinButton'));
    fireEvent.press(getByTestId('BuyBitcoinButton'));

    expect(getReceiveAddress).toHaveBeenCalledTimes(1);
    expect(getByTestId('BuyBitcoinButtonActivity')).toBeTruthy();
    expect(queryByText('Buy Bitcoin')).toBeNull();

    resolveAddress(RECEIVE_ADDRESS);
    await waitFor(() => {
      expect(Linking.openURL).toHaveBeenCalledTimes(1);
    });
    expect(await findByText('Buy Bitcoin')).toBeTruthy();
  });
});

describe('SellBitcoinButton', () => {
  beforeEach(() => {
    jest.spyOn(Linking, 'openURL').mockClear().mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('opens the moonpay sell redirect with the refund address', async () => {
    const { getByTestId } = render(<SellBitcoinButton variant="list" getReceiveAddress={async () => RECEIVE_ADDRESS} />);
    fireEvent.press(getByTestId('SellBitcoinButton'));
    await waitFor(() => {
      expect(Linking.openURL).toHaveBeenCalledTimes(1);
    });
    const opened = new URL((Linking.openURL as jest.Mock).mock.calls[0][0]);
    expect(opened.origin).toBe('https://moonpay-redirect.herokuapp.com');
    expect(opened.pathname).toBe('/sell');
    expect(opened.searchParams.get('apiKey')).toBe(MOONPAY_API_KEY);
    expect(opened.searchParams.get('refundWalletAddress')).toBe(RECEIVE_ADDRESS);
    expect(opened.searchParams.get('walletAddress')).toBeNull();
  });
});

describe('canOfferSellBitcoin', () => {
  it('requires a sendable wallet with a balance, including a hardware-paired watch-only wallet', () => {
    expect(canOfferSellBitcoin(true, false, 1500)).toBe(true);
    expect(canOfferSellBitcoin(true, true, 1500)).toBe(false);
    expect(canOfferSellBitcoin(true, true, 1500, true)).toBe(true);
    expect(canOfferSellBitcoin(false, false, 1500)).toBe(false);
    expect(canOfferSellBitcoin(true, false, 0)).toBe(false);
  });
});

describe('BitcoinRampButtons', () => {
  it('shows only buy when the wallet is empty or cannot sell', () => {
    const empty = render(<BitcoinRampButtons variant="empty" showSell getReceiveAddress={async () => RECEIVE_ADDRESS} />);
    expect(empty.getByText('Buy Bitcoin')).toBeTruthy();
    expect(empty.queryByText('Sell Bitcoin')).toBeNull();
    empty.unmount();

    const list = render(<BitcoinRampButtons variant="list" showSell={false} getReceiveAddress={async () => RECEIVE_ADDRESS} />);
    expect(list.getByText('Buy Bitcoin')).toBeTruthy();
    expect(list.queryByText('Sell Bitcoin')).toBeNull();
    expect(list.queryByTestId('BuyBitcoinButtonSlot')).toBeNull();
  });

  it('splits buy and sell into equal halves of one row', () => {
    const { getByTestId, getByText } = render(
      <BitcoinRampButtons variant="list" showSell getReceiveAddress={async () => RECEIVE_ADDRESS} />,
    );
    expect(getByText('Buy Bitcoin')).toBeTruthy();
    expect(getByText('Sell Bitcoin')).toBeTruthy();

    const row = StyleSheet.flatten(getByTestId('BitcoinRampButtons').props.style);
    expect(row).toEqual(expect.objectContaining({ flexDirection: 'row' }));

    const buySlot = StyleSheet.flatten(getByTestId('BuyBitcoinButtonSlot').props.style);
    const sellSlot = StyleSheet.flatten(getByTestId('SellBitcoinButtonSlot').props.style);
    expect(buySlot).toEqual(sellSlot);
    expect(buySlot).toEqual(expect.objectContaining({ flexGrow: 1, flexBasis: 0 }));
  });
});
