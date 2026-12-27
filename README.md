# Allround

A training app that runs entirely in the browser and works offline once it has been opened one time.

- **Bodyweight**: two alternating circuits with a warm-up, rest countdowns, a rep counter and moves that get harder as you do.
- **Gym**: four routines, from 2 to 5 days a week, with 44 exercises. It logs weight and reps, says when to add weight and what to put on the bar, and can fit a day into 30 minutes.
- **Martial arts**: ten Wing Chun sessions, and four each of boxing, kickboxing, tai chi and karate, with a voice that names each move and calls out techniques to follow.
- **Yoga**: eight flows, from 8 to 31 minutes.
- **Food**: a daily protein target with quick-add buttons, ticks for vegetables and water, and meal ideas.
- **Your week**: say how many days you want of each; the app suggests today's session and one tap changes it. A class or a session done elsewhere can be added by hand.

Every move has an animated figure. There is a log of every session, a progress chart for each exercise, and a backup file.

## Put it on an iPhone

1. Open the site address in Safari.
2. Tap Share, then **Add to Home Screen**.
3. Open it from the new icon once while you are online. After that it works without a connection.

An iPhone keeps the name and icon an app had when it was added. To change from the old one (Circuit): save a backup in the old app under Settings, add the app again from Safari, choose **Restore from a backup** in the new one, check that your sessions are under Log, and only then delete the old icon. Deleting it deletes what is stored in it.

## Good to know

- Everything is stored on the device only. Use **Backup** under Settings to save a file you can restore later.
- Beeps follow the phone's silent switch. Turn silent mode off to hear them.
- Keeping the screen awake from a home-screen app needs iOS 18.4 or later. On older versions, set Auto-Lock to Never while you train.
- This is general guidance for healthy adults, not medical advice.

## Files

- `CLAUDE.md`: the standing brief for Claude Code. How the app is used, the rules for changing it, and the build and release steps.
- `index.html`, `sw.js`, `manifest.webmanifest`: the built app. Do not edit these by hand.
- `src/index.html`: the source page.
- `tools/build.py`: rebuilds the app from the source page (`python3 tools/build.py`).
- `tools/check.js`: automated run-through of the built app (`node tools/check.js`, needs Playwright).
- `tools/splash.js`: draws the iPhone start-up screens into `icons/splash/` (needs Playwright).
- `fonts/`, `icons/`: bundled fonts, icons and start-up screens.
- `fonts/`: Sofia Sans Extra Condensed and Schibsted Grotesk, both under the SIL Open Font License 1.1 (licence texts alongside).
