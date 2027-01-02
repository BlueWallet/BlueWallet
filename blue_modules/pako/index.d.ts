// only the part of the API that BlueWallet uses

interface Options {
  /** negative for a raw stream, without zlib header and checksum */
  windowBits?: number;
}

export function deflate(data: Uint8Array, options?: Options): Uint8Array;
export function inflate(data: Uint8Array, options?: Options): Uint8Array;

declare const pako: { deflate: typeof deflate; inflate: typeof inflate };
export default pako;
