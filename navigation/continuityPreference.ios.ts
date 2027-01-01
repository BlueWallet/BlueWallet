import DefaultPreference from 'react-native-default-preference';

export const canOpenContinuityURL = async (): Promise<boolean> => {
  try {
    await DefaultPreference.setName('group.io.bluewallet.bluewallet');
    return (await DefaultPreference.get('HandOff')) === 'true';
  } catch {
    return false;
  }
};
