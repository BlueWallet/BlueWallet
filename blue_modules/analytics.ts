import Bugsnag from '@bugsnag/react-native';
import { getUniqueId } from 'react-native-device-info';

import bugsnagReady from '../bugsnag';

/**
 * in case Bugsnag was started, but user decided to opt out while using the app, we have this
 * flag `userHasOptedOut` and we forbid logging in `onError` handler
 * @type {boolean}
 */
let userHasOptedOut: boolean = false;

(async () => {
  try {
    if (!(await bugsnagReady)) {
      userHasOptedOut = true;
      return;
    }

    Bugsnag.addOnError(function () {
      return !userHasOptedOut;
    });
    const uniqueID = await getUniqueId();
    if (!userHasOptedOut) Bugsnag.setUser(uniqueID);
  } catch (error) {
    // Never let analytics setup crash the app.
    console.error('Failed to initialize analytics:', error);
  }
})();

const A = async (event: string) => {};

type DiagnosticBreadcrumb =
  | 'Storage: load started'
  | 'Storage: load completed'
  | 'Storage: load failed'
  | 'Electrum: connection started'
  | 'Electrum: connection completed'
  | 'Electrum: connection failed'
  | 'Sync: started'
  | 'Sync: completed'
  | 'Sync: failed'
  | 'Send: validation started'
  | 'Send: validation completed'
  | 'Send: validation failed'
  | 'Send: transaction creation completed'
  | 'Send: transaction creation failed'
  | 'Send: broadcast started'
  | 'Send: broadcast completed'
  | 'Send: broadcast failed'
  | 'Receive: invoice creation started'
  | 'Receive: invoice creation completed'
  | 'Receive: invoice creation failed'
  | 'Import: discovery started'
  | 'Import: discovery completed'
  | 'Import: discovery cancelled'
  | 'Import: discovery failed';

A.setOptOut = (value: boolean) => {
  if (value) userHasOptedOut = true;
};

A.logError = (errorString: string) => {
  console.error(errorString);
  bugsnagReady
    .then(ready => {
      if (ready && !userHasOptedOut) Bugsnag.notify(new Error(String(errorString)));
    })
    .catch(error => console.error('Failed to report error to Bugsnag:', error));
};

A.leaveNavigationBreadcrumb = (screen: string, routePath: string[]) => {
  bugsnagReady
    .then(ready => {
      if (ready && !userHasOptedOut) {
        Bugsnag.leaveBreadcrumb(screen, { routePath }, 'navigation');
        Bugsnag.setContext(screen);
      }
    })
    .catch(error => console.error('Failed to leave navigation breadcrumb:', error));
};

A.leaveAppStateBreadcrumb = (state: 'active' | 'inactive' | 'background') => {
  bugsnagReady
    .then(ready => {
      if (ready && !userHasOptedOut) Bugsnag.leaveBreadcrumb(`App: ${state}`, undefined, 'state');
    })
    .catch(error => console.error('Failed to leave app state breadcrumb:', error));
};

A.leaveBreadcrumb = (message: DiagnosticBreadcrumb) => {
  bugsnagReady
    .then(ready => {
      if (ready && !userHasOptedOut) Bugsnag.leaveBreadcrumb(message, undefined, 'state');
    })
    .catch(error => console.error('Failed to leave diagnostic breadcrumb:', error));
};

export default A;
