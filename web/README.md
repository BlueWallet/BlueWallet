# Run and develop BlueWallet in a browser tab, with no build step

BlueWallet now runs in a desktop browser, straight from the source tree: no
Xcode, no Android Studio, no Metro, no `npm install`. You edit a file, press
F5, and the change is on screen.

Live demo: https://bluewallet-btc.pub.site

## Try it on your own machine

```
git clone -b web2 https://github.com/lif-zone/BlueWallet
cd BlueWallet
npx lif-serve -p 3000
```

Then open http://localhost:3000 in Chrome. The first load takes a minute or
two (the browser fetches and compiles the dependencies); later loads are much
faster.

## What it is

- The same React Native code you work on every day: screens, components,
  wallet classes, navigation, localization. We estimate about 95% of what is
  developed in BlueWallet runs identically in the browser.
- TypeScript and JSX are compiled in the browser, file by file, on request.
  There is no bundle and nothing to rebuild.
- Chrome DevTools works on it as on any web page: every source file appears
  under its own name (as the JavaScript it was compiled to, which stays close
  to the source), with breakpoints and the network tab.

## What it changes in your code

Nothing. The `web2` branch is BlueWallet's `master` plus:

- a `web/` directory (the web entry point, and stubs for modules that exist
  only natively), and
- one `lif` section added to `package.json`.

No other file is touched. The branch is kept merged with `master`.

## What more can it do

- A full BlueWallet on the web.
- A basis for a full BlueWallet Desktop via Electron (since all the HTML
  porting has been done).
- A basis for a full BlueWallet Chrome extension.

You can publish your official BlueWallet for the Web site with this link now,
under a domain name you choose, such as bw:

https://wallet.pub.site/get_domain?domain=bw&webapp=github:lif-zone/BlueWallet@web2

Or, once you merge the web2 branch to your repository:

https://wallet.pub.site/get_domain?domain=bw&webapp=github:BlueWallet/BlueWallet@web2

Or, once you merge the web2 branch to your master:

https://wallet.pub.site/get_domain?domain=bw&webapp=github:BlueWallet/BlueWallet

The domain you register is available on all participating nodes: bw.pub.site,
bw.bright.life, bw.site.center, bw.lif.net and many others.

Make sure not to lose the keys, to keep control over the domains you create.
The domain belongs to the wallet that registers it. Write down that wallet's
secret words: whoever has them controls the domain.
