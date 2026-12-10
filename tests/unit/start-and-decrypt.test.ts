import { startAndDecrypt } from '../../blue_modules/start-and-decrypt';
import { BlueApp } from '../../class/blue-app';

jest.mock('../../class/blue-app', () => {
  const app = { getWallets: jest.fn(), migrateKeys: jest.fn(), storageIsEncrypted: jest.fn(), loadFromDisk: jest.fn() };
  return { BlueApp: { getInstance: () => app } };
});
jest.mock('../../helpers/prompt', () => jest.fn());
jest.mock('../../hooks/useBiometrics', () => ({ showKeychainWipeAlert: jest.fn() }));

const mockBlueApp = BlueApp.getInstance() as unknown as {
  getWallets: jest.Mock;
  migrateKeys: jest.Mock;
  storageIsEncrypted: jest.Mock;
  loadFromDisk: jest.Mock;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockBlueApp.getWallets.mockReturnValue([]);
  mockBlueApp.migrateKeys.mockResolvedValue(undefined);
  mockBlueApp.storageIsEncrypted.mockResolvedValue(true);
  mockBlueApp.loadFromDisk.mockResolvedValue(false);
});

describe('encrypted storage unlock', () => {
  it.each(['', undefined])('rejects an empty prompt result (%p) without loading storage', async password => {
    await expect(startAndDecrypt(false, async () => password)).resolves.toBe(false);
    expect(mockBlueApp.loadFromDisk).not.toHaveBeenCalled();
  });

  it('rejects a wrong password and accepts the correct password on retry', async () => {
    mockBlueApp.loadFromDisk.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await expect(startAndDecrypt(false, async () => 'wrong')).resolves.toBe(false);
    await expect(startAndDecrypt(true, async () => 'correct')).resolves.toBe(true);
    expect(mockBlueApp.loadFromDisk.mock.calls).toEqual([['wrong'], ['correct']]);
  });

  it('still allows an empty unencrypted store', async () => {
    mockBlueApp.storageIsEncrypted.mockResolvedValue(false);
    await expect(startAndDecrypt()).resolves.toBe(true);
    expect(mockBlueApp.loadFromDisk).toHaveBeenCalledWith(undefined);
  });
});
