/* eslint-disable no-bitwise */
// BIP 380 descriptor checksum (polymod over GF(2^5), per Bitcoin Core script/descriptor.cpp)
const INPUT_CHARSET = '0123456789()[],\'/*abcdefgh@:$%{}IJKLMNOPQRSTUVWXYZ&+-.;<=>?!^_|~ijklmnopqrstuvwxyzABCDEFGH`#"\\ ';
const CHECKSUM_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const GENERATOR = [0xf5dee51989n, 0xa9fdca3312n, 0x1bab10e32dn, 0x3706b1677an, 0x644d626ffdn];

function polymod(symbols: number[]): bigint {
  let chk = 1n;
  for (const value of symbols) {
    const top = chk >> 35n;
    chk = ((chk & 0x7ffffffffn) << 5n) ^ BigInt(value);
    for (let i = 0; i < 5; i++) {
      if ((top >> BigInt(i)) & 1n) {
        chk ^= GENERATOR[i];
      }
    }
  }
  return chk;
}

export function descriptorChecksum(desc: string): string | null {
  const groups: number[] = [];
  const symbols: number[] = [];
  for (const c of desc) {
    const v = INPUT_CHARSET.indexOf(c);
    if (v === -1) return null;
    symbols.push(v & 31);
    groups.push(v >> 5);
    if (groups.length === 3) {
      symbols.push(groups[0] * 9 + groups[1] * 3 + groups[2]);
      groups.length = 0;
    }
  }
  if (groups.length === 1) {
    symbols.push(groups[0]);
  } else if (groups.length === 2) {
    symbols.push(groups[0] * 3 + groups[1]);
  }
  const plm = polymod([...symbols, 0, 0, 0, 0, 0, 0, 0, 0]) ^ 1n;
  let checksum = '';
  for (let i = 0; i < 8; i++) {
    checksum += CHECKSUM_CHARSET[Number((plm >> BigInt(5 * (7 - i))) & 31n)];
  }
  return checksum;
}

/**
 * Returns true if the descriptor has no `#checksum` suffix, or has a single valid 8-char BIP 380 checksum.
 */
export function isDescriptorChecksumValid(descriptor: string): boolean {
  const parts = descriptor.split('#');
  if (parts.length === 1) return true;
  if (parts.length !== 2 || parts[1].length !== 8) return false;
  return descriptorChecksum(parts[0]) === parts[1];
}
