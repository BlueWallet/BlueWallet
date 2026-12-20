import React, { createContext, useContext, useMemo, useState } from 'react';
import type { Action } from '../components/types';

type ElectrumHeader = { actions: Action[]; onPressMenuItem: (id: string) => void };
type WalletSearch = { onChange: (text: string) => void; onFocusChange: (focused: boolean) => void };
type HeaderContextValue = {
  walletSearch?: WalletSearch;
  setWalletSearch: React.Dispatch<React.SetStateAction<WalletSearch | undefined>>;
  confirmAction?: () => void;
  setConfirmAction: React.Dispatch<React.SetStateAction<(() => void) | undefined>>;
  electrumHeader?: ElectrumHeader;
  setElectrumHeader: React.Dispatch<React.SetStateAction<ElectrumHeader | undefined>>;
};

const HeaderContext = createContext<HeaderContextValue>({
  setConfirmAction: () => {},
  setElectrumHeader: () => {},
  setWalletSearch: () => {},
});

export const ScreenHeaderProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [walletSearch, setWalletSearch] = useState<WalletSearch | undefined>();
  const [confirmAction, setConfirmAction] = useState<(() => void) | undefined>();
  const [electrumHeader, setElectrumHeader] = useState<ElectrumHeader | undefined>();
  const value = useMemo(
    () => ({ confirmAction, setConfirmAction, electrumHeader, setElectrumHeader, walletSearch, setWalletSearch }),
    [confirmAction, electrumHeader, walletSearch],
  );
  return <HeaderContext.Provider value={value}>{children}</HeaderContext.Provider>;
};

export const useScreenHeader = () => useContext(HeaderContext);
