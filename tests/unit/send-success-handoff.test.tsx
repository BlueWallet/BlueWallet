import React from 'react';
import { render } from '@testing-library/react-native';
import Success from '../../screen/send/success';
import { HandOffActivityType } from '../../components/types';

let mockParams: Record<string, unknown> = {};
const mockHandoff = jest.fn((_props: unknown) => null);
jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({ params: mockParams }),
  useNavigation: () => ({ getParent: jest.fn(), popTo: jest.fn() }),
}));
jest.mock('../../components/HandOffComponent', () => ({ __esModule: true, default: (props: unknown) => mockHandoff(props) }));
jest.mock('../../components/themes', () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock('lottie-react-native', () => 'LottieView');
jest.mock('../../components/SafeArea', () => ({ children }: { children: React.ReactNode }) => <>{children}</>);
jest.mock('../../components/BlueCard', () => ({ children }: { children: React.ReactNode }) => <>{children}</>);
jest.mock('../../components/Button', () => 'Button');

beforeEach(() => {
  mockParams = {};
  mockHandoff.mockClear();
});

it('offers a restorable transaction without advertising an explorer URL', () => {
  const hash = 'a'.repeat(64);
  mockParams = { txid: hash, walletID: 'wallet' };
  render(<Success />);
  expect(mockHandoff).toHaveBeenCalledWith(
    expect.objectContaining({
      type: HandOffActivityType.Transaction,
      userInfo: { hash, walletID: 'wallet' },
    }),
  );
  expect(mockHandoff.mock.calls[0][0]).not.toHaveProperty('url');
});

it('does not offer a handoff when the wallet ID is missing', () => {
  mockParams = { txid: 'a'.repeat(64) };
  render(<Success />);
  expect(mockHandoff).not.toHaveBeenCalled();
});
