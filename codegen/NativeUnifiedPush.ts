import { TurboModuleRegistry } from 'react-native';
import type { TurboModule } from 'react-native';

export interface Spec extends TurboModule {
  getDistributors(): Promise<Array<{ id: string; name: string }>>;
  register(distributor: string, vapid: string | null): Promise<void>;
  unregister(): Promise<void>;
  getEndpoint(): Promise<string | null>;
}

// Android only
export default TurboModuleRegistry.get<Spec>('UnifiedPush');
