import { createConfirmOptions, createTransactionOptions } from '../../navigation/SendDetailsStack';
import { unlockWithBiometrics } from '../../hooks/useBiometrics';
import { writeFileAndExport } from '../../blue_modules/fs';

jest.mock('../../blue_modules/environment', () => ({ isHandset: false, isIOS26OrHigher: false, isDesktop: false }));
jest.mock('../../hooks/useBiometrics', () => ({ unlockWithBiometrics: jest.fn(), useBiometrics: jest.fn() }));
jest.mock('../../blue_modules/fs', () => ({ writeFileAndExport: jest.fn() }));

const theme = { barStyle: 'dark-content', colors: { foregroundColor: '#000' } } as any;
const recipients = [{ address: 'bc1qexample', value: 5000 }];
const params = { fee: 0.00001, recipients, memo: 'test', tx: '02000000', satoshiPerByte: 2 };
const navigation = { getState: () => ({ index: 1 }), navigate: jest.fn(), goBack: jest.fn() };

describe('send stack header actions', () => {
  beforeEach(() => jest.clearAllMocks());

  it('opens transaction details after biometric authentication', async () => {
    (unlockWithBiometrics as jest.Mock).mockResolvedValue(true);
    const options = createConfirmOptions(theme, async () => true)({ navigation: navigation as any, route: { params } as any });
    const item = options.unstable_headerRightItems?.({} as any)[0];
    expect(item?.type).toBe('button');
    if (item?.type === 'button') {
      expect(item.accessibilityLabel).toBe('Details');
      await item.onPress();
    }
    expect(unlockWithBiometrics).toHaveBeenCalledTimes(1);
    expect(navigation.navigate).toHaveBeenCalledWith('CreateTransaction', { ...params, feeSatoshi: 1000 });
  });

  it('opens details without prompting when biometrics are disabled', async () => {
    const options = createConfirmOptions(theme, async () => false)({ navigation: navigation as any, route: { params } as any });
    const item = options.unstable_headerRightItems?.({} as any)[0];
    if (item?.type === 'button') await item.onPress();
    expect(unlockWithBiometrics).not.toHaveBeenCalled();
    expect(navigation.navigate).toHaveBeenCalledWith('CreateTransaction', { ...params, feeSatoshi: 1000 });
  });

  it('does not navigate when biometric authentication fails', async () => {
    (unlockWithBiometrics as jest.Mock).mockResolvedValue(false);
    const options = createConfirmOptions(theme, async () => true)({ navigation: navigation as any, route: { params } as any });
    const item = options.unstable_headerRightItems?.({} as any)[0];
    if (item?.type === 'button') await item.onPress();
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('exports the current transaction from the share button', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(123);
    const options = createTransactionOptions(theme)({ navigation: navigation as any, route: { params } as any });
    const item = options.unstable_headerRightItems?.({} as any)[0];
    if (item?.type === 'button') await item.onPress();
    expect(writeFileAndExport).toHaveBeenCalledWith('123.txn', params.tx, false);
    now.mockRestore();
  });
});
