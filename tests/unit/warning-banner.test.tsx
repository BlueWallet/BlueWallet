import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import WarningBanner from '../../components/WarningBanner';
import WatchOnlyWarning from '../../components/WatchOnlyWarning';

jest.mock('../../loc', () => ({
  __esModule: true,
  default: {
    _: { close: 'Close' },
    transactions: {
      watchOnlyWarningTitle: 'Watch-only wallet',
      watchOnlyWarningDescription: 'You can only see transactions.',
    },
  },
}));

describe('WarningBanner', () => {
  it('shows the title and description without a close button', () => {
    const view = render(<WarningBanner title="Title" description="Description" />);
    expect(view.getByText('Title')).toBeTruthy();
    expect(view.getByText('Description')).toBeTruthy();
    expect(view.queryByLabelText('Close')).toBeNull();
  });

  it('shows a close button that calls onDismiss', () => {
    const onDismiss = jest.fn();
    const view = render(<WarningBanner title="Title" description="Description" onDismiss={onDismiss} />);
    fireEvent.press(view.getByLabelText('Close'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('keeps the watch-only warning texts and close button', () => {
    const handleDismiss = jest.fn();
    const view = render(<WatchOnlyWarning handleDismiss={handleDismiss} />);
    expect(view.getByText('Watch-only wallet')).toBeTruthy();
    expect(view.getByText('You can only see transactions.')).toBeTruthy();
    fireEvent.press(view.getByLabelText('Close'));
    expect(handleDismiss).toHaveBeenCalledTimes(1);
  });
});
