export type ReceiveDetailsStackParamList = {
  ReceiveDetails: {
    walletID?: string;
    fromContinuity?: boolean;
    address?: string;
    allowBIP47?: boolean;
    isBIP47Enabled?: boolean;
    toggleBIP47RequestedAt?: number;
    customLabel?: string;
    customAmount?: string;
    customUnit?: import('../models/bitcoinUnits').BitcoinUnit;
    bip21encoded?: string;
    isCustom?: boolean;
    headerShareMessage?: string;
  };
  ReceiveCustomAmount: {
    address: string;
    currentLabel?: string;
    currentAmount?: string;
    currentUnit?: import('../models/bitcoinUnits').BitcoinUnit;
    preferredUnit?: import('../models/bitcoinUnits').BitcoinUnit;
  };
  ReceiveMoreOptions: {
    address: string;
    currentLabel?: string;
    currentAmount?: string;
    currentUnit?: import('../models/bitcoinUnits').BitcoinUnit;
    preferredUnit?: import('../models/bitcoinUnits').BitcoinUnit;
  };
  AddressHistory: { address: string };
  ReceiveAddressLabel: {
    address: string;
  };
};
