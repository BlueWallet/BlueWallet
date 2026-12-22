import {
  applyWalletHistoryNoteUpdates,
  cleanupTemporaryExportFiles,
  encodeBip329Record,
  encodeBip329TransactionLabel,
  encodeCsvRow,
  isAppleNumbersFile,
  openSignedTransaction,
  parseWalletHistoryNotes,
  pickTransaction,
  planWalletHistoryNoteImport,
  readQRCodeFromImageFile,
  selectWalletHistoryNoteUpdates,
  showFilePickerAndReadFile,
  writeFileAndExport,
} from '../../blue_modules/fs';
import { detectQRCodeInImage } from 'react-native-camera-kit-no-google';
const RNFS = require('react-native-fs');

describe('fs image QR decoding', () => {
  afterEach(() => jest.clearAllMocks());

  it('reads a shared file URL and sends its base64 contents through the QR decoder', async () => {
    jest.mocked(RNFS.readFile).mockRejectedValueOnce(new Error('file URL unsupported')).mockResolvedValueOnce('shared-image-base64');
    jest.mocked(detectQRCodeInImage).mockResolvedValueOnce('bitcoin:bc1qshared');

    await expect(readQRCodeFromImageFile('file:///tmp/shared-images/qr.png')).resolves.toBe('bitcoin:bc1qshared');

    expect(RNFS.readFile).toHaveBeenNthCalledWith(1, 'file:///tmp/shared-images/qr.png', 'base64');
    expect(RNFS.readFile).toHaveBeenNthCalledWith(2, '/tmp/shared-images/qr.png', 'base64');
    expect(detectQRCodeInImage).toHaveBeenCalledWith('shared-image-base64');
  });
});

