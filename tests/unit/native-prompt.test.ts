import { NativeModules, Platform } from 'react-native';
import prompt from '../../helpers/prompt';
import loc from '../../loc';

// Exercise the package's iOS entry point rather than Jest's Android platform resolution.
jest.mock('react-native-prompt-android', () => jest.requireActual('react-native-prompt-android/index.js'));

describe('native prompt', () => {
  const show = jest.fn();
  const originalPlatform = Platform.OS;

  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    NativeModules.PromptNative = { show };
    show.mockReset();
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
    delete NativeModules.PromptNative;
  });

  it('passes secure input and localized buttons and resolves with the entered value', async () => {
    const result = prompt('Title', 'Message', { defaultValue: 'initial' });
    const [title, message, buttons, options, callback] = show.mock.calls[0];
    expect([title, message]).toEqual(['Title', 'Message']);
    expect(buttons).toEqual([
      { text: loc._.cancel, style: 'cancel' },
      { text: loc._.ok, style: 'default' },
    ]);
    expect(options).toMatchObject({ type: 'secure-text', defaultValue: 'initial' });
    callback(null, 1, 'secret');
    await expect(result).resolves.toBe('secret');
  });

  it('rejects on cancel', async () => {
    const result = prompt('Title', 'Message');
    show.mock.calls[0][4](null, 0, '');
    await expect(result).rejects.toThrow('Cancel Pressed');
  });

  it('rejects when native presentation fails, including non-cancelable prompts', async () => {
    const result = prompt('Title', 'Message', { cancelable: false });
    expect(show.mock.calls[0][2]).toHaveLength(1);
    show.mock.calls[0][4]('PROMPT_PRESENTATION_FAILED', null, null);
    await expect(result).rejects.toThrow(loc.errors.prompt_failed);
  });

  it('preserves plain text and destructive button options', async () => {
    const result = prompt('Title', 'Message', { type: 'plain-text', destructive: true, continueButtonText: 'Continue' });
    expect(show.mock.calls[0][3].type).toBe('plain-text');
    expect(show.mock.calls[0][2][1]).toEqual({ text: 'Continue', style: 'destructive' });
    show.mock.calls[0][4](null, 1, 'value');
    await expect(result).resolves.toBe('value');
  });
});
