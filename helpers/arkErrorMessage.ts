import { ArkWalletError } from '../class/wallets/lightning-ark-wallet';
import loc from '../loc';
import { errorMessage } from './errorMessage';

/** The alert text for a failed Arkade call; errors from elsewhere keep their own message. */
export const arkErrorMessage = (e: unknown): string => {
  if (!(e instanceof ArkWalletError)) return errorMessage(e);
  switch (e.code) {
    case 'already-paid':
      return loc.lnd.alreadyPaid;
    case 'already-paying':
      return loc.lnd.alreadyPaying;
    case 'amount-required':
      return loc.lnd.amountRequired;
    case 'other-operator':
      return loc.lnd.arkadeOtherOperator;
    case 'below-min':
      return loc.formatString(loc.receive.minSats, { ...e.params });
    case 'above-max':
      return loc.formatString(loc.receive.maxSats, { ...e.params });
    case 'send-recoverable':
      return loc.lnd.sendRecoverable;
    case 'send-refunded':
      return loc.lndViewInvoice.payment_refunded;
    case 'send-refunding':
      return loc.lnd.sendRefunding;
    case 'send-failed':
      return loc.lndViewInvoice.payment_failed;
    case 'receive-unavailable':
      return loc.lnd.receiveUnavailable;
  }
};
