import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import { TransactionListItem } from '../../components/TransactionListItem';
import { LightningArkWallet } from '../../class/wallets/lightning-ark-wallet';
import { BitcoinUnit } from '../../models/bitcoinUnits';
import loc from '../../loc';

let mockWallets: unknown[] = [];
jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({
    txMetadata: undefined,
    counterpartyMetadata: undefined,
    wallets: mockWallets,
  }),
}));

jest.mock('../../hooks/context/useSettings', () => ({
  useSettings: () => ({
    language: 'en',
    selectedBlockExplorer: { url: 'https://example.com' },
  }),
}));

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ navigate: mockNavigate }),
  };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock('../../components/themes', () => ({
  useTheme: () => ({
    colors: {
      background: '#fff',
      lightBorder: '#ddd',
      successColor: '#0a0',
      foregroundColor: '#000',
      alternativeTextColor: '#666',
    },
  }),
}));

jest.mock('../../components/TooltipMenu', () => ({ children }: { children: React.ReactNode }) => <>{children}</>);

jest.mock('../../components/ListItem', () => {
  const { Text, View } = require('react-native');
  return ({ title, subtitle, rightTitle, rightTitleStyle, leftAvatar, testID }: any) => (
    <View testID={testID}>
      {leftAvatar}
      <Text>{title}</Text>
      <Text>{subtitle}</Text>
      <Text style={rightTitleStyle}>{rightTitle}</Text>
    </View>
  );
});

jest.mock('../../components/icons/TransactionExpiredIcon', () => {
  const { View } = require('react-native');
  return () => <View testID="ExpiredIcon" />;
});
jest.mock('../../components/icons/TransactionIncomingIcon', () => () => null);
jest.mock('../../components/icons/TransactionOffchainIcon', () => () => null);
jest.mock('../../components/icons/TransactionOffchainIncomingIcon', () => () => null);
jest.mock('../../components/icons/TransactionOnchainIcon', () => () => null);
jest.mock('../../components/icons/TransactionOutgoingIcon', () => () => null);
jest.mock('../../components/icons/TransactionPendingIcon', () => {
  const { View } = require('react-native');
  return () => <View testID="PendingIcon" />;
});

describe('TransactionListItem', () => {
  it('renders while transaction metadata is unavailable', () => {
    const { getByTestId } = render(
      <TransactionListItem
        walletID="wallet-id"
        itemPriceUnit={BitcoinUnit.SATS}
        item={
          {
            hash: 'transaction-id',
            walletID: 'wallet-id',
            timestamp: 1_700_000_000,
            value: 1_000,
            confirmations: 1,
            type: 'bitcoind_tx',
          } as any
        }
      />,
    );

    expect(getByTestId('TransactionListItem')).toBeTruthy();
  });
});

describe('TransactionListItem on an Arkade wallet', () => {
  beforeEach(() => {
    mockWallets = [{ getID: () => 'ark-wallet', type: LightningArkWallet.type }];
  });
  afterEach(() => {
    mockWallets = [];
  });
  const renderRow = (extra: object) =>
    render(
      <TransactionListItem
        walletID="ark-wallet"
        itemPriceUnit={BitcoinUnit.SATS}
        item={{ txid: 'ark-abc', walletID: 'ark-wallet', timestamp: 1_700_000_000, value: -1_000, type: 'bitcoind_tx', ...extra } as any}
      />,
    );

  it('tags a native Arkade transfer as Arkade, off-chain', () => {
    const { getByText, getByLabelText } = renderRow({ rail: 'arkade' });
    expect(getByText(/^Arkade · /)).toBeTruthy();
    expect(getByLabelText(new RegExp(`^${loc.transactions.offchain}, `))).toBeTruthy();
  });

  it('keeps tagging other off-chain rows as Lightning', () => {
    const { getByText } = renderRow({ value: 1_000 });
    expect(getByText(/^Lightning · /)).toBeTruthy();
  });

  // The invoice these rows paid, or ask to be paid, expired long ago.
  const unpaid = { type: 'payment_request', ispaid: false, expire_time: 3600 };

  it.each([
    [undefined, loc.transactions.pending, loc.transactions.pending_transaction, 'PendingIcon', '#000'],
    ['needs_recovery', loc.transactions.list_title_needs_recovery, loc.transactions.list_title_needs_recovery, 'PendingIcon', '#000'],
    ['refunded', loc.transactions.list_title_refunded, loc.transactions.list_title_refunded, 'ExpiredIcon', '#9AA0AA'],
    ['failed', loc.transactions.list_title_failed, loc.transactions.list_title_failed, 'ExpiredIcon', '#9AA0AA'],
  ])('shows a send with status %s as %s, keeping its amount', (swapStatus, title, label, icon, color) => {
    const { getByText, getByTestId, getByLabelText, queryByText } = renderRow({ ...unpaid, txid: 'swap-rfq:q', swapStatus });
    expect(getByText(title)).toBeTruthy();
    expect(getByLabelText(new RegExp(`^${label}, `))).toBeTruthy();
    expect(getByTestId(icon)).toBeTruthy();
    expect(getByText('-1,000')).toHaveStyle({ color });
    expect(queryByText(loc.lnd.expired)).toBeNull();
  });

  it('still reads an unpaid LNDHub invoice past its expiry as expired', () => {
    const { getByText, getByTestId } = renderRow({ ...unpaid, txid: undefined, type: 'user_invoice', value: 1_000 });
    expect(getByText(loc.lnd.expired)).toBeTruthy();
    expect(getByTestId('ExpiredIcon')).toBeTruthy();
  });

  describe('an LNURL payment saved while still in flight', () => {
    const HASH = 'cd'.repeat(32);
    const KEY = 'lnurlpay_success_data_' + HASH;
    const lnurlRow = (extra: object) => renderRow({ txid: 'swap-rfq:q', payment_hash: HASH, payment_request: 'lnbc1', ...extra });

    beforeEach(async () => {
      mockNavigate.mockClear();
      await AsyncStorage.setItem(
        KEY,
        JSON.stringify({ lnurlPayServicePayload: {}, lnurlPayServiceBolt11Payload: {}, lnurl: 'lnurl1', preimage: '' }),
      );
    });

    it("completes the success action with the settled row's preimage", async () => {
      fireEvent.press(lnurlRow({ payment_preimage: 'ab'.repeat(32) }).getByTestId('TransactionListItem'));
      await waitFor(() =>
        expect(mockNavigate).toHaveBeenCalledWith('ScanLNDInvoiceRoot', expect.objectContaining({ screen: 'LnurlPaySuccess' })),
      );
      expect(JSON.parse((await AsyncStorage.getItem(KEY))!).preimage).toBe('ab'.repeat(32));
    });

    it('opens the invoice, not a success page, while the payment has no preimage', async () => {
      fireEvent.press(lnurlRow({}).getByTestId('TransactionListItem'));
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('LNDViewInvoice', expect.anything()));
      expect(mockNavigate).not.toHaveBeenCalledWith('ScanLNDInvoiceRoot', expect.anything());
    });
  });
});
