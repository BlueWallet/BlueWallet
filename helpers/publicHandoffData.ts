import { MultisigHDWallet } from '../class/wallets/multisig-hd-wallet';
import { WatchOnlyWallet } from '../class/wallets/watch-only-wallet';
import { WalletDescriptor } from '../class/wallet-descriptor';

/** Return only recognized public wallet material. Never put arbitrary backup text in a system activity. */
export function publicHandoffData(value: string): string | null {
  if (!value || value.length > 16000 || /(?:xprv|yprv|zprv|Yprv|Zprv)/.test(value)) return null;
  try {
    let data = value.trim();
    if (data.includes('\n')) {
      const lines: string[] = [];
      for (const raw of data.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || /^Name:/.test(line) || (line.startsWith('#') && !/^# derivation:/.test(line))) continue;
        if (
          !/^(?:Policy: \d+ of \d+|Derivation: m(?:\/[0-9]+['hH]?)+|Format: (?:P2WSH|P2SH-P2WSH|P2SH)|# derivation: m(?:\/[0-9]+['hH]?)+|[0-9a-fA-F]{8}: [xyzYZ]pub[1-9A-HJ-NP-Za-km-z]+)$/.test(
            line,
          )
        )
          return null;
        lines.push(line);
      }
      data = lines.join('\n');
    } else if (!/^[a-zA-Z0-9\[\]()/,*#'<>;]+$/.test(data)) return null;

    if (data.includes('Policy:') || data.includes('sortedmulti(')) {
      const wallet = new MultisigHDWallet().setSecret(data);
      if (wallet.getN() < 2 || wallet.getM() < 1 || wallet.getM() > wallet.getN()) return null;
      for (let i = 1; i <= wallet.getN(); i++) {
        if (!MultisigHDWallet.isXpubValid(wallet.getCosigner(i))) return null;
      }
      return data;
    }
    const wallet = new WatchOnlyWallet().setSecret(data);
    return wallet.isHd() && wallet.valid() ? data : null;
  } catch (_) {
    return null;
  }
}

/** Compare the actual multisig policy and keys, independent of file labels and order. */
export function multisigIdentity(wallet: MultisigHDWallet): string {
  const keys: string[] = [];
  for (let i = 1; i <= wallet.getN(); i++) keys.push(WalletDescriptor.normalizeToXpub(wallet.getCosignerXpub(i)));
  return JSON.stringify([wallet.getM(), wallet.getFormat(), keys.sort()]);
}
