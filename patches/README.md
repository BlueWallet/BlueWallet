# patches

Local patches applied to `node_modules` by [`patch-package`](https://github.com/ds300/patch-package)
on `postinstall` (see `package.json` → `scripts.patches`). Each patched package
has a section here; its file is `<package>+<version>.patch`, with `+` for the
`/` of a scoped name.

When upstream ships an equivalent fix, drop the patch here and bump the dependency.

---

## `scripts/normalize-catalyst-framework.sh`

This build-time workaround is invoked from `ios/Podfile`, rather than applied
through `patch-package`. The Podfile inserts it into CocoaPods' framework
embedding script after the framework is copied and before its binary is stripped
and signed.

React Native's prebuilt Mac Catalyst frameworks can contain dereferenced copies
of versioned framework symlinks. With React Native 0.88, `React.framework` also
contains regular `Headers`, `Modules`, `PrivacyInfo.xcprivacy`, and resource
bundles at its root. That layout fails macOS framework signing with:

```text
unsealed contents present in the root directory of an embedded framework
```

This caused Catalyst archives to fail in `[CP] Embed Pods Frameworks` while
CocoaPods signed `React.framework`, before TestFlight upload could start.

The script repairs `Versions/Current`, restores root symlinks to the canonical
contents under `Versions/A`, moves headers and modules into that version, and
places the privacy manifest and resource bundles in `Versions/A/Resources`.
It runs only for Mac Catalyst frameworks that have `Versions/A`, changes only
the embedded build copy, and is safe to run repeatedly. Downloaded frameworks
and iOS device/simulator builds are left unchanged.

Validated locally with a full Catalyst build and Apple Distribution signing plus
strict signature verification of the embedded React, ReactNativeDependencies,
and Hermes frameworks.

Remove the script and its Podfile integration when the upstream prebuilt
frameworks preserve the correct versioned macOS layout. After upgrading React
Native or CocoaPods, verify a clean Catalyst build and signing of all embedded
frameworks; the hook depends on CocoaPods' generated embedding script structure.

---

## `@bugsnag/react-native`

Removes the package's Android `consumerProguardFiles 'proguard-rules.pro'`
declaration. The published package does not include that file, and Android
Gradle Plugin 9 treats the missing consumer rules file as a build error.

Remove when `@bugsnag/react-native` either ships the referenced file or stops
declaring it. Re-check both the release APK and Android Detox builds after an
upgrade.

---

## `react-native-background-fetch`

Uses a vendored `TSBackgroundFetch.xcframework`, which includes
Mac Catalyst, instead of the standalone `TSBackgroundFetch` pod, which
only includes iOS device and simulator binaries. Without this patch, Catalyst
builds fail to import `TSBackgroundFetch/TSBackgroundFetch.h`.

Since 4.5.0 the package no longer bundles that framework. `ios/Podfile` symlinks
it in from the last version that did, which `package.json` installs as
`react-native-background-fetch-catalyst`. `react-native.config.js` keeps that
copy out of autolinking.

Remove the patch, the alias with its `react-native.config.js` entry and the
Podfile lines when the upstream pod dependency includes a Catalyst slice. When
upgrading, verify the package still builds against that framework for all
three destinations.

---

## `react-native-notifications`

**What:** updates the Android library for React Native 0.88 and AGP 9:

- enables `buildConfig` generation explicitly;
- replaces the deprecated default `proguard-android.txt` rules with
  `proguard-android-optimize.txt`;
- changes the autolinking package expression to use `getApplication()`; and
- rewrites `FcmToken.sendTokenToJS()` to obtain the
`ReactContext` from `ReactHost` first (bridgeless / New Architecture),
falling back to `ReactInstanceManager` only if that fails — and wraps
both lookups in `try/catch`.

**Why:** under the New Architecture (bridgeless, RN 0.76+) there is no
`ReactInstanceManager`. The stock code calls
`getReactNativeHost().getReactInstanceManager()` first, which throws
`UnsupportedOperationException: ReactInstanceManager.createReactContext
is unsupported` and crashes the app when the FCM push token is
delivered.

**Upstream:** https://github.com/wix/react-native-notifications/issues/1071 (open)

Added in BlueWallet PR https://github.com/BlueWallet/BlueWallet/pull/8424
during a React Native bump. Remove once `react-native-notifications`
ships New-Architecture-safe token delivery.

---

## `react-native-context-menu-view`

**What:** Android-only changes to `ContextMenuView.java`:

- in `dropdownMenuMode`, a single tap opens a `PopupMenu` (new
  `showDropdownMenu()`) instead of the floating `ContextMenu`. The popup is
  anchored to the view rather than to the touch point, the old
  `SDK_INT >= N` guard is gone, icons are shown via `setMenuIconDisplay()`
  plus `setForceShowIcon(true)` on Android Q+, and `onCancel` is still
  emitted on dismiss;
- menu building is shared through a new `populateMenu()`; both it and
  `showDropdownMenu()` return early when `actions` is null;
- actions with a `selected` key are rendered as checkable items
  (`setCheckable` / `setChecked`);
- `onPress` always includes `indexPath` (`[i]` for top-level items,
  `[parentIndex, i]` for submenu items) instead of only for submenus;
- `icon` is read only when the key is present (`action.hasKey("icon")`).
  Defensive only: `getString` already returns null for a missing key and
  `getResourceWithName` tolerates null.
- on long press, `NativeGestureUtil.notifyNativeGestureStarted()` is called
  right before `showContextMenu()`, so React Native cancels the JS touch.

**Why:** the floating `ContextMenu` does not draw checkable/`selected`
items, so toggle entries (e.g. the passphrase switch in the Add Wallet
header menu) showed no state on Android. `components/TooltipMenu.tsx`
resolves the pressed action by `indexPath` (two actions may share the same
title); it already falls back to `[index]` when `indexPath` is missing, so
always sending it only makes Android consistent with iOS and submenus.
Without the gesture notification a `Pressable` wrapping the menu (`ToolTipMenu`
with `onPress`) still got the release and fired `onPress` after the menu
opened, e.g. long press on an address row opened the menu and the Receive
screen (PR https://github.com/BlueWallet/BlueWallet/pull/9110).

**Upstream:** no issue filed yet. The dependency is installed from the
BlueWallet fork (`github:BlueWallet/react-native-context-menu-view`, see
`package.json`), so these changes can be committed to the fork instead —
then drop this patch and bump the pinned commit.

Added in BlueWallet PR https://github.com/BlueWallet/BlueWallet/pull/8867.
When bumping `react-native-context-menu-view`, rename this patch to the new
version and re-confirm the hunks still apply (`npx patch-package`).

---

## `react-native-tcp-socket`

**What:**

- `getPeerCertificate()` also reports `raw`, the whole certificate (DER, base64),
  on both Android (`SSLCertificateHelper.getCertificateInfo()`) and iOS
  (`TcpSocketClient.certificateToDict`);
- Android: `TcpSocketClient.connect()` turns on hostname verification
  (`setEndpointIdentificationAlgorithm("HTTPS")`) for TLS sockets that validate
  the certificate against system CAs (`rejectUnauthorized` not `false`, no
  custom `ca`);
- Android: `SSLCertificateHelper.getCertificateInfo()` fills in `modulus` / `bits` /
  `exponent` only for RSA keys, and reports `pubkey` (encoded with
  `android.util.Base64`) on every API level, not just 26+.

**Why:** Electrum connections are checked for someone in the middle, see
`blue_modules/electrumServerIdentity.ts`.

- A bare `SSLSocket` validates the certificate chain but not who the
  certificate was issued to, so a valid certificate for any other domain was
  accepted. iOS already checks the hostname.
- `TLSSocket.getPeerCertificate()` cast every key to `RSAPublicKey` and so
  rejected with `Error processing certificate` for servers with EC
  certificates. `pubkey` is what we remember for self-signed servers, on all
  supported Android versions (`minSdkVersion` is 24).
- When user is asked whether to trust a self-signed server, they are shown when
  its certificate expires. iOS reports no dates at all, so `notAfter` is read
  from `raw` on every platform.

**Upstream:** [#252](https://github.com/Rapsssito/react-native-tcp-socket/pull/252) (certificate fields) and
[#240](https://github.com/Rapsssito/react-native-tcp-socket/pull/240) (hostname, not ours). Remove when
[`react-native-tcp-socket`](https://github.com/Rapsssito/react-native-tcp-socket)
verifies the hostname, handles non-RSA certificates in `getPeerCertificate()`
and reports `raw` there.

When regenerating, pass `--exclude 'android/build'`, otherwise build output of
the library ends up in the patch.

---

## `react-native-reanimated`

Guards the AppKit import in `REAReducedMotion.h` so it is used only when UIKit
accessibility is unavailable. Mac Catalyst exposes AppKit headers as well as
UIKit, but reduced-motion handling must use `UIAccessibility` there. Importing
both frameworks causes conflicting platform declarations during Catalyst
compilation.

Remove when upstream makes the reduced-motion header distinguish Catalyst from
native macOS. This patch must contain only the header change; never regenerate
it while Reanimated's Android `.cxx` build cache exists under `node_modules`.

---

## `react-native-screens`

**What:** two hunks in `RNSBarButtonItem.mm`:

- `initWithConfig:` also sets `self.accessibilityIdentifier` when the JS
  `identifier` is provided (one line, alongside the existing
  `self.identifier = identifier`);
- `createActionItemFromConfig:` reads `dict[@"identifier"]` and passes it to
  `[UIAction actionWithTitle:image:identifier:handler:]` instead of `nil`, so
  menu actions carry their JS `identifier` too.

And in `RNSScreen.mm` the three `RNS_IPHONE_OS_VERSION_AVAILABLE(26_1)` blocks
of the sheet background effect also exclude `TARGET_OS_MACCATALYST`:
`UISheetPresentationController.backgroundEffect` is an iOS-only API and does
not build for Mac Catalyst
(https://github.com/BlueWallet/BlueWallet/pull/9193).

**Why:** the iOS 26 glass header builds nav-bar buttons through
`unstable_headerRightItems`. The native `identifier` is not exposed as an
accessibility identifier, so Detox/XCUITest could not target those bar
buttons. Mirroring it onto `accessibilityIdentifier` makes them reachable
from e2e tests.

**Upstream:** no issue filed yet. The identifiers are a local accessibility
enhancement; the `RNSScreen.mm` hunks can go when upstream guards
`backgroundEffect` for Catalyst itself.

Added in BlueWallet PR https://github.com/BlueWallet/BlueWallet/pull/8508.
When bumping `react-native-screens`, rename this patch to the new version
and re-confirm the hunks still apply (`npx patch-package`).

---

## `react-native-prompt-android+1.0.0.patch`

Adds an iOS and Mac Catalyst native module that presents a UIKit prompt from
the active view controller instead of React Native's separate alert window,
so prompts can appear over native-stack modals. It uses UIKit transition-coordinator callbacks before presenting, observes
dismissal through a standard view-controller container, and reports presentation
failures to the prompt helper. Concurrent prompt requests are presented in order. Android retains the package's
existing path. The module is autolinked through its podspec; run `pod install`
after applying the patch. Recheck iOS and Catalyst modal presentation, secure
input and cancellation when upgrading React Native or the prompt package.
