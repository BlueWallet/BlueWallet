import { arkErrorMessage } from '../../helpers/arkErrorMessage';
import { ArkWalletError } from '../../class/wallets/lightning-ark-wallet';
import loc from '../../loc';

describe('arkErrorMessage', () => {
  it('fills the text of a code with its params', () => {
    expect(arkErrorMessage(new ArkWalletError('below-min', { min: 5000 }))).toBe(loc.formatString(loc.receive.minSats, { min: 5000 }));
    expect(arkErrorMessage(new ArkWalletError('below-min', { min: 5000 }))).toContain('5000');
  });

  it('says a code without params in words', () => {
    expect(arkErrorMessage(new ArkWalletError('already-paid'))).toBe(loc.lnd.alreadyPaid);
  });

  it('passes any other error through', () => {
    expect(arkErrorMessage(new Error('insufficient funds'))).toBe('insufficient funds');
  });
});
