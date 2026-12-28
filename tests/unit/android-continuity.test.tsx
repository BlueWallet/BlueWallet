import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { HandOffActivityType } from '../../components/types';
import NativeSettings from '../../codegen/NativeSettingsModule';
import HandOffComponent from '../../components/HandOffComponent.android';

jest.mock('react-native/Libraries/Utilities/Platform', () => ({
  __esModule: true,
  default: { OS: 'android', Version: 37, select: (options: any) => options.android },
}));
jest.mock('../../codegen/NativeSettingsModule', () => ({
  __esModule: true,
  default: { setContinuityActivity: jest.fn(), clearContinuityActivity: jest.fn() },
}));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('../../hooks/context/useSettings', () => ({ useSettings: () => ({ isHandOffUseEnabled: false }) }));
jest.mock('../../components/BlueText', () => 'Text');
jest.mock('../../components/TooltipMenu', () => {
  const { Text: MockText } = require('react-native');
  return ({ onPressMenuItem }: { onPressMenuItem: () => void }) => <MockText onPress={onPressMenuItem}>Toggle</MockText>;
});
jest.mock('../../loc', () => ({ __esModule: true, default: { settings: { general_continuity: 'Continuity' } } }));

describe('Android Continue On', () => {
  it('allows a per-screen opt-in and clears the advertised activity on unmount', () => {
    const view = render(<HandOffComponent type={HandOffActivityType.ReceiveOnchain} userInfo={{ address: 'bc1qexample' }} />);
    fireEvent.press(view.getByText('Toggle'));
    expect(NativeSettings?.setContinuityActivity).toHaveBeenCalledWith(expect.any(String), expect.stringContaining('address=bc1qexample'));
    view.unmount();
    expect(NativeSettings?.clearContinuityActivity).toHaveBeenCalled();
  });

  it('does not advertise extended public keys', () => {
    jest.clearAllMocks();
    const view = render(<HandOffComponent type={HandOffActivityType.Xpub} userInfo={{ xpub: 'xpub-example' }} />);
    expect(view.queryByText('Toggle')).toBeNull();
    expect(NativeSettings?.setContinuityActivity).not.toHaveBeenCalled();
  });
});
