import 'react-native-share';

declare module 'react-native-share' {
  interface ShareOptions {
    /** Android: read by the native side, missing from the published types as of 12.2.6 */
    useInternalStorage?: boolean;
  }
}
