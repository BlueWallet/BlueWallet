const path = require('path');

module.exports = {
  project: {
    android: {},
    ios: {},
  },
  dependencies: {
    // Supplies only the Catalyst-compatible iOS framework to the 4.5.0 podspec.
    'react-native-background-fetch-catalyst': { platforms: { ios: null, android: null } },
    'react-native-context-menu-view': {
      root: path.resolve(__dirname, 'node_modules/react-native-context-menu-view'),
      platforms: {
        ios: {
          podspecPath: path.resolve(__dirname, 'node_modules/react-native-context-menu-view/react-native-context-menu-view.podspec'),
        },
        android: {
          sourceDir: path.resolve(__dirname, 'node_modules/react-native-context-menu-view/android'),
        },
      },
    },
  },
  codegenConfig: {
    name: 'BlueWalletSpec',
    type: 'all',
    jsSrcsDir: './codegen',
    android: {
      javaPackageName: 'io.bluewallet.bluewallet',
    },
  },
};
