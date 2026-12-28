import { LightningTransaction, Transaction } from '../../class/wallets/types';
import { LightningCustodianWallet } from '../../class/wallets/lightning-custodian-wallet';
import { buildMenu, lookupId } from '../../components/TooltipMenu.helpers';
import { Chain } from '../../models/bitcoinUnits';
import {
  ACCOUNTING_HISTORY_HEADERS,
  bitcoinValueToSats,
  createAccountingHistoryCsv,
  createAccountingHistoryRows,
  createHistoryExportFileNames,
  createHistoryExportMenuActions,
  getTransactionFee,
  formatExportTimestamp,
  IMPORT_NOTES_ACTION_ID,
  SAVE_ACCOUNTING_ACTION_ID,
  SAVE_BACKUP_ACTION_ID,
  SHARE_ACCOUNTING_ACTION_ID,
  SHARE_BACKUP_ACTION_ID,
  sanitizeAccountingCsvCell,
} from '../../blue_modules/wallet-history-export';
import { parseWalletHistoryNotes } from '../../blue_modules/fs';

const transaction = (overrides: Partial<Transaction> = {}): Transaction => ({
  txid: 'a'.repeat(64),
  hash: 'a'.repeat(64),
  version: 2,
  size: 200,
  vsize: 140,
  weight: 560,
  locktime: 0,
  inputs: [],
  outputs: [],
  timestamp: 0,
  ...overrides,
});

