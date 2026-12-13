# Boulder Town

A 3D slingshot rock-rolling game. The camera rides behind your boulder. Pull back the slingshot, launch your rock, and roll through farms, suburbs, town and the city. Everything smaller than you gets flattened and makes you bigger. Things that are bigger can be smashed if you hit them hard enough. Spend the coins you earn on upgrades between runs.

**Play:** https://whiteli9htnin.github.io/boulder-town/ (works offline once loaded), or download `boulder-town.html` from the latest release and open it in any browser.

## Controls
- **Launch:** drag down to pull back and sideways to aim, then let go. The farther you pull, the harder it flies.
- **Steer:** while rolling, drag left or right (or use the arrow keys / A and D).
- **Gold arrow pads:** speed boosts.

## Updates
The game checks GitHub releases every few hours (Settings > Check now to check right away) and shows an "Update available" card.

## Building
The game code is in `src/game.js` and the page in `src/shell.html`. `node build.js` puts them together with three.js (`vendor/`, MIT license) into `index.html`, one file that works offline.

To publish a new version: `./release.sh 2.1 "What changed"`

## Android app
`android/` wraps the same `index.html` in a full-screen WebView (`com.bouldertown.app`). `bash android/build.sh` builds and signs `BoulderTown.apk` without Gradle, using the tools in `~/android-tools`. The signing key stays on the PC and is never committed. Inside the app, Settings > Check now looks at GitHub Releases, downloads the new APK and opens the installer.

To install: on the phone, open the latest release at https://github.com/whiteli9htnin/boulder-town/releases/latest, tap `BoulderTown.apk`, and allow installs from your browser when Android asks.

## iPhone
The game runs in Safari from GitHub Pages: open https://whiteli9htnin.github.io/boulder-town/ on the iPhone, tap Share, then Add to Home Screen. It then opens full screen with its own icon, keeps progress on the phone, and reloads itself when a new release is out (Settings > Check now). `release.sh` pushes `index.html`, so Pages serves each new version.
