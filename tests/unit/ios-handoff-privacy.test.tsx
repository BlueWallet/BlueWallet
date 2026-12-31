import React from 'react';
import { render } from '@testing-library/react-native';
import Handoff from 'react-native-handoff';
import HandOffComponent from '../../components/HandOffComponent.ios';
import { HandOffActivityType } from '../../components/types';

jest.mock('../../class/blue-app', () => ({ BlueApp: { HANDOFF_STORAGE_KEY: 'HandOff' } }));
jest.mock('../../blue_modules/currency', () => ({ GROUP_IO_BLUEWALLET: 'group.io.bluewallet.bluewallet' }));
jest.mock('react-native-handoff', () => ({ __esModule: true, default: jest.fn(() => null) }));
jest.mock('@react-navigation/native', () => ({ ...jest.requireActual('@react-navigation/native'), useIsFocused: () => true }));
jest.mock('../../hooks/context/useSettings', () => ({ useSettings: () => ({ isHandOffUseEnabled: true }) }));
jest.mock('../../hooks/useScreenMenuActions', () => jest.fn());

describe('iOS Handoff privacy', () => {
  beforeEach(() => jest.clearAllMocks());

  it('does not advertise an xpub URL to a third-party website', () => {
    render(<HandOffComponent type={HandOffActivityType.Xpub} url="https://example.com/?q=xpub-test" />);
    expect(Handoff).not.toHaveBeenCalled();
  });

  it('does not advertise transaction IDs that cannot be restored', () => {
    render(<HandOffComponent type={HandOffActivityType.Transaction} userInfo={{ hash: 'ark-test', walletID: 'wallet' }} />);
    expect(Handoff).not.toHaveBeenCalled();
  });

  it('does not advertise an explorer activity that cannot be restored', () => {
    render(<HandOffComponent type={HandOffActivityType.ViewInBlockExplorer} url="https://example.com/tx/test" />);
    expect(Handoff).not.toHaveBeenCalled();
  });

  it('refuses backup secrets', () => {
    render(
      <HandOffComponent
        type={HandOffActivityType.Xpub}
        userInfo={{ xpub: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about' }}
      />,
    );
    expect(Handoff).not.toHaveBeenCalled();
  });

  it('continues to advertise an explicit xpub activity without a web URL', () => {
    render(
      <HandOffComponent
        type={HandOffActivityType.Xpub}
        userInfo={{
          xpub: 'xpub6CDgeTHt97zmW24XoYdjH9PVFMUj6qcYAe9SZXMKRKJbvTNeZhutNkQqajLyZrQ9DCqdnGenKhBD6UTrT1nHnoLCfFHkdeX8hDsZx1je6b2',
        }}
      />,
    );
    expect(Handoff).toHaveBeenCalled();
  });
});

it('advertises a valid address-history activity without a web URL', () => {
  jest.clearAllMocks();
  const address = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
  render(<HandOffComponent type={HandOffActivityType.ReceiveOnchain} userInfo={{ address, view: 'addressHistory' }} />);
  expect(Handoff).toHaveBeenCalledWith(
    expect.objectContaining({ userInfo: { address, view: 'addressHistory' }, url: undefined }),
    undefined,
  );
});
