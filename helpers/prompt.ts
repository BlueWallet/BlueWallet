import { NativeModules, Platform } from 'react-native';
import prompt from 'react-native-prompt-android';
import loc from '../loc';

type PromptHelperOptions = {
  cancelable?: boolean;
  type?: PromptType | PromptTypeIOS | PromptTypeAndroid;
  destructive?: boolean; // applies only to the cancelable (two-button) layout
  continueButtonText?: string;
  defaultValue?: string;
};

/**
 * `react-native-prompt-android` drops the native "dismissed" action (back press or tap outside a cancelable dialog),
 * so its promise never settles. This talks to the native module directly so a dismiss rejects like the Cancel button.
 */
const promptAndroid = (
  title: string,
  text: string,
  cancelable: boolean,
  type: string,
  continueButtonText: string,
  defaultValue?: string,
): Promise<string> => {
  const native = NativeModules.PromptAndroid;
  return new Promise((resolve, reject) => {
    native.promptWithArgs(
      {
        title: title || '',
        message: text || '',
        cancelable,
        type,
        style: 'default',
        defaultValue: defaultValue || '',
        placeholder: '',
        ...(cancelable && { buttonNegative: loc._.cancel }),
        buttonPositive: continueButtonText,
      },
      (action: string, buttonKey: string, input?: string) => {
        if (action === native.dismissed || (action === native.buttonClicked && buttonKey === native.buttonNegative)) {
          reject(Error('Cancel Pressed'));
        } else if (action === native.buttonClicked && buttonKey === native.buttonPositive) {
          console.log('OK Pressed');
          resolve(input ?? '');
        }
      },
    );
  });
};

export default (title: string, text: string, options: PromptHelperOptions = {}): Promise<string> => {
  const { cancelable = true, destructive = false, continueButtonText = loc._.ok, defaultValue } = options;
  let { type = 'secure-text' } = options;

  if (Platform.OS === 'android') {
    return promptAndroid(title, text, cancelable, type, continueButtonText, defaultValue);
  }

  const keyboardType = type === 'numeric' ? 'numeric' : 'default';

  if (Platform.OS === 'ios' && type === 'numeric') {
    // `react-native-prompt-android` on ios does not support numeric input
    type = 'plain-text';
  }

  return new Promise((resolve, reject) => {
    const buttons: Array<PromptButton> = cancelable
      ? [
          {
            text: loc._.cancel,
            onPress: () => {
              reject(Error('Cancel Pressed'));
            },
            style: 'cancel',
          },
          {
            text: continueButtonText,
            onPress: password => {
              console.log('OK Pressed');
              resolve(password);
            },
            style: destructive ? 'destructive' : 'default',
          },
        ]
      : [
          {
            text: continueButtonText,
            onPress: password => {
              console.log('OK Pressed');
              resolve(password);
            },
          },
        ];

    prompt(title, text, buttons, {
      type,
      cancelable,
      keyboardType,
      onError: () => reject(new Error(loc.errors.prompt_failed)),
      ...(defaultValue !== undefined && { defaultValue }),
    });
  });
};
