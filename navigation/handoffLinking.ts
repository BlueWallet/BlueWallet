export const getInitialHandoffURL = async (): Promise<string | null> => null;
export const subscribeToHandoff =
  (_listener: (url: string) => void): (() => void) =>
  () => {};
