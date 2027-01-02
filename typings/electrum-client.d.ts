declare module 'electrum-client' {
  type ElectrumTransactionWithHex = import('../blue_modules/BlueElectrum').ElectrumTransactionWithHex;

  /** JSON-RPC error object, also what single requests reject with (a plain object, not Error) */
  export type ElectrumError = {
    code: number;
    message: string;
  };

  /** one frame of a batch response, `param` is the request argument the lib attaches to it. Has either `result` or `error` */
  export type ElectrumBatchItem<T> = {
    param: string;
    result?: T;
    error?: ElectrumError;
  };

  export type ElectrumBalance = {
    confirmed: number;
    unconfirmed: number;
  };

  export type ElectrumHistoryItem = {
    tx_hash: string;
    /** 0 or -1 when unconfirmed */
    height: number;
    /** mempool transactions only */
    fee?: number;
  };

  export type ElectrumMempoolItem = {
    tx_hash: string;
    /** -1 if it has unconfirmed inputs */
    height: 0 | -1;
    fee: number;
  };

  export type ElectrumUnspent = {
    tx_hash: string;
    tx_pos: number;
    height: number;
    value: number;
  };

  export type ElectrumPeerCertificate = { pubkey?: string | Uint8Array; raw?: string | Uint8Array } | null | undefined;

  export default class ElectrumClient {
    /**
     * `net` & `tls` are injected socket implementations (node's or react-native-tcp-socket).
     * The lib coerces `port` with `+port`, so `undefined` makes `connect()` fail
     */
    constructor(
      net: unknown,
      tls: unknown,
      port: number | undefined,
      host: string,
      protocol: 'tcp' | 'tls' | 'ssl',
      /** passed to the TLS socket, where `rejectUnauthorized` is `false` unless set here */
      options?: { rejectUnauthorized?: boolean },
    );

    host: string;
    port: number | undefined;
    /** timestamp (ms) of the last request, 0 if there were none */
    timeLastCall: number;

    onError: (e: Error) => void;

    /** the socket. Only a TLS one has `getPeerCertificate`: node returns the certificate, react-native-tcp-socket a promise of it */
    conn: { getPeerCertificate: () => ElectrumPeerCertificate | Promise<ElectrumPeerCertificate> };

    connect(): Promise<void>;
    /** connects and does the `server.version` handshake */
    initElectrum(
      electrumConfig: { client: string; version: string },
      persistencePolicy?: { maxRetry: number; callback: (() => void) | null },
    ): Promise<[serverSoftware: string, protocolVersion: string]>;

    close(): void;

    server_banner(): Promise<string>;
    server_version(clientName: string, protocolVersion: string): Promise<[serverSoftware: string, protocolVersion: string]>;
    server_features(): Promise<unknown>;
    /** server replies with `null`, in which case the lib resolves with the whole JSON-RPC frame */
    server_ping(): Promise<unknown>;

    blockchainScripthash_getBalance(scripthash: string): Promise<ElectrumBalance>;
    blockchainScripthash_getBalanceBatch(scripthashes: string[]): Promise<ElectrumBatchItem<ElectrumBalance>[]>;
    blockchainScripthash_getHistory(scripthash: string): Promise<ElectrumHistoryItem[]>;
    blockchainScripthash_getHistoryBatch(scripthashes: string[]): Promise<ElectrumBatchItem<ElectrumHistoryItem[]>[]>;
    blockchainScripthash_getMempool(scripthash: string): Promise<ElectrumMempoolItem[]>;
    blockchainScripthash_listunspent(scripthash: string): Promise<ElectrumUnspent[]>;
    blockchainScripthash_listunspentBatch(scripthashes: string[]): Promise<ElectrumBatchItem<ElectrumUnspent[]>[]>;

    blockchainBlock_header(height: number): Promise<string>;
    /** BTC per kilobyte, -1 if the server has no estimate */
    blockchainEstimatefee(numberOfBlocks: number): Promise<number>;
    blockchainHeaders_subscribe(): Promise<{ height: number; hex: string }>;
    /** resolves with txid */
    blockchainTransaction_broadcast(rawtx: string): Promise<string>;
    /** some servers (EPS) ignore `verbose` and reply with plain txhex */
    blockchainTransaction_get: {
      (txHash: string, verbose?: false): Promise<string>;
      (txHash: string, verbose: boolean): Promise<ElectrumTransactionWithHex | string>;
    };

    blockchainTransaction_getBatch(
      txHashes: string[],
      verbose?: boolean,
    ): Promise<ElectrumBatchItem<ElectrumTransactionWithHex | string>[]>;

    /** array of [fee, vsize] pairs */
    mempool_getFeeHistogram(): Promise<[fee: number, vsize: number][]>;
  }
}
