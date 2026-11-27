<img width="1549" height="1170" alt="image" src="https://github.com/user-attachments/assets/b7db80e5-527a-4382-9f25-6091591e839b" />

# Bonbon Logic

A chocolate-box logic puzzle in the style of the 3x3 deduction games. Puzzles are generated on the fly
at four levels and every one is machine-checked to have exactly one solution, with no clue fact that
could be removed (minimal).

## Files
- `dist/index.html` - the whole game in one offline HTML5 file (open in any browser).
- `BonbonLogic.apk` - Android app (WebView wrapper around the same page), Android 7.0+. Download it from the
  [Releases](https://github.com/plaidpants/BonbonLogic/releases) page.
- `src/engine.js` - generator + solver. `src/audio.js` - synthesised sound effects, music-box music and win jingle. `src/head.html`, `src/body.html` - UI.
- `build.py` - inlines fonts and engine into `dist/index.html`.
- `android/apkbuild.py` - builds and signs the APK without the Android SDK.
- `android/signing-cert.pem` - the app's public signing certificate.
- `android/signing-key.pem` - the private signing key. It is not in the repository (see `.gitignore`);
  `apkbuild.py` creates a new one if it is missing. Android only installs an update over an existing
  install when it is signed with the same key, so builds from other keys install as a separate copy only
  after the original is uninstalled.

## Rebuild
    python3 build.py
    python3 android/apkbuild.py dist/index.html android/ic_launcher.png dist/BonbonLogic.apk android

## Levels
- Beginner: full 3x3 clue cards only, one shape or color per card.
- Intermediate: one full card plus small clue pieces that can sit anywhere they fit.
- Advanced: a sparser full card plus more pieces, some with gaps.
- Expert: clue pieces only, including diagonal and gapped ones. The hardest of 3 candidates is kept.

Puzzle numbers are seeds: Expert No. 42 is the same puzzle on every device.

## Installing the APK
Copy the .apk to the phone, open it, and allow "Install unknown apps" for the app you opened it with.
Play Protect may warn that the developer is unknown, because the app is self-signed rather than from Play.

## Play online with your web browser
https://plaidpants.github.io/BonbonLogic/BonbonLogic.html

## Fonts
Yeseva One and Figtree are embedded in the page. Both are under the SIL Open Font License 1.1; the license
text is in `OFL.txt` beside each font's files.

## Sound
Sound effects, background music and clue marks each have an on/off switch under the sliders button
at the top of the screen. Audio starts after the first touch (browser rule). The Android app pauses
the page, and so the music, when the app goes to the background.
