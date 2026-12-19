import { TurboModuleRegistry } from 'react-native';
import type { TurboModule } from 'react-native';

export type PushEncryptionKey = {
  p256dh: string;
  auth: string;
};

export interface Spec extends TurboModule {
  /**
   * Public half of the device key for push encryption (RFC 8291), base64url. Created on the first call.
   * The private half never leaves native storage. Null when that storage is not available.
   */
  getKey(): Promise<PushEncryptionKey | null>;
}

export default TurboModuleRegistry.get<Spec>('PushEncryption');
