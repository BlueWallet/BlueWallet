import React from 'react';
import { act, render, waitFor } from '@testing-library/react-native';
import ScanQRCode from '../../screen/send/ScanQRCode';
import { isCameraAuthorizationStatusGranted } from '../../helpers/scan-qr';

const mockGoBack = jest.fn();
const mockRouteParams: { current: Record<string, unknown> } = { current: {} };
const mockCamera: { onReadCode?: (event: { nativeEvent: { codeStringValue: string } }) => void } = {};

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ goBack: mockGoBack, getState: () => ({ routes: [] }) }),
  useRoute: () => ({ params: mockRouteParams.current }),
  useIsFocused: () => true,
  StackActions: { popTo: jest.fn() },
}));
jest.mock('../../helpers/scan-qr', () => ({
  ...jest.requireActual('../../helpers/scan-qr'),
  isCameraAuthorizationStatusGranted: jest.fn(),
}));
jest.mock('../../components/CameraScreen', () => ({
  __esModule: true,
  default: (props: { onReadCode: (event: { nativeEvent: { codeStringValue: string } }) => void }) => {
    mockCamera.onReadCode = props.onReadCode;
    return null;
  },
}));
jest.mock('../../components/SafeArea', () => ({ __esModule: true, default: ({ children }: { children: unknown }) => children }));
jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: {} }) }));

const renderScanner = async (params: Record<string, unknown>) => {
  mockRouteParams.current = params;
  const screen = render(<ScanQRCode />);
  await waitFor(() => expect(mockCamera.onReadCode).toBeDefined());
  return screen;
};

const readCode = (data: string) => act(() => mockCamera.onReadCode!({ nativeEvent: { codeStringValue: data } }));

describe('ScanQRCode rawText mode', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(isCameraAuthorizationStatusGranted).mockResolvedValue(true);
    mockCamera.onReadCode = undefined;
    mockRouteParams.current = {};
  });

  it('delivers a UR-looking passphrase unchanged and goes back', async () => {
    const onBarScanned = jest.fn();
    await renderScanner({ onBarScanned, rawText: true });

    readCode('urban42');

    expect(onBarScanned).toHaveBeenCalledWith('urban42', false);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('delivers a passphrase starting with B$ unchanged', async () => {
    const onBarScanned = jest.fn();
    await renderScanner({ onBarScanned, rawText: true });

    readCode('B$passphrase');

    expect(onBarScanned).toHaveBeenCalledWith('B$passphrase', false);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('keeps leading, trailing and inner spaces in the passphrase', async () => {
    const onBarScanned = jest.fn();
    await renderScanner({ onBarScanned, rawText: true });

    readCode('  two  words ');

    expect(onBarScanned).toHaveBeenCalledWith('  two  words ', false);
  });

  it('delivers only once when the camera reports the same frame again', async () => {
    const onBarScanned = jest.fn();
    await renderScanner({ onBarScanned, rawText: true });

    readCode('urban42');
    readCode('urban42');

    expect(onBarScanned).toHaveBeenCalledTimes(1);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });
});