describe('wallet history exports', () => {
  const invoiceTimestamp = Date.UTC(2025, 0, 23, 12) / 1000;
  const column = (row: (string | number)[], header: (typeof ACCOUNTING_HISTORY_HEADERS)[number]) =>
    row[ACCOUNTING_HISTORY_HEADERS.indexOf(header)];

  it.each([
    [undefined, 3600],
    [null, 3600],
    ['', 3600],
    ['bad', 3600],
    [Infinity, 3600],
    [1e20, 3600],
    [invoiceTimestamp, 'bad'],
    [invoiceTimestamp, Infinity],
    [invoiceTimestamp, 1e20],
    [invoiceTimestamp, -1],
    [invoiceTimestamp, null],
  ])('keeps exporting when invoice expiry metadata is unusable: %s, %s', (createdAt, expiry) => {
    const invalid = { ...transaction({ value: 1_000 }), timestamp: createdAt, expire_time: expiry } as unknown as Transaction &
      LightningTransaction;
    const valid = {
      ...transaction({ txid: 'b'.repeat(64), hash: 'b'.repeat(64), timestamp: invoiceTimestamp, value: 2_000 }),
      expire_time: 3600,
    };
    const [, first, second] = createAccountingHistoryRows([invalid, valid], Chain.OFFCHAIN, {}, (invoiceTimestamp + 120) * 1000);
    expect(column(first, 'Expires At')).toBe('');
    expect(column(first, 'Status')).toBe('Pending');
    expect(column(first, 'Transaction ID')).toBe(invalid.txid);
    expect(column(second, 'Expires At')).toBe('2025-01-23T13:00:00.000Z');
    expect(column(second, 'Amount (sats)')).toBe(2_000);
    expect(createAccountingHistoryCsv([invalid, valid], Chain.OFFCHAIN, {})).toContain(valid.txid);
  });

  it('coerces numeric invoice strings before addition and uses valid timestamp fallbacks', () => {
    const tx = {
      ...transaction(),
      blocktime: Infinity,
      time: invoiceTimestamp,
      timestamp: String(invoiceTimestamp),
      expire_time: '3600',
    } as unknown as Transaction & LightningTransaction;
    const [, row] = createAccountingHistoryRows([tx], Chain.OFFCHAIN, {}, (invoiceTimestamp + 120) * 1000);
    expect(column(row, 'Date')).toBe('2025-01-23T12:00:00.000Z');
    expect(column(row, 'Expires At')).toBe('2025-01-23T13:00:00.000Z');
    expect(column(row, 'Status')).toBe('Pending');
  });

  it.each([undefined, null, '', 'invalid', Infinity, NaN, 1e20, {}, true])('omits unusable dates without throwing: %s', value => {
    expect(formatExportTimestamp(value)).toBeUndefined();
    const tx = { ...transaction({ value: 1_000 }), timestamp: value, blocktime: value, time: value } as unknown as Transaction;
    expect(column(createAccountingHistoryRows([tx], Chain.ONCHAIN, {})[1], 'Date')).toBe('');
  });

  it.each([undefined, null, {}, 'not an array'])('exports partial on-chain rows and a reported fee with missing I/O arrays: %s', arrays => {
    const partial = { ...transaction({ value: -1_000, fee: 123 }), inputs: arrays, outputs: arrays } as unknown as Transaction;
    expect(getTransactionFee(partial)).toBe(123);
    const [, row] = createAccountingHistoryRows([partial], Chain.ONCHAIN, {});
    expect(column(row, 'Transaction ID')).toBe(partial.txid);
    expect(column(row, 'Fee (sats)')).toBe(123);
    expect(column(row, 'Input Addresses')).toBe('');
    expect(column(row, 'Output Addresses')).toBe('');
    expect(column(row, 'Input Count')).toBe('');
    expect(column(row, 'Output Count')).toBe('');
    expect(createAccountingHistoryCsv([partial], Chain.ONCHAIN, {})).toContain(partial.txid);
  });

  it('leaves the fee columns empty for incoming on-chain payments', () => {
    const tx = transaction({ value: 1_000, fee: 123 });
    const [, row] = createAccountingHistoryRows([tx], Chain.ONCHAIN, {});
    expect(getTransactionFee(tx)).toBe(123);
    expect(column(row, 'Type')).toBe('Receive');
    expect(column(row, 'Fee (BTC)')).toBe('');
    expect(column(row, 'Fee (sats)')).toBe('');
  });

  it('writes a consolidation as a self transfer with its signed balance change and calculated miner fee', () => {
    const tx = {
      ...transaction({ value: -123 }),
      inputs: [{ value: 0.002 }],
      outputs: [{ value: 0.00199877 }],
    } as Transaction;

    expect(createAccountingHistoryCsv([tx], Chain.ONCHAIN, {})).toContain(`,${tx.txid},Self transfer,-0.00000123,-123,0.00000123,123,`);
  });

  it('reconciles the CSV amount column with wallet balance changes across receives, sends, and consolidations', () => {
    const transactions = [
      transaction({ value: 100_000 }),
      transaction({ value: -50_500, fee: 500 }),
      transaction({ value: -300, fee: 300 }),
    ];
    const [, ...rows] = createAccountingHistoryRows(transactions, Chain.ONCHAIN, {});
    expect(rows.map(row => column(row, 'Type'))).toEqual(['Receive', 'Send', 'Self transfer']);
    expect(rows.map(row => column(row, 'Fee (sats)'))).toEqual(['', 500, 300]);
    expect(rows.reduce((balance, row) => balance + Number(column(row, 'Amount (sats)')), 0)).toBe(49_200);
  });

  it.each([
    [Chain.ONCHAIN, 123, 'Self transfer', -123],
    [Chain.ONCHAIN, undefined, 'Send', -123],
    [Chain.ONCHAIN, 122, 'Send', -123],
    [Chain.OFFCHAIN, 123, 'Send', -123],
  ] as const)('classifies a net debit of 123 sats with a %s fee of %s', (chain, fee, type, amount) => {
    const [, row] = createAccountingHistoryRows([transaction({ value: -123, fee })], chain, {});
    expect(column(row, 'Type')).toBe(type);
    expect(column(row, 'Amount (sats)')).toBe(amount);
    expect(column(row, 'Fee (sats)')).toBe(fee ?? '');
  });

  it('tolerates malformed I/O elements and keeps real address values', () => {
    const tx = {
      ...transaction({ fee: 123, value: -1_000 }),
      inputs: [null, { addresses: [null, 'bc1qinput', 42] }],
      outputs: [null, { scriptPubKey: { addresses: ['bc1qoutput', null] } }],
    } as unknown as Transaction;
    const [, row] = createAccountingHistoryRows([tx], Chain.ONCHAIN, {});
    expect(column(row, 'Fee (sats)')).toBe(123);
    expect(column(row, 'Input Addresses')).toBe('bc1qinput');
    expect(column(row, 'Output Addresses')).toBe('bc1qoutput');
  });

  it.each([undefined, null, 'not a number', Infinity, 1e100])(
    'omits unusable amounts rather than exporting NaN, Infinity, or fabricated zero: %s',
    value => {
      const tx = { ...transaction(), value } as unknown as Transaction;
      const [, row] = createAccountingHistoryRows([tx], Chain.ONCHAIN, {});
      expect(column(row, 'Amount (sats)')).toBe('');
      expect(column(row, 'Amount (BTC)')).toBe('');
      expect(column(row, 'Type')).toBe('');
      expect(bitcoinValueToSats(value)).toBeUndefined();
    },
  );
  it('creates an accounting CSV with UTC dates, signed BTC values, calculated fees, escaping, and CRLF rows', () => {
    const timestamp = Date.UTC(2025, 0, 23, 11, 40, 35) / 1000;
    const tx = transaction({
      inputs: [
        {
          txid: 'b'.repeat(64),
          vout: 0,
          scriptSig: { asm: '', hex: '' },
          txinwitness: [],
          sequence: 0xffffffff,
          address: 'bc1qinput',
          value: 1,
        },
      ],
      outputs: [
        {
          value: 0.999,
          n: 0,
          scriptPubKey: {
            asm: '',
            hex: '',
            reqSigs: 1,
            type: 'witness_v0_keyhash',
            addresses: ['bc1qexample'],
          },
        },
      ],
      value: -50_000_000,
      fee: 0.0001,
      confirmations: 7,
      blockhash: 'c'.repeat(64),
      blocktime: timestamp,
    });

    const csv = createAccountingHistoryCsv([tx], Chain.ONCHAIN, {
      [tx.txid]: { memo: 'Coffee, "shop"' },
    });
    const rows = csv.split('\r\n');

    expect(rows).toHaveLength(2);
    expect(rows[0]).toBe(
      'Date,Transaction ID,Type,Amount (BTC),Amount (sats),Fee (BTC),Fee (sats),Memo,Status,Confirmations,Block Hash,Version,Size (bytes),Virtual Size (vB),Weight (WU),Locktime,Input Count,Output Count,Input Addresses,Output Addresses,Counterparty,Payment Hash,Payment Request,Description,Category,Record Type,Expires At',
    );
    expect(rows[1]).toContain(`2025-01-23T11:40:35.000Z,${tx.txid},Send,-0.50000000,-50000000,0.00100000,100000`);
    expect(rows[1]).toContain('"Coffee, ""shop""",Confirmed,7');
    expect(rows[1]).toContain(`${tx.blockhash},2,200,140,560,0,1,1,bc1qinput,bc1qexample`);
    expect(csv.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('exports Lightning payment hashes and deterministic pending, expired, failed, and complete states', () => {
    const now = Date.UTC(2025, 0, 23, 12);
    const base = transaction({ timestamp: now / 1000, value: 1_000, fee: 2 });
    const lightningTransactions = [
      { ...base, timestamp: now / 1000 - 3601, payment_hash: { data: [1, 2] }, expire_time: 3600 },
      {
        ...base,
        txid: 'b'.repeat(64),
        hash: 'b'.repeat(64),
        payment_hash: 'pending',
        expire_time: 3600,
      },
      {
        ...base,
        txid: 'c'.repeat(64),
        hash: 'c'.repeat(64),
        payment_hash: 'failed',
        failed: true,
      },
      {
        ...base,
        txid: 'd'.repeat(64),
        hash: 'd'.repeat(64),
        payment_hash: 'complete',
        ispaid: true,
      },
    ];

    const csv = createAccountingHistoryCsv(lightningTransactions, Chain.OFFCHAIN, {}, now);

    expect(csv).toContain(`,${'a'.repeat(64)},Receive,0.00001000,1000,0.00000002,2,,Expired,`);
    expect(csv).toContain(`,${'b'.repeat(64)},Receive,0.00001000,1000,0.00000002,2,,Pending,`);
    expect(csv).toContain(`,${'c'.repeat(64)},Receive,0.00001000,1000,0.00000002,2,,Failed,`);
    expect(csv).toContain(`,${'d'.repeat(64)},Receive,0.00001000,1000,0.00000002,2,,Complete,`);
    const [, expiredRow] = createAccountingHistoryRows(lightningTransactions, Chain.OFFCHAIN, {}, now);
    expect(expiredRow[ACCOUNTING_HISTORY_HEADERS.indexOf('Payment Hash')]).toBe('0102');
    expect(csv).toContain('2025-01-23T11:59:59.000Z');
    expect(csv).toContain('2025-01-23T13:00:00.000Z');
  });

  it.each([
    ['in flight', undefined, false, 'Pending'],
    ['needing recovery', 'needs_recovery', false, 'Needs recovery'],
    ['refunded', 'refunded', true, 'Refunded'],
    ['failed', 'failed', true, 'Failed'],
  ] as const)('exports an Arkade send %s as the list shows it, even past its invoice expiry', (_, swapStatus, failed, status) => {
    const row: Transaction & LightningTransaction = {
      ...transaction({ txid: 'swap-1', timestamp: invoiceTimestamp, value: -1000 }),
      type: 'payment_request',
      ispaid: false,
      expire_time: 3600,
      swapStatus,
      failed,
    };
    const [, exported] = createAccountingHistoryRows([row], Chain.OFFCHAIN, {}, (invoiceTimestamp + 7200) * 1000);
    expect(column(exported, 'Status')).toBe(status);
  });

  it('exports completed LNDhub payments and on-chain refills using their real wallet row semantics', () => {
    const wallet = new LightningCustodianWallet();
    wallet.transactions_raw = [
      { type: 'paid_invoice', payment_hash: 'payment', amt: 1_000, fee: 2, timestamp: 1_737_633_600 },
      { ...transaction({ confirmations: 3, value: 2_000 }), type: 'bitcoind_tx' },
    ];
    const rows = createAccountingHistoryRows(wallet.getTransactions(), Chain.OFFCHAIN, {});
    const field = (row: (string | number)[], header: (typeof ACCOUNTING_HISTORY_HEADERS)[number]) =>
      row[ACCOUNTING_HISTORY_HEADERS.indexOf(header)];
    const payment = rows.find(row => field(row, 'Payment Hash') === 'payment')!;
    const refill = rows.find(row => field(row, 'Transaction ID') === 'a'.repeat(64))!;
    expect(field(payment, 'Status')).toBe('Complete');
    expect(field(payment, 'Amount (sats)')).toBe(-1_002);
    expect(field(payment, 'Fee (sats)')).toBe(2);
    expect(field(refill, 'Status')).toBe('Complete');
    expect(field(refill, 'Confirmations')).toBe('3');
    expect(field(refill, 'Payment Hash')).toBe('');
  });

  it.each([
    ['swap-payment', '', 'swap-payment'],
    ['ark-transfer', '', 'ark-transfer'],
    ['boarding-refill', '', 'boarding-refill'],
    ['fallback-txid', 'on-chain-hash', 'on-chain-hash'],
    ['', '', 'payment-hash'],
  ])('keeps the wallet row ID separate from its payment hash: %s, %s', (txid, hash, expectedId) => {
    const tx = { ...transaction({ txid, hash }), payment_hash: 'payment-hash', ispaid: true };
    const [, row] = createAccountingHistoryRows([tx], Chain.OFFCHAIN, { [expectedId]: { memo: 'Wallet note' } });
    expect(row[ACCOUNTING_HISTORY_HEADERS.indexOf('Transaction ID')]).toBe(expectedId);
    expect(row[ACCOUNTING_HISTORY_HEADERS.indexOf('Payment Hash')]).toBe('payment-hash');
    expect(row[ACCOUNTING_HISTORY_HEADERS.indexOf('Memo')]).toBe('Wallet note');
  });

  it.each([undefined, 0, 3])('preserves available off-chain refill confirmations, including zero: %s', confirmations => {
    const [, row] = createAccountingHistoryRows([{ ...transaction({ confirmations }), type: 'bitcoind_tx' }], Chain.OFFCHAIN, {});
    expect(row[ACCOUNTING_HISTORY_HEADERS.indexOf('Confirmations')]).toBe(confirmations === undefined ? '' : String(confirmations));
  });

  it.each([
    [undefined, 'boarding-utxo-deposit:0', 'Pending'],
    [undefined, 'boarding-deposit', 'Complete'],
    [0, 'deposit', 'Pending'],
    [1, 'deposit', 'Complete'],
  ] as const)('preserves refill settlement state: %s, %s', (confirmations, txid, status) => {
    const csv = createAccountingHistoryCsv(
      [{ ...transaction({ txid, hash: '', confirmations }), type: 'bitcoind_tx' }],
      Chain.OFFCHAIN,
      {},
    );
    expect(csv).toContain(`,,${status},`);
  });

  it.each([undefined, null, '', NaN])('omits missing Bitcoin amounts instead of inventing zero: %s', value => {
    expect(bitcoinValueToSats(value)).toBeUndefined();
  });

  it('uses format-specific, whitespace-normalized filenames', () => {
    expect(createHistoryExportFileNames('  Main   Wallet  ')).toEqual({
      accounting: 'Main-Wallet-accounting.csv',
      backup: 'Main-Wallet-bip329-labels.jsonl',
    });
  });

  it('builds Share and Save submenus with Accounting and BIP-329 Backup leaves', () => {
    const actions = createHistoryExportMenuActions(Chain.ONCHAIN, 2, 'Export History', 'Import Notes...', true);
    const { ids } = buildMenu(actions, 'ios');
    const serializedActions = JSON.stringify(actions);

    expect(lookupId(ids, [0, 0, 0, 0])).toBe(SHARE_ACCOUNTING_ACTION_ID);
    expect(lookupId(ids, [0, 0, 1, 0])).toBe(SHARE_BACKUP_ACTION_ID);
    expect(lookupId(ids, [0, 1, 0, 0])).toBe(SAVE_ACCOUNTING_ACTION_ID);
    expect(lookupId(ids, [0, 1, 1, 0])).toBe(SAVE_BACKUP_ACTION_ID);
    expect(lookupId(ids, [1])).toBe(IMPORT_NOTES_ACTION_ID);
    expect(actions[0].subactions?.[0].text).toBe('Share');
    expect(actions[0].subactions?.[1].text).toBe('Save');
    expect(actions[0].subactions?.[0].subactions?.map(category => category.subactions?.[0].text)).toEqual([
      'Share CSV',
      'Share BIP-329 JSONL',
    ]);
    expect(actions[0].subactions?.[1].subactions?.map(category => category.subactions?.[0].text)).toEqual([
      'Save CSV',
      'Save BIP-329 JSONL',
    ]);
    expect(actions[1].text).toBe('Import Notes');
    expect(actions[0].subactions?.[0].subactions?.[0].subactions?.[0].subtitle).toBeUndefined();
    expect(serializedActions).toContain('Transaction records for bookkeeping');
    expect(serializedActions).toContain('Export Bitcoin labels and coin metadata');
    expect(serializedActions).toContain('Bitcoin Wallet Labels Export Format (.jsonl)');
    expect(actions[1].subtitle).toBeUndefined();
  });

  it('shows export categories directly on non-desktop devices', () => {
    const actions = createHistoryExportMenuActions(Chain.ONCHAIN, 2, 'Export History', 'Import Notes...', false);
    const { ids } = buildMenu(actions, 'ios');

    expect(actions[0].subactions?.map(action => action.text)).toEqual(['Accounting', 'Wallet Labels']);
    expect(lookupId(ids, [0, 0, 0])).toBe(SHARE_ACCOUNTING_ACTION_ID);
    expect(lookupId(ids, [0, 1, 0])).toBe(SHARE_BACKUP_ACTION_ID);
    expect(JSON.stringify(actions)).not.toContain(SAVE_ACCOUNTING_ACTION_ID);
    expect(JSON.stringify(actions)).not.toContain(SAVE_BACKUP_ACTION_ID);

    const android = buildMenu(actions, 'android');
    expect(android.items.map(item => item.title)).toEqual(['Accounting', 'Wallet Labels', 'Import Notes']);
    expect(android.items[0].actions?.map(item => item.title)).toEqual(['Share CSV']);
    expect(android.items[1].actions?.map(item => item.title)).toEqual(['Share BIP-329 JSONL']);
    expect(lookupId(android.ids, [0, 0])).toBe(SHARE_ACCOUNTING_ACTION_ID);
    expect(lookupId(android.ids, [1, 0])).toBe(SHARE_BACKUP_ACTION_ID);
  });

  it('keeps Android sharing and direct document saving within one submenu level', () => {
    const { items, ids } = buildMenu(
      createHistoryExportMenuActions(Chain.ONCHAIN, 1, 'Export History', 'Import Notes', false, false, 'android'),
      'android',
    );
    expect(items[0].actions?.map(item => item.title)).toEqual(['Share CSV', 'Save CSV']);
    expect(items[1].actions?.map(item => item.title)).toEqual(['Share BIP-329 JSONL', 'Save BIP-329 JSONL']);
    expect(lookupId(ids, [0, 0])).toBe(SHARE_ACCOUNTING_ACTION_ID);
    expect(lookupId(ids, [0, 1])).toBe(SAVE_ACCOUNTING_ACTION_ID);
    expect(lookupId(ids, [1, 0])).toBe(SHARE_BACKUP_ACTION_ID);
    expect(lookupId(ids, [1, 1])).toBe(SAVE_BACKUP_ACTION_ID);
  });

  it('allows owned labels to be exported without any transaction history', () => {
    const actions = createHistoryExportMenuActions(Chain.ONCHAIN, 0, 'Export History', 'Import Notes', false, true, 'android');
    const { items, ids } = buildMenu(actions, 'android');
    expect(items.map(item => item.title)).toEqual(['Wallet Labels']);
    expect(lookupId(ids, [0, 0])).toBe(SHARE_BACKUP_ACTION_ID);
    expect(lookupId(ids, [0, 1])).toBe(SAVE_BACKUP_ACTION_ID);
  });

  it.each([
    [0.0001, 10_000],
    [123, 123],
    [0, 0],
    [-1, undefined],
    [NaN, undefined],
    [undefined, undefined],
  ])('normalizes a reported fee %s when input values are unavailable', (fee, expected) => {
    expect(getTransactionFee(transaction({ fee }))).toBe(expected);
  });

  it('offers Accounting and Import Notes for Lightning, and hides all actions without history', () => {
    const lightning = buildMenu(createHistoryExportMenuActions(Chain.OFFCHAIN, 1, 'Export History', 'Import Notes', true), 'ios');
    expect(lookupId(lightning.ids, [0, 0, 0, 0])).toBe(SHARE_ACCOUNTING_ACTION_ID);
    expect(lookupId(lightning.ids, [0, 0, 1])).toBeUndefined();
    expect(lookupId(lightning.ids, [0, 1, 0, 0])).toBe(SAVE_ACCOUNTING_ACTION_ID);
    expect(lookupId(lightning.ids, [1])).toBe(IMPORT_NOTES_ACTION_ID);

    const empty = buildMenu(createHistoryExportMenuActions(Chain.ONCHAIN, 0, 'Export History', 'Import Notes'), 'ios');
    expect(empty.items).toEqual([]);
    expect(empty.ids).toEqual([]);
  });

  it('uses stable English accounting headers', () => {
    expect(ACCOUNTING_HISTORY_HEADERS[0]).toBe('Date');
    expect(ACCOUNTING_HISTORY_HEADERS[1]).toBe('Transaction ID');
    expect(ACCOUNTING_HISTORY_HEADERS[22]).toBe('Payment Request');
  });

  it('neutralizes spreadsheet formulas in CSV text while preserving negative accounting values', () => {
    expect(sanitizeAccountingCsvCell('=WEBSERVICE("https://example.com")')).toBe('\'=WEBSERVICE("https://example.com")');
    expect(sanitizeAccountingCsvCell('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(sanitizeAccountingCsvCell('-cmd|payload')).toBe("'-cmd|payload");
    expect(sanitizeAccountingCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(sanitizeAccountingCsvCell('\t=1+1')).toBe("'\t=1+1");
    expect(sanitizeAccountingCsvCell('\r=1+1')).toBe("'\r=1+1");
    expect(sanitizeAccountingCsvCell('-0.50000000')).toBe('-0.50000000');
    expect(sanitizeAccountingCsvCell(-50_000_000)).toBe(-50_000_000);
  });

  it('neutralizes attacker-controlled fields in accounting CSV exports', () => {
    const tx = {
      ...transaction({ value: -50_000_000, counterparty: '@SUM(A1:A2)' }),
      description: '+SUM(A1:A2)',
      payment_request: '\t=1+1',
    };
    const csv = createAccountingHistoryCsv([tx], Chain.ONCHAIN, { [tx.txid]: { memo: '=1+1' } });

    expect(csv).toContain(',-0.50000000,-50000000,');
    expect(csv).toContain("'@SUM(A1:A2)");
    expect(csv).toContain("'+SUM(A1:A2)");
    expect(csv).toContain("'\t=1+1");
    expect(csv).toContain("'=1+1");
    expect(parseWalletHistoryNotes(csv)).toEqual([{ transactionId: tx.txid, memo: '=1+1' }]);
  });
});
