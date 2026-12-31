import React from 'react';
import { act, render } from '@testing-library/react-native';
import { HandOffActivityType } from '../../components/types';
import NativeSettings from '../../codegen/NativeSettingsModule';
import HandOffComponent from '../../components/HandOffComponent.android';

import useScreenMenuActions from '../../hooks/useScreenMenuActions';

jest.mock('react-native/Libraries/Utilities/Platform', () => ({
  __esModule: true,
  default: { OS: 'android', Version: 37, select: (options: any) => options.android },
}));
jest.mock('../../codegen/NativeSettingsModule', () => ({
  __esModule: true,
  default: { setContinuityActivity: jest.fn(), clearContinuityActivity: jest.fn() },
}));
jest.mock('@react-navigation/native', () => ({ ...jest.requireActual('@react-navigation/native'), useIsFocused: () => true }));
jest.mock('../../hooks/context/useSettings', () => ({ useSettings: () => ({ isHandOffUseEnabled: false }) }));
jest.mock('../../hooks/useScreenMenuActions', () => jest.fn());

describe('Android Continue On', () => {
  it('allows per-screen opt-in from the native menu and clears the activity', () => {
    const view = render(<HandOffComponent type={HandOffActivityType.ReceiveOnchain} userInfo={{ address: 'bc1qexample' }} />);
    const handlers = (useScreenMenuActions as jest.Mock).mock.lastCall[0];
    act(() => handlers.toggleContinuity());
    expect(NativeSettings?.setContinuityActivity).toHaveBeenCalledWith(expect.any(String), expect.stringContaining('address=bc1qexample'));
    view.unmount();
    expect(NativeSettings?.clearContinuityActivity).toHaveBeenCalled();
  });

  it('advertises address history through the internal linking route', () => {
    jest.clearAllMocks();
    const view = render(
      <HandOffComponent
        type={HandOffActivityType.ReceiveOnchain}
        userInfo={{ address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', view: 'addressHistory' }}
      />,
    );
    act(() => (useScreenMenuActions as jest.Mock).mock.lastCall[0].toggleContinuity());
    expect(NativeSettings?.setContinuityActivity).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining('handoff/address?address='),
    );
    view.unmount();
  });

  it('does not advertise extended public keys', () => {
    jest.clearAllMocks();
    render(<HandOffComponent type={HandOffActivityType.Xpub} userInfo={{ xpub: 'xpub-example' }} />);
    expect((useScreenMenuActions as jest.Mock).mock.lastCall[0].toggleContinuity).toBeUndefined();
    expect(NativeSettings?.setContinuityActivity).not.toHaveBeenCalled();
  });
});
