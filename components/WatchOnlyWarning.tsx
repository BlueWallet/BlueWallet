import React from 'react';
import WarningBanner from './WarningBanner';
import loc from '../loc';

interface Props {
  handleDismiss: () => void;
}

const WatchOnlyWarning: React.FC<Props> = ({ handleDismiss }) => (
  <WarningBanner
    title={loc.transactions.watchOnlyWarningTitle}
    description={loc.transactions.watchOnlyWarningDescription}
    onDismiss={handleDismiss}
  />
);

export default WatchOnlyWarning;
