# Allround

A training app that runs entirely in the browser and works offline once it has been opened one time.

- **Bodyweight**: two alternating circuits with a warm-up, rest countdowns, a rep counter and moves that get harder as you do. With a dumbbell, a backpack or a pull-up bar at home it goes further.
- **Gym**: eight routines, from 2 to 5 days a week, with 70 exercises and room for your own. It works out first weights from what you lift, shows the warm-up sets and what to put on the bar, logs weight and reps, says when to add weight, and can fit a day into 30 minutes.
- **Cardio**: brisk walks, a twelve-step plan to run 30 minutes, bike, rower, cross trainer, and a session at home without jumping. Led by voice, tones and colour.
- **Martial arts**: twenty styles to practise alone: Wing Chun (sixteen sessions), boxing, kickboxing, Muay Thai, MMA, karate, taekwondo, Krav Maga, Jeet Kune Do, savate, jiu-jitsu, judo, wrestling, kung fu, tai chi, qigong, aikido, capoeira, stick fighting and kendo. A voice names each move, and in all but tai chi and qigong it also calls out techniques to follow.
- **Stretching for martial arts**: what suits each style before a session, after it and on its own, 6 to 18 minutes.
- **Yoga**: thirteen flows, from 8 to 31 minutes.
- **Short extras**: five to eight minutes for the core, hips, shoulders, a break from the desk or winding down.
- **Food**: a daily protein target with quick-add buttons and foods of your own, ticks for vegetables and water, meal ideas and a shopping list.
- **Your week**: say how many days you want of each; the app suggests today's session and one tap changes it. A class or a session done elsewhere can be added by hand.
- **Records and goals**: your best sets with their dates, and up to three things to work towards.

Every move has a moving figure, and in strength training the muscles that work are lit. There is a log of every session, a page that shows what got stronger, with a line for each exercise, and a backup file. It follows the phone's light or dark setting.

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
- `icons/`: the app icon and start-up screens.
- `fonts/`: Sofia Sans Extra Condensed and Schibsted Grotesk, both under the SIL Open Font License 1.1 (licence texts alongside).
