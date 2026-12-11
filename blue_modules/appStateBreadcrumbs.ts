import type { AppStateStatus } from 'react-native';

export function createAppStateBreadcrumbRecorder(record: (state: 'active' | 'inactive' | 'background') => void) {
  let previousState: AppStateStatus | null = null;
  return (state: AppStateStatus | null) => {
    if (!state || state === previousState) return;
    previousState = state;
    if (state === 'active' || state === 'inactive' || state === 'background') record(state);
  };
}
