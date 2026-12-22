import nativePrompt from 'react-native-prompt-android';
import prompt from '../../helpers/prompt';
import loc from '../../loc';

jest.mock('react-native-prompt-android', () => jest.fn());

describe('prompt helper', () => {
  beforeEach(() => jest.clearAllMocks());

  it('returns the entered value and forwards options', async () => {
    const result = prompt('Title', 'Message', { type: 'plain-text', defaultValue: 'initial' });
    const [title, message, buttons, options] = jest.mocked(nativePrompt).mock.calls[0];
    expect([title, message]).toEqual(['Title', 'Message']);
    expect(options).toEqual(expect.objectContaining({ type: 'plain-text', defaultValue: 'initial' }));
    (buttons as PromptButton[])[1].onPress?.('answer');
    await expect(result).resolves.toBe('answer');
  });

  it('distinguishes cancellation from a presentation failure', async () => {
    const cancelled = prompt('Title', 'Message');
    const [, , buttons] = jest.mocked(nativePrompt).mock.calls[0];
    (buttons as PromptButton[])[0].onPress?.('');
    await expect(cancelled).rejects.toThrow('Cancel Pressed');

    const failed = prompt('Title', 'Message');
    const [, , , options] = jest.mocked(nativePrompt).mock.calls[1];
    options?.onError?.(new Error('PROMPT_PRESENTATION_FAILED'));
    await expect(failed).rejects.toThrow(loc.errors.prompt_failed);
  });
});
