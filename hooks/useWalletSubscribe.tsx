import { useEffect, useMemo, useRef, useState } from 'react';
import { useStorage } from './context/useStorage';
import { TWallet } from '../class/wallets/types';

/**
 * A React hook that provides a proxied wallet instance that automatically updates when new transactions are fetched.
 */
function useWalletSubscribe(walletID: string): TWallet;
function useWalletSubscribe(walletID: string, options: { allowMissing: true }): TWallet | undefined;
function useWalletSubscribe(walletID: string, options?: { allowMissing: true }): TWallet | undefined {
  const { wallets } = useStorage();

  // get wallet by ID or used cached wallet
  const previousWallet = useRef<TWallet | undefined>(undefined);
  const origWallet =
    wallets.find(w => w.getID() === walletID) ?? (previousWallet.current?.getID() === walletID ? previousWallet.current : undefined);
  previousWallet.current = origWallet;

  const [lastTxFetch, setLastTxFetch] = useState(() => origWallet?.getLastTxFetch());

  const walletProxy = useMemo(() => {
    return origWallet ? new Proxy(origWallet, {}) : undefined;
    // force update when lastTxFetch changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastTxFetch, origWallet]);

  // check every second for getLastTxFetch
  useEffect(() => {
    if (!origWallet) return;
    const interval = setInterval(() => {
      setLastTxFetch(origWallet.getLastTxFetch());
    }, 1000);

    return () => clearInterval(interval);
  }, [origWallet]);

  if (!walletProxy && !options?.allowMissing) throw new Error(`Wallet with ID ${walletID} not found`);
  return walletProxy;
}

export default useWalletSubscribe;
