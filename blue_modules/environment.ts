import { Platform } from 'react-native';
import { getDeviceType } from 'react-native-device-info';

const isDesktop: boolean = getDeviceType() === 'Desktop';
const isPhone: boolean = getDeviceType() === 'Handset';

const isIOS26OrHigher: boolean = Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) >= 26;

export { isDesktop, isPhone, isIOS26OrHigher };
