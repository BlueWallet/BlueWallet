import React from 'react';
import BlueCard from '../../components/BlueCard';
import BlueText from '../../components/BlueText';
import SafeAreaScrollView from '../../components/SafeAreaScrollView';
const ReleaseNotes: React.FC = () => {
  const notes = require('../../release-notes');

  return (
    <SafeAreaScrollView automaticallyAdjustContentInsets>
      <BlueCard>
        <BlueText>{notes}</BlueText>
      </BlueCard>
    </SafeAreaScrollView>
  );
};

export default ReleaseNotes;
