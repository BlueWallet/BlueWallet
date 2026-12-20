import { Keyboard } from 'react-native';

import { createImportWalletOptions } from '../../navigation/AddWalletStack';
import type { AddWalletStackParamList } from '../../navigation/AddWalletStack';
import type { ScreenDeps } from '../../components/navigationStyle';

type ImportWalletDeps = ScreenDeps<AddWalletStackParamList, 'ImportWallet'>;

jest.mock('../../blue_modules/environment', () => ({ isIOS26OrHigher: true, isHandset: true, isDesktop: false }));

jest.mock('../../typings/CommonToolTipActions', () => ({
  CommonToolTipActions: {
    Passphrase: { id: 'passphrase', text: 'Passphrase' },
    SearchAccount: { id: 'searchAccounts', text: 'Search accounts' },
    ClearClipboard: { id: 'clearClipboard', text: 'Clear clipboard' },
  },
}));

describe('createImportWalletOptions', () => {
  it('dismisses the keyboard before toggling ImportWallet menu state', () => {
    const dismissSpy = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    const setParams = jest.fn();
    const options = createImportWalletOptions({
      barStyle: 'dark-content',
      closeImage: 1,
      colors: {
        foregroundColor: '#000',
      },
    } as any)({
      navigation: {
        getState: () => ({ index: 0 }),
        goBack: jest.fn(),
        setParams,
      } as unknown as ImportWalletDeps['navigation'],
      route: {
        params: {
          askPassphraseMenuState: false,
          searchAccountsMenuState: false,
          clearClipboardMenuState: true,
        },
      } as ImportWalletDeps['route'],
    });

    const unstableItems = options.unstable_headerRightItems as unknown as
      | (() => Array<{ menu?: { items: Array<{ onPress?: () => void }> } }>)
      | undefined;

    if (unstableItems) {
      const menuButton = unstableItems()[0];
      menuButton.menu?.items[0].onPress?.();
    } else {
      const headerRightElement = (options.headerRight as unknown as () => { props: { onPressMenuItem: (id: string) => void } })();
      headerRightElement.props.onPressMenuItem('passphrase');
    }

    expect(dismissSpy).toHaveBeenCalledTimes(1);
    expect(setParams).toHaveBeenCalledWith({ askPassphraseMenuState: true });
  });

  it('uses a native close button only when import is the first screen', () => {
    const goBack = jest.fn();
    const theme = { barStyle: 'dark-content', closeImage: 1, colors: { foregroundColor: '#000' } } as any;
    const optionsForIndex = (index: number) => createImportWalletOptions(theme)({
      navigation: { getState: () => ({ index }), goBack, setParams: jest.fn() } as unknown as ImportWalletDeps['navigation'],
      route: { params: {} } as ImportWalletDeps['route'],
    });

    const item = optionsForIndex(0).unstable_headerLeftItems?.({} as any)[0];
    expect(item?.type).toBe('button');
    if (item?.type === 'button') item.onPress();
    expect(goBack).toHaveBeenCalledTimes(1);
    expect(optionsForIndex(1).unstable_headerLeftItems).toBeUndefined();
  });

});