describe('fs wallet history notes', () => {
  it('reports mismatched BIP-329 origins without importing their notes', () => {
    const diagnostics = { originMismatchCount: 0, invalidLineCount: 0 };
    const contents = [
      {
        type: 'tx',
        ref: 'a'.repeat(64),
        label: 'Selected wallet',
        origin: 'wpkh([12345678/84h/0h/0h])',
      },
      {
        type: 'tx',
        ref: 'b'.repeat(64),
        label: 'Other wallet',
        origin: 'wpkh([87654321/84h/0h/0h])',
      },
    ]
      .map(record => JSON.stringify(record))
      .join('\n');
    expect(parseWalletHistoryNotes(contents, "wpkh([12345678/84'/0'/0'])", diagnostics)).toEqual([
      { transactionId: 'a'.repeat(64), memo: 'Selected wallet' },
    ]);
    expect(diagnostics.originMismatchCount).toBe(1);
    parseWalletHistoryNotes('Date,Transaction ID,Amount,Memo\ntoday,abc123,1,Note', undefined, diagnostics);
    expect(diagnostics.originMismatchCount).toBe(0);
  });
  const bip329Txid = 'f91d0a8a78462bc59398f2c5d7a84fcff491c26ba54c4833478b202796c8aafd';
  const otherBip329Txid = 'f546156d9044844e02b181026a1a407abfca62e7ea1159f87bbeaa77b4286c74';

  it('round-trips notes containing commas, quotes, and line breaks', () => {
    const memo = 'Coffee, "breakfast"\nwith Alice';
    const csv = [encodeCsvRow(['Date', 'Transaction ID', 'Amount', 'Memo']), encodeCsvRow(['today', 'abc123', 1, memo])].join('\n');

    expect(parseWalletHistoryNotes(csv)).toEqual([{ transactionId: 'abc123', memo }]);
  });

  it('accepts commas in notes from legacy on-chain exports', () => {
    const csv = ['Date,Transaction ID,Amount,Memo', 'today,abc123,1,coffee, breakfast'].join('\n');

    expect(parseWalletHistoryNotes(csv)).toEqual([{ transactionId: 'abc123', memo: 'coffee, breakfast' }]);
  });

  it('reads only the transaction ID and memo columns from the expanded accounting CSV', () => {
    const csv = [
      encodeCsvRow([
        'Date',
        'Transaction ID',
        'Type',
        'Amount (BTC)',
        'Amount (sats)',
        'Fee (BTC)',
        'Fee (sats)',
        'Memo',
        'Status',
        'Confirmations',
      ]),
      encodeCsvRow(['2025-01-23T11:40:35.000Z', 'abc123', 'Receive', '0.1', 10_000_000, '', '', 'Accounting note', 'Confirmed', 7]),
    ].join('\r\n');

    expect(parseWalletHistoryNotes(csv)).toEqual([{ transactionId: 'abc123', memo: 'Accounting note' }]);
  });

  it('ignores empty notes and rejects malformed files', () => {
    expect(parseWalletHistoryNotes('Date,Transaction ID,Amount,Memo\ntoday,abc123,1,')).toEqual([]);
    expect(() => parseWalletHistoryNotes('not,a,history')).toThrow();
  });

  it('parses BIP-329 transaction labels and ignores other record types and omitted labels', () => {
    const labels = [
      JSON.stringify({
        type: 'tx',
        ref: bip329Txid,
        label: 'Transaction',
        origin: "wpkh([d34db33f/84'/0'/0'])",
      }),
      JSON.stringify({ type: 'addr', ref: 'bc1qexample', label: 'Address' }),
      JSON.stringify({ type: 'tx', ref: otherBip329Txid }),
      JSON.stringify({
        type: 'future-type',
        ref: 'extension',
        label: 'Ignored extension',
      }),
    ].join('\n');

    expect(parseWalletHistoryNotes(labels)).toEqual([{ transactionId: bip329Txid, memo: 'Transaction' }]);
  });

  it('imports only BIP-329 notes for the selected wallet origin while accepting legacy records without an origin', () => {
    const selectedOrigin = "wpkh([d34db33f/84'/0'/0'])";
    const labels = [
      JSON.stringify({
        type: 'tx',
        ref: bip329Txid,
        label: 'Selected account',
        origin: 'WPKH([D34DB33F/84H/0H/0H])',
      }),
      JSON.stringify({
        type: 'tx',
        ref: bip329Txid,
        label: 'Different account',
        origin: "wpkh([d34db33f/84'/0'/1'])",
      }),
      JSON.stringify({
        type: 'tx',
        ref: otherBip329Txid,
        label: 'Legacy record',
      }),
    ].join('\n');

    expect(parseWalletHistoryNotes(labels, selectedOrigin)).toEqual([
      { transactionId: bip329Txid, memo: 'Selected account' },
      { transactionId: otherBip329Txid, memo: 'Legacy record' },
    ]);
  });

  it('skips a malformed BIP-329 origin instead of importing an ambiguous note', () => {
    const diagnostics = { originMismatchCount: 0, invalidLineCount: 0 };
    expect(
      parseWalletHistoryNotes(
        JSON.stringify({
          type: 'tx',
          ref: bip329Txid,
          label: 'Note',
          origin: 42,
        }),
        undefined,
        diagnostics,
      ),
    ).toEqual([]);
    expect(diagnostics.invalidLineCount).toBe(1);
  });

  it('round-trips an exported BIP-329 transaction label', () => {
    const memo = 'Coffee, "breakfast"\nwith Alice';
    const exportedLabel = encodeBip329TransactionLabel(bip329Txid, memo);

    expect(JSON.parse(exportedLabel)).toEqual({
      type: 'tx',
      ref: bip329Txid,
      label: memo,
    });
    expect(parseWalletHistoryNotes(exportedLabel)).toEqual([{ transactionId: bip329Txid, memo }]);
  });

  it('exports BIP-329 additional transaction and output fields with their JSON types intact', () => {
    const transaction = encodeBip329TransactionLabel(bip329Txid, 'Coffee', {
      origin: "wpkh([d34db33f/84'/0'/0'])",
      time: '2025-01-23T11:40:35.000Z',
      fee: 141,
      value: -25_000,
    });
    const output = encodeBip329Record({
      type: 'output',
      ref: `${bip329Txid}:1`,
      label: 'Cold storage',
      spendable: false,
      value: 100_000,
      keypath: '/1/7',
    });

    expect(JSON.parse(transaction)).toEqual({
      type: 'tx',
      ref: bip329Txid,
      label: 'Coffee',
      origin: "wpkh([d34db33f/84'/0'/0'])",
      time: '2025-01-23T11:40:35.000Z',
      fee: 141,
      value: -25_000,
    });
    expect(JSON.parse(output)).toEqual({
      type: 'output',
      ref: `${bip329Txid}:1`,
      label: 'Cold storage',
      spendable: false,
      value: 100_000,
      keypath: '/1/7',
    });
  });

  it('rejects BIP-329 fields that violate the standard JSON types or record scope', () => {
    expect(() => encodeBip329Record({ type: 'tx', ref: bip329Txid, spendable: false })).toThrow(/only valid for output/);
    expect(() => encodeBip329Record({ type: 'tx', ref: bip329Txid, value: 1.5 })).toThrow(/must be an integer/);
    expect(() => encodeBip329Record({ type: 'tx', ref: bip329Txid, time: 'not-a-date' })).toThrow(/ISO-8601/);
    expect(() => encodeBip329Record({ type: 'tx', ref: '' })).toThrow(/Invalid BIP-329/);
  });

  it('omits the BIP-329 label when an exported transaction has no note', () => {
    const exportedTransaction = encodeBip329TransactionLabel(bip329Txid);

    expect(JSON.parse(exportedTransaction)).toEqual({
      type: 'tx',
      ref: bip329Txid,
    });
    expect(parseWalletHistoryNotes(exportedTransaction)).toEqual([]);
  });

  it('preserves an explicit empty BIP-329 label so an existing note can be cleared', () => {
    const labels = JSON.stringify({ type: 'tx', ref: bip329Txid, label: '' });

    const notes = parseWalletHistoryNotes(labels);
    const plan = planWalletHistoryNoteImport(notes, new Map([[bip329Txid, bip329Txid]]), {
      [bip329Txid]: { memo: 'Existing note' },
    });

    expect(notes).toEqual([{ transactionId: bip329Txid, memo: '' }]);
    expect([...plan.updates]).toEqual([[bip329Txid, '']]);
    expect(plan.overwriteCount).toBe(1);
  });

  it.each(['\n', '\r\n', '\r'])(
    'counts invalid JSONL lines with separator %j, keeping valid notes and origin filtering distinct',
    separator => {
      const diagnostics = { originMismatchCount: 0, invalidLineCount: 0 };
      const selectedOrigin = "wpkh([d34db33f/84'/0'/0'])";
      const contents = [
        'broken first line',
        JSON.stringify({
          type: 'tx',
          ref: bip329Txid,
          label: 'Valid note',
          origin: selectedOrigin,
        }),
        '{not json}',
        'null',
        '[]',
        JSON.stringify({ type: 'tx', ref: 'not-a-txid', label: 'Invalid ID' }),
        JSON.stringify({ type: 'tx', ref: bip329Txid, label: 42 }),
        JSON.stringify({
          type: 'addr',
          ref: 'bc1qexample',
          label: 'Ignored address',
        }),
        JSON.stringify({ type: 'future-type', ref: 'extension' }),
        JSON.stringify({
          type: 'tx',
          ref: bip329Txid,
          label: 'Other wallet',
          origin: "wpkh([d34db33f/84'/0'/1'])",
        }),
        JSON.stringify({ type: 'tx', ref: otherBip329Txid, label: '' }),
        '',
      ].join(separator);
      expect(parseWalletHistoryNotes(contents, selectedOrigin, diagnostics)).toEqual([
        { transactionId: bip329Txid, memo: 'Valid note' },
        { transactionId: otherBip329Txid, memo: '' },
      ]);
      expect(diagnostics).toEqual({
        originMismatchCount: 1,
        invalidLineCount: 6,
      });
      parseWalletHistoryNotes('Date,Transaction ID,Amount,Memo\ntoday,abc123,1,Note', undefined, diagnostics);
      expect(diagnostics).toEqual({
        originMismatchCount: 0,
        invalidLineCount: 0,
      });
    },
  );

  it.each([undefined, 'unnamed', 'labels.csv', 'labels.JSONL'])('finds valid JSONL after a corrupted first line: %s', fileName => {
    const diagnostics = { originMismatchCount: 0, invalidLineCount: 0 };
    expect(
      parseWalletHistoryNotes(
        'bad,line,with,commas\n' + encodeBip329TransactionLabel(bip329Txid, 'Valid'),
        undefined,
        diagnostics,
        fileName,
      ),
    ).toEqual([{ transactionId: bip329Txid, memo: 'Valid' }]);
    expect(diagnostics.invalidLineCount).toBe(1);
  });

  it('counts every malformed line in a file named .jsonl', () => {
    const diagnostics = { originMismatchCount: 0, invalidLineCount: 0 };
    expect(parseWalletHistoryNotes('broken\ninvalid', undefined, diagnostics, 'labels.jsonl')).toEqual([]);
    expect(diagnostics.invalidLineCount).toBe(2);
  });

  it('keeps quoted multiline CSV memos containing JSON-looking lines intact', () => {
    const memo = `First line\n${encodeBip329TransactionLabel(bip329Txid, 'part of the CSV memo')}\nLast line`;
    const csv = [encodeCsvRow(['Date', 'Transaction ID', 'Amount', 'Memo']), encodeCsvRow(['today', bip329Txid, 1, memo])].join('\r\n');
    expect(parseWalletHistoryNotes(csv)).toEqual([{ transactionId: bip329Txid, memo }]);
  });

  it('resolves the wallet origin only when the selected file is detected as JSONL', () => {
    const origin = jest.fn(() => "wpkh([12345678/84'/0'/0'])");
    const csv = 'Date,Transaction ID,Amount,Memo\ntoday,abc123,1,Note';
    expect(parseWalletHistoryNotes(csv, origin)).toEqual([{ transactionId: 'abc123', memo: 'Note' }]);
    expect(origin).not.toHaveBeenCalled();
    const record = JSON.stringify({
      type: 'tx',
      ref: bip329Txid,
      label: 'Note',
      origin: "wpkh([12345678/84'/0'/1'])",
    });
    expect(parseWalletHistoryNotes(`bad,line,with,commas\n${record}`, origin)).toEqual([]);
    expect(origin).toHaveBeenCalledTimes(1);
  });

  it('imports and persists a matching BIP-329 transaction label', async () => {
    const notes = parseWalletHistoryNotes(
      JSON.stringify({
        type: 'tx',
        ref: bip329Txid.toUpperCase(),
        label: 'Imported label',
      }),
    );
    const metadata: Record<string, { memo?: string }> = {};
    const plan = planWalletHistoryNoteImport(notes, new Map([[bip329Txid, bip329Txid]]), metadata);
    const persist = jest.fn().mockResolvedValue(undefined);

    await applyWalletHistoryNoteUpdates(metadata, plan.updates, persist);

    expect(metadata).toEqual({ [bip329Txid]: { memo: 'Imported label' } });
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('matches transaction IDs case-insensitively and identifies overwrites', () => {
    const notes = [
      { transactionId: 'ABC123', memo: 'replacement' },
      { transactionId: 'def456', memo: 'new note' },
      { transactionId: 'same789', memo: 'unchanged' },
      { transactionId: 'not-in-wallet', memo: 'ignored' },
    ];
    const transactionMetadataKeys = new Map([
      ['abc123', 'abc123'],
      ['def456', 'metadata-for-def456'],
      ['same789', 'same789'],
    ]);
    const metadata = {
      abc123: { memo: 'existing note' },
      same789: { memo: 'unchanged' },
    };

    const plan = planWalletHistoryNoteImport(notes, transactionMetadataKeys, metadata);

    expect([...plan.updates]).toEqual([
      ['abc123', 'replacement'],
      ['metadata-for-def456', 'new note'],
    ]);
    expect(plan.overwriteCount).toBe(1);
  });

  it('uses the final imported note when a transaction appears more than once', () => {
    const plan = planWalletHistoryNoteImport(
      [
        { transactionId: 'abc123', memo: 'first' },
        { transactionId: 'abc123', memo: 'last' },
      ],
      new Map([['abc123', 'abc123']]),
      { abc123: { memo: 'existing' } },
    );

    expect([...plan.updates]).toEqual([['abc123', 'last']]);
    expect(plan.overwriteCount).toBe(1);
  });

  it('keeps new notes and only the selected overwrites', () => {
    const updates = new Map([
      ['existing-selected', 'replacement'],
      ['existing-unselected', 'skipped replacement'],
      ['without-note', 'new note'],
    ]);
    const metadata = {
      'existing-selected': { memo: 'old note' },
      'existing-unselected': { memo: 'another old note' },
    };

    expect([...selectWalletHistoryNoteUpdates(updates, metadata, new Set(['existing-selected']))]).toEqual([
      ['existing-selected', 'replacement'],
      ['without-note', 'new note'],
    ]);
  });

  it('applies planned note updates before persisting', async () => {
    const metadata = { abc123: { memo: 'existing' } };
    const persist = jest.fn(async () => {
      expect(metadata).toEqual({
        abc123: { memo: 'replacement' },
        def456: { memo: 'new note' },
      });
    });

    await applyWalletHistoryNoteUpdates(
      metadata,
      new Map([
        ['abc123', 'replacement'],
        ['def456', 'new note'],
      ]),
      persist,
    );

    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('restores existing metadata and removes new entries when persistence fails', async () => {
    const existingEntry = { memo: 'existing' };
    const metadata: Record<string, { memo?: string }> = {
      abc123: existingEntry,
    };
    const error = new Error('save failed');

    await expect(
      applyWalletHistoryNoteUpdates(
        metadata,
        new Map([
          ['abc123', 'replacement'],
          ['def456', 'new note'],
        ]),
        async () => {
          throw error;
        },
      ),
    ).rejects.toBe(error);

    expect(metadata).toEqual({ abc123: { memo: 'existing' } });
    expect(metadata.abc123).toBe(existingEntry);
  });
});

describe('temporary export cleanup', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    RNFS.__mockFsHelpers.reset();
    RNFS.readDir.mockResolvedValue([]);
    RNFS.exists.mockResolvedValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([true, false])('preserves an in-flight export during cleanup and a second export (share=%s)', async share => {
    const Share = require('react-native-share');
    const { saveDocuments } = require('@react-native-documents/picker');
    let finishExport!: () => void;
    let sheetOpened!: () => void;
    const opened = new Promise<void>(resolve => {
      sheetOpened = resolve;
    });
    const sheet = new Promise<void>(resolve => {
      finishExport = resolve;
    });
    if (share)
      Share.open.mockImplementationOnce(() => {
        sheetOpened();
        return sheet;
      });
    else
      saveDocuments.mockImplementationOnce(async () => {
        sheetOpened();
        await sheet;
        return [{ error: null }];
      });
    jest.spyOn(Date, 'now').mockReturnValue(1_793_619_200_000);
    const firstPath = '/mock/Caches/bluewallet-export-1793619200000-sample.csv';
    RNFS.__mockFsHelpers.setExists(firstPath);

    const first = writeFileAndExport('sample.csv', 'first', share);
    await opened;
    RNFS.readDir.mockResolvedValue([{ name: firstPath.split('/').pop(), path: firstPath }]);
    try {
      await cleanupTemporaryExportFiles();
      await writeFileAndExport('sample.csv', 'second', true);
      expect(RNFS.unlink).not.toHaveBeenCalledWith(firstPath);
      const paths = RNFS.writeFile.mock.calls.map(([path]: [string]) => path);
      expect(new Set(paths).size).toBe(2);
      expect(paths.every((path: string) => path.endsWith('.csv'))).toBe(true);
    } finally {
      finishExport();
      await first;
    }
    expect(RNFS.unlink).toHaveBeenCalledWith(firstPath);
  });

  it('removes all leftover BlueWallet export files from the cache', async () => {
    const now = Date.UTC(2026, 10, 2, 12);
    const stalePath = '/mock/Caches/bluewallet-export-1-old.csv';
    const freshPath = '/mock/Caches/bluewallet-export-2-fresh.jsonl';
    const unrelatedPath = '/mock/Caches/other-app-file.csv';
    for (const filePath of [stalePath, freshPath, unrelatedPath]) RNFS.__mockFsHelpers.setExists(filePath);
    RNFS.readDir.mockResolvedValue([
      {
        name: 'bluewallet-export-1-old.csv',
        path: stalePath,
        mtime: new Date(now - 25 * 60 * 60 * 1000),
      },
      {
        name: 'bluewallet-export-2-fresh.jsonl',
        path: freshPath,
        mtime: new Date(now - 60 * 60 * 1000),
      },
      {
        name: 'other-app-file.csv',
        path: unrelatedPath,
        mtime: new Date(now - 48 * 60 * 60 * 1000),
      },
    ]);

    await cleanupTemporaryExportFiles();

    expect(RNFS.unlink).toHaveBeenCalledTimes(2);
    expect(RNFS.unlink).toHaveBeenCalledWith(stalePath);
    expect(RNFS.unlink).toHaveBeenCalledWith(freshPath);
    expect(RNFS.unlink).not.toHaveBeenCalledWith(unrelatedPath);
  });

  it('removes a partially written temporary file when export writing fails', async () => {
    const now = 1_793_619_200_000;
    const temporaryPath = `/mock/Caches/bluewallet-export-${now}-sample-accounting.csv`;
    jest.spyOn(Date, 'now').mockReturnValue(now);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    RNFS.__mockFsHelpers.setExists(temporaryPath);
    RNFS.writeFile.mockRejectedValueOnce(new Error('write failed'));

    await writeFileAndExport('sample-accounting.csv', 'contents', true);

    expect(RNFS.unlink).toHaveBeenCalledWith(temporaryPath);
  });

  it('detects Apple Numbers documents before attempting to read their package data', () => {
    expect(isAppleNumbersFile('/tmp/Wallet.NUMBERS', 'Wallet.NUMBERS')).toBe(true);
    expect(isAppleNumbersFile('/tmp/provider-item', 'Wallet.numbers')).toBe(true);
    expect(isAppleNumbersFile('/tmp/Wallet.csv', 'Wallet.csv')).toBe(false);
  });
});

describe('copies of picked files', () => {
  const { pick, keepLocalCopy } = require('@react-native-documents/picker');
  const folder = '/mock/Caches/2F0C1E0A-5D1C-4C63-9D0E-7A3B6F1C9E11';
  const entry = (name: string, isDirectory = true) => ({ name, path: `/mock/Caches/${name}`, isDirectory: () => isDirectory });

  beforeEach(() => {
    jest.clearAllMocks();
    // a copy from an earlier pick, the one of this pick, and what must stay
    RNFS.readDir.mockResolvedValue([
      entry('0b7e9d52-1a3c-4f6e-8d2b-5c4a3f2e1d0c'),
      entry('2F0C1E0A-5D1C-4C63-9D0E-7A3B6F1C9E11'),
      entry('arkade'),
      entry('keyvalue.realm.management'),
      entry('0b7e9d52-1a3c-4f6e-8d2b-5c4a3f2e1d0c.realm', false),
    ]);
    RNFS.readFile.mockResolvedValue('cHNidP8BAA==');
    pick.mockResolvedValue([{ uri: 'content://provider/document/1', name: 'signed tx.psbt', hasRequestedType: true }]);
    keepLocalCopy.mockResolvedValue([{ status: 'success', localUri: `file://${folder}/signed%20tx.psbt` }]);
  });

  const removed = [['/mock/Caches/0b7e9d52-1a3c-4f6e-8d2b-5c4a3f2e1d0c'], [folder]];

  it('are removed with their folders once the file is read, and nothing else is', async () => {
    await expect(openSignedTransaction()).resolves.toBe('cHNidP8BAA==');
    expect(RNFS.unlink.mock.calls).toEqual(removed);

    RNFS.unlink.mockClear();
    await expect(pickTransaction()).resolves.toEqual({ file: 'cHNidP8BAA==', name: 'signed tx.psbt' });
    expect(RNFS.unlink.mock.calls).toEqual(removed);
  });

  it('are not removed while another pick is still reading its own', async () => {
    let finishCopy!: (copies: object[]) => void;
    keepLocalCopy.mockReturnValueOnce(new Promise(resolve => (finishCopy = resolve)));
    const slowPick = openSignedTransaction();
    await Promise.resolve();

    pick.mockRejectedValueOnce({ code: 'OPERATION_CANCELED' });
    await expect(openSignedTransaction()).resolves.toBe(false);
    expect(RNFS.unlink).not.toHaveBeenCalled();

    finishCopy([{ status: 'success', localUri: `file://${folder}/signed%20tx.psbt` }]);
    await expect(slowPick).resolves.toBe('cHNidP8BAA==');
    expect(RNFS.unlink.mock.calls).toEqual(removed);
  });

  it('are removed when the file could not be read', async () => {
    RNFS.readFile.mockRejectedValue(new Error('read failed'));

    await expect(showFilePickerAndReadFile()).resolves.toEqual({ data: false, uri: false });
    expect(RNFS.unlink.mock.calls).toEqual(removed);
  });
});
