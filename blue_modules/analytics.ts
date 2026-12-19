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

A.setOptOut = (value: boolean) => {
  if (value) userHasOptedOut = true;
};

A.logError = (errorString: string) => {
  console.error(errorString);
  const reportedError = new Error(String(errorString));
  bugsnagReady
    .then(ready => {
      if (ready && !userHasOptedOut) Bugsnag.notify(reportedError);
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

A.leaveBreadcrumb = (message: string) => {
  bugsnagReady
    .then(ready => {
      if (ready && !userHasOptedOut) Bugsnag.leaveBreadcrumb(message, undefined, 'state');
    })
    .catch(error => console.error('Failed to leave diagnostic breadcrumb:', error));
};

export default A;
