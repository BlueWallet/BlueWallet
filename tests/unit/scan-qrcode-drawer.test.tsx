import React, { useState } from 'react';
import { BackHandler, Button, Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { getDrawerStatusFromState } from '@react-navigation/drawer';
import type { DrawerContentComponentProps } from '@react-navigation/drawer';
import { check, request, RESULTS } from 'react-native-permissions';
import { Navigation } from '../../App';
import { navigationGuardRouter } from '../../navigation/navigationGuard';
import { getCurrentWalletID, navigationRef } from '../../NavigationService';
import { scannerRemoved, useScanQRCode } from '../../hooks/useScanQRCode';
import DrawerRoot from '../../navigation/DrawerRoot';
import { ROOT_NAVIGATOR_ID } from '../../navigation/rootNavigatorId';
import type { DetailViewStackParamList } from '../../navigation/DetailViewStackParamList';
import ScanQRCode from '../../screen/send/ScanQRCode';
import SelectWallet from '../../screen/wallets/SelectWallet';
import { showImagePickerAndReadImage } from '../../blue_modules/fs';

// Keep the drawer router and mock only the native gesture and animation view.
jest.mock('react-native-drawer-layout', () => ({
  Drawer: ({
    children,
    open,
    renderDrawerContent,
  }: {
    children: React.ReactNode;
    open: boolean;
    renderDrawerContent: () => React.ReactNode;
  }) => (
    <>
      {open && renderDrawerContent()}
      {children}
    </>
  ),
}));
jest.mock('../../hooks/useCompanionListeners', () => () => {});
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: mockWideLayout ? 1024 : 390, height: 800, scale: 1, fontScale: 1 }),
}));
jest.mock('../../blue_modules/hapticFeedback', () => ({
  __esModule: true,
  default: jest.fn(),
  HapticFeedbackTypes: { Selection: 'selection' },
}));
jest.mock('../../blue_modules/fs', () => ({ showImagePickerAndReadImage: jest.fn() }));
jest.mock('../../hooks/context/useStorage', () => ({
  useStorage: () => ({ wallets: mockWallets, walletsInitialized: true, saveToDisk: jest.fn() }),
}));
jest.mock('../../hooks/useBiometrics', () => ({
  useBiometrics: () => ({ isBiometricUseEnabled: jest.fn() }),
  unlockWithBiometrics: jest.fn(),
}));
jest.mock('@react-navigation/devtools', () => ({ useLogger: jest.fn() }));
jest.mock('../../navigation/linking', () => ({ linking: undefined }));
jest.mock('../../components/Context/StorageProvider', () => ({ StorageProvider: 'StorageProvider' }));
jest.mock('../../components/Context/SettingsProvider', () => ({ SettingsProvider: 'SettingsProvider' }));

let mockWideLayout = false;
const Root = createNativeStackNavigator<DetailViewStackParamList>();
const Detail = createNativeStackNavigator();
const selectedWalletID = 'selected-wallet';
const scannedAddress = 'scanned-address';
const mockWallets = [{ getID: () => 'refill-source' }];

jest.mock('../../components/WalletsCarousel', () => ({
  __esModule: true,
  default: function MockWalletsCarousel({
    data,
    onPress,
  }: {
    data: typeof mockWallets;
    onPress: (wallet: (typeof mockWallets)[number]) => void;
  }) {
    const { goBack } = useNavigation();
    return (
      <>
        <Button title="Choose refill wallet" onPress={() => onPress(data[0])} />
        <Button title="Cancel wallet selection" onPress={goBack} />
      </>
    );
  },
}));

jest.mock('../../screen/wallets/DrawerList', () => ({
  __esModule: true,
  default: ({ navigation }: DrawerContentComponentProps) => (
    <Button
      title="Select sidebar wallet"
      onPress={() =>
        navigation.navigate('DetailViewStackScreensStack', {
          screen: 'WalletTransactions',
          params: { walletID: selectedWalletID },
        })
      }
    />
  ),
}));

