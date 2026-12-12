# Bodyweight circuit timer

A guided timer for two alternating three-round bodyweight circuits: a five-move warm-up, six, eight or ten exercises per round, three to six strength days a week, rest countdowns, a rep counter, animated demos of every move, an optional cool-down, a 12-minute yoga flow for the other days, a weekly log, a full session history and a progress chart for each exercise. A first visit asks where you are starting (new to strength training, some training, or trained) and sets every exercise to a fitting level. It runs entirely in the browser and works offline once it has been opened one time.

## Put it on an iPhone

1. Open the site address in Safari.
2. Tap Share, then **Add to Home Screen**.
3. Open it from the new icon once while you are online. After that it works without a connection.

## Good to know

- Levels, sessions and walks are stored on the device only. Use **Backup** at the bottom of the page to save a file you can restore later.
- Beeps follow the phone's silent switch. Turn silent mode off to hear them.
- Keeping the screen awake from a home-screen app needs iOS 18.4 or later. On older versions, set Auto-Lock to Never while you train.

## Files

- `CLAUDE.md`: the standing brief for Claude Code. How the app is used, the rules for changing it, and the build and release steps.
- `index.html`, `sw.js`, `manifest.webmanifest`: the built app. Do not edit these by hand.
- `src/index.html`: the source page.
- `tools/build.py`: rebuilds the app from the source page (`python3 tools/build.py`).
- `tools/check.js`: automated run-through of the built app (`node tools/check.js`, needs Playwright).
- `tools/splash.js`: draws the iPhone start-up screens into `icons/splash/` (needs Playwright).
- `fonts/`, `icons/`: bundled fonts, icons and start-up screens.
- `fonts/`: Sofia Sans Extra Condensed and Schibsted Grotesk, both under the SIL Open Font License 1.1 (licence texts alongside).
