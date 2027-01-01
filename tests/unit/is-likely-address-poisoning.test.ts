import { isLikelyAddressPoisoning } from '../../helpers/isLikelyAddressPoisoning';

describe('isLikelyAddressPoisoning', () => {
  // real poisoning transaction 96e7a7a0...c419d8
  const attacker = 'bc1qr9wuw4zkjflet80lr9cr5ec8620c4fg52wua0h';
  const ours = 'bc1qr9xkxanfstzqpfd5ce0t3evwc45pnmsr2wua0h';
  const unrelated = 'bc1qatswv5uv7qetzz4n8u9u2x2ckmaxvc8qng5s7r';
  const weOwnAddress = (address: string) => address === ours;

  it('detects a real poisoning transaction', () => {
    expect(isLikelyAddressPoisoning([attacker], [ours], weOwnAddress)).toBe(true);
  });

  it('detects a longer match (8 first and 6 last characters)', () => {
    expect(isLikelyAddressPoisoning(['bc1qr9xkw4zkjflet80lr9cr5ec8620c4fg52wua0h'], [ours], weOwnAddress)).toBe(true);
  });

  it.each([
    ['P2PKH', '1BoatSxQ7mWc4ZrTf9KpLdV2nHs8JgETpy', '1BoatSLRHtKNngkdXEeobR76b53LEtETpy'],
    ['P2SH', '3HFvmZxQ7mWc4ZrTf9KpLdV2nHs8JgxcQy', '3HFvmZJhc7KbqVXXQXaa34StUPk4gxxcQy'],
  ])('detects lookalike %s addresses', (_type, input, output) => {
    expect(isLikelyAddressPoisoning([input], [output], address => address === output)).toBe(true);
  });

  it('ignores a plain payment from an unrelated address', () => {
    expect(isLikelyAddressPoisoning([unrelated], [ours], weOwnAddress)).toBe(false);
  });

  it('ignores an output that is not ours', () => {
    expect(isLikelyAddressPoisoning([attacker], [ours], () => false)).toBe(false);
  });

  it('ignores a transfer between two of our own lookalike addresses', () => {
    expect(isLikelyAddressPoisoning([attacker], [ours], address => address === ours || address === attacker)).toBe(false);
  });

  it('ignores identical addresses', () => {
    expect(isLikelyAddressPoisoning([ours], [ours], weOwnAddress)).toBe(false);
  });

  it('ignores transactions with several inputs or outputs', () => {
    expect(isLikelyAddressPoisoning([attacker, unrelated], [ours], weOwnAddress)).toBe(false);
    expect(isLikelyAddressPoisoning([attacker], [ours, unrelated], weOwnAddress)).toBe(false);
  });

  it('ignores addresses that share too few characters', () => {
    // only the first 5 match
    expect(isLikelyAddressPoisoning(['bc1qrxwuw4zkjflet80lr9cr5ec8620c4fg52wua0h'], [ours], weOwnAddress)).toBe(false);
    // only the last 3 match
    expect(isLikelyAddressPoisoning(['bc1qr9wuw4zkjflet80lr9cr5ec8620c4fg52wqa0h'], [ours], weOwnAddress)).toBe(false);
  });

  it('ignores addresses of different length', () => {
    expect(isLikelyAddressPoisoning(['bc1qr9wuw4zkjflet80lr9cr5ec8620c4g52wua0h'], [ours], weOwnAddress)).toBe(false);
  });

  it('does not throw when addresses are missing', () => {
    expect(isLikelyAddressPoisoning([], [], weOwnAddress)).toBe(false);
    expect(isLikelyAddressPoisoning([], [ours], weOwnAddress)).toBe(false);
    expect(isLikelyAddressPoisoning([attacker], [], weOwnAddress)).toBe(false);
    expect(isLikelyAddressPoisoning([''], [ours], weOwnAddress)).toBe(false);
  });
});