function WalletTransactions() {
  const scan = useScanQRCode();
  const { navigate } = useNavigation();
  const params = useRoute().params as DetailViewStackParamList['WalletTransactions'];
  const [resultText, setResultText] = useState('idle');
  return (
    <>
      <Text>Wallet transactions</Text>
      <Text>{resultText}</Text>
      {params.refillWalletID ? <Text>{params.refillWalletID}</Text> : null}
      <Button title="Pick refill wallet" onPress={() => navigate('SelectWallet', { availableWalletIDs: ['refill-source'] })} />
      <Button
        title="Scan from wallet"
        onPress={async () => {
          const result = await scan();
          setResultText(result.status === 'scanned' ? result.data : result.status);
        }}
      />
    </>
  );
}

function WalletStack() {
  return (
    <Detail.Navigator>
      <Detail.Screen
        name="WalletTransactions"
        initialParams={{ walletID: mockWideLayout ? 'initial-wallet' : selectedWalletID }}
        component={WalletTransactions}
      />
      <Detail.Screen name="SelectWallet" component={SelectWallet} />
    </Detail.Navigator>
  );
}

jest.mock('../../navigation/DetailViewScreensStack', () => () => <WalletStack />);

jest.mock('../../components/CameraScreen', () => ({
  __esModule: true,
  default: ({
    onReadCode,
    onCancelButtonPress,
    onImagePickerButtonPress,
  }: {
    onReadCode: (event: { nativeEvent: { codeStringValue: string } }) => void;
    onCancelButtonPress: () => void;
    onImagePickerButtonPress: () => void;
  }) => (
    <>
      <Button title="Complete scan" onPress={() => onReadCode({ nativeEvent: { codeStringValue: scannedAddress } })} />
      <Button title="Cancel scan" onPress={onCancelButtonPress} />
      <Button title="Choose scan image" onPress={onImagePickerButtonPress} />
    </>
  ),
}));

function TestRoot() {
  return (
    <Root.Navigator
      id={ROOT_NAVIGATOR_ID}
      UNSTABLE_router={navigationGuardRouter}
      screenOptions={{ animation: 'none', headerShown: false }}
    >
      <Root.Screen name="DrawerRoot" component={DrawerRoot} />
      <Root.Screen
        name="ScanQRCode"
        component={ScanQRCode}
        options={{ presentation: 'modal' }}
        listeners={({ route }) => ({
          beforeRemove: () => scannerRemoved(route.params.requestId),
        })}
      />
    </Root.Navigator>
  );
}

jest.mock('../../navigation/MasterView', () => () => <TestRoot />);

