import NativeSettings from '../codegen/NativeSettingsModule';

export const canOpenContinuityURL = async (): Promise<boolean> => (await NativeSettings?.getContinuityEnabled()) ?? false;
