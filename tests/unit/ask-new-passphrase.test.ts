import loc from '../../loc';
import { askNewPassphrase } from '../../helpers/askNewPassphrase';

const mockPrompt = jest.fn();
jest.mock('../../helpers/prompt', () => ({
  __esModule: true,
  default: (...args: unknown[]) => mockPrompt(...args),
}));

describe('askNewPassphrase', () => {
  beforeEach(() => {
    mockPrompt.mockReset();
  });

  it('re-prompts when the passphrase is whitespace-only', async () => {
    mockPrompt.mockResolvedValueOnce('   ').mockResolvedValueOnce('   ').mockResolvedValueOnce('secret').mockResolvedValueOnce('secret');

    await expect(askNewPassphrase()).resolves.toBe('secret');

    expect(mockPrompt).toHaveBeenCalledTimes(4);
    expect(mockPrompt).toHaveBeenNthCalledWith(
      3,
      expect.anything(),
      `${loc.wallets.add_passphrase_empty}\n\n${loc.wallets.add_passphrase_message}`,
      { type: 'secure-text' },
    );
  });

  it('returns the passphrase untrimmed, exactly as typed', async () => {
    mockPrompt.mockResolvedValueOnce(' spaced ').mockResolvedValueOnce(' spaced ');

    await expect(askNewPassphrase()).resolves.toBe(' spaced ');
  });

  it('does not accept a mismatched pair', async () => {
    mockPrompt
      .mockResolvedValueOnce('first try')
      .mockResolvedValueOnce('typo')
      .mockResolvedValueOnce('second try')
      .mockResolvedValueOnce('second try');

    await expect(askNewPassphrase()).resolves.toBe('second try');

    expect(mockPrompt).toHaveBeenCalledTimes(4);
  });
});