const currentDrawerStatus = () => {
  const drawer = navigationRef.getRootState()?.routes.find(route => route.name === 'DrawerRoot')?.state;
  if (!drawer) throw new Error('Expected the drawer to remain mounted');
  return getDrawerStatusFromState(drawer as Parameters<typeof getDrawerStatusFromState>[0]);
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.mocked(check).mockResolvedValue(RESULTS.GRANTED);
  jest.mocked(request).mockResolvedValue(RESULTS.GRANTED);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test.each([false, true])('returns scan results and back actions to the wallet with the drawer preserved (wide: %s)', async wide => {
  const warn = jest.spyOn(console, 'warn');
  mockWideLayout = wide;
  let allowCamera!: () => void;
  jest.mocked(request).mockImplementationOnce(
    () =>
      new Promise<Awaited<ReturnType<typeof request>>>(resolve => {
        allowCamera = () => resolve(RESULTS.GRANTED);
      }),
  );
  let hardwareBack!: () => boolean | null | undefined;
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    hardwareBack = () => handler({ type: 'hardwareBackPress', timeStamp: Date.now() });
    return { remove: jest.fn() };
  });
  render(<Navigation colorScheme="light" />);
  await act(async () => {});
  if (wide) fireEvent.press(screen.getByText('Select sidebar wallet'));
  const drawerStatus = wide ? 'open' : 'closed';
  expect(currentDrawerStatus()).toBe(drawerStatus);

  fireEvent.press(screen.getByText('Scan from wallet'));
  expect(navigationRef.getCurrentRoute()?.name).toBe('WalletTransactions');
  await act(async () => {
    allowCamera();
  });
  expect(screen.getByText('Complete scan')).toBeVisible();
  expect(navigationRef.getCurrentRoute()?.name).toBe('ScanQRCode');
  expect(JSON.parse(JSON.stringify(navigationRef.getCurrentRoute()?.params))).toEqual({ requestId: expect.any(String) });
  expect(getCurrentWalletID()).toBe(selectedWalletID);

  await act(async () => fireEvent.press(screen.getByText('Complete scan')));
  expect(screen.getByText(scannedAddress)).toBeVisible();
  expect(currentDrawerStatus()).toBe(drawerStatus);

  await act(async () => {
    fireEvent.press(screen.getByText('Scan from wallet'));
  });
  expect(navigationRef.getCurrentRoute()?.name).toBe('ScanQRCode');
  if (wide) {
    act(() => {
      expect(hardwareBack()).toBe(true);
    });
  } else {
    fireEvent.press(screen.getByText('Cancel scan'));
  }
  await act(async () => {});
  expect(screen.getByText('cancelled')).toBeVisible();
  expect(navigationRef.getCurrentRoute()?.name).toBe('WalletTransactions');
  expect(getCurrentWalletID()).toBe(selectedWalletID);
  expect(currentDrawerStatus()).toBe(drawerStatus);
  expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('Non-serializable values were found in the navigation state'));
});

test('discards an image result that arrives after the modal has been removed', async () => {
  mockWideLayout = true;
  let resolveImage!: (data: string) => void;
  jest.mocked(showImagePickerAndReadImage).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        resolveImage = resolve;
      }),
  );
  render(<Navigation colorScheme="light" />);
  await act(async () => {});
  await act(async () => {
    fireEvent.press(screen.getByText('Scan from wallet'));
  });
  fireEvent.press(screen.getByText('Choose scan image'));
  act(() => navigationRef.goBack());
  await act(async () => {});
  expect(screen.getByText('cancelled')).toBeVisible();

  await act(async () => {
    fireEvent.press(screen.getByText('Scan from wallet'));
  });
  await act(async () => {
    resolveImage('stale image');
  });
  expect(screen.getByText('Complete scan')).toBeVisible();
  await act(async () => fireEvent.press(screen.getByText('Complete scan')));
  expect(screen.getByText(scannedAddress)).toBeVisible();
  expect(screen.queryByText('stale image')).toBeNull();
});

test('returns the refill wallet ID without changing the active drawer wallet', async () => {
  mockWideLayout = true;
  const warn = jest.spyOn(console, 'warn');
  render(<Navigation colorScheme="light" />);
  await act(async () => {});
  fireEvent.press(screen.getByText('Select sidebar wallet'));
  fireEvent.press(screen.getByText('Pick refill wallet'));
  expect(navigationRef.getCurrentRoute()?.params).toEqual({ availableWalletIDs: ['refill-source'] });
  fireEvent.press(screen.getByText('Cancel wallet selection'));
  expect(screen.queryByText('refill-source')).toBeNull();

  fireEvent.press(screen.getByText('Pick refill wallet'));
  const drawerStatus = currentDrawerStatus();
  fireEvent.press(screen.getByText('Choose refill wallet'));
  expect(screen.getByText('refill-source')).toBeVisible();
  expect(getCurrentWalletID()).toBe(selectedWalletID);
  expect(currentDrawerStatus()).toBe(drawerStatus);
  expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('Non-serializable values were found in the navigation state'));
});
