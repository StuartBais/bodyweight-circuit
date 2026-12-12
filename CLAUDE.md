# Bodyweight circuit timer: notes for Claude Code

Read this before changing anything. It is the standing brief, so the owner does not have to repeat it.

## What this is and how it is used

A personal workout timer for one person training at home with bodyweight only. It is installed on an iPhone home screen from GitHub Pages and **must work fully offline**.

How it is used in practice:

- Mid-workout, phone propped up or on the floor, read from a metre or two away, tapped quickly with one hand.
- One session is a 5-move guided warm-up, then 3 rounds of 6 exercises with rests between them. Three sessions a week, walks on the other days.
- The owner logs reps after each set and follows the app's advice on when to move to a harder version.

What that means for every change:

- The timer panel comes first. Big numerals, big tap targets (44 px minimum), nothing important below the fold during a set.
- No sign-in, no network calls, no analytics, no external scripts, fonts or images. Everything ships in this repository.
- Starting levels assume someone who can do roughly 15 to 20 floor push-ups in a set. Do not make the defaults easier unless asked.
- No jumping moves unless the owner asks for them.
- Never lose saved history or settings (see "Saved data").

## Layout of the repository

| Path | What it is |
| --- | --- |
| `src/index.html` | **The only file you edit for app changes.** One self-contained page: CSS, HTML and script. |
| `tools/build.py` | Builds the installable app from the source page. Python standard library only. |
| `tools/check.js` | Automated run-through of the built app in a headless browser (needs Node and Playwright). Not part of the app. |
| `index.html`, `sw.js`, `manifest.webmanifest` | Build output. Never edit by hand; rebuild instead. |
| `fonts/`, `icons/` | Bundled assets, precached by the service worker. |
| `.nojekyll` | Makes GitHub Pages serve the files as they are. |

## Workflow for any change

1. Edit `src/index.html`.
2. Run `python3 tools/build.py`.
3. Check it (see "Checking a change").
4. Commit the source **and** the rebuilt `index.html`, `sw.js`, `manifest.webmanifest` together, then push to `main`. GitHub Pages serves the repository root of `main`.

`build.py` makes exact-text replacements and stops with an error if the text it expects is missing. If you change any of these in the source, update `build.py` in the same commit: the Google Fonts `<link>` tags, the `claude:search` meta tag, the viewport meta tag, the `<title>` line, the `<claude-header>` line and its CSS rule, the sentence "Your levels, sessions and walks are saved in this browser." (appears twice), the closing `</div>\n</main>` and `</body>`.

The service worker's cache name is a hash of the built assets, so every rebuild that changes anything produces a new cache. The app shows an update on the **second** launch after a deploy (first launch fetches it in the background). Tell the owner that when you ship something. The worker fetches past the browser's HTTP cache (`cache:'reload'` at install, `no-cache` for the page), because GitHub Pages serves files with a 10-minute cache and a new worker would otherwise precache the old page. An app left open also asks for an update when it comes back into view, at most once an hour.

## How the source page is organised

Everything lives in one IIFE at the bottom of `src/index.html`.

- `EX`: the six exercise slots. Each has `id`, `def` (the default level's key), optional `timed`, and `levels`, listed easiest first (`k` key, `n` name, `d` detail, `lo`/`hi` rep range, `each` = `'leg'` or `'side'`, `cue`). `byKey()`, `lvPos()` and `stepLv()` look levels up and step between them.
- `WARM`: the five one-minute warm-up moves. The last one is an easy incline push-up, so the shoulders and wrists are warm before the first push set.
- `/* FIG-START */ ... /* FIG-END */`: the stick-figure demos. `DEMO[exerciseId][levelKey]` must exist for every level, and `DEMO.warm[name]` for every warm-up move. A demo is two key poses `a` and `b` in a 220 x 140 box (floor line at y = 132, feet at y = 128). Pose keys: `P` hip, `S` shoulder, `H` head, `W`/`W2` hands, `A`/`A2` feet. Elbows and knees are solved so limb lengths stay fixed. Helpers: `lean()` for a rigid body pivoting on the feet (push-ups, rows), `hips: true` for hands on hips, `flat: true` for an arm seen end-on, `props` for furniture as an SVG path.
- Settings `S`, history `H`, walks `W`: loaded by `load()`, written by `save()`.
- A session is a flat list of steps from `buildSteps()` with kinds `warm`, `work`, `set`, `hold`, `rest`. All timing is computed from `Date.now()` differences, never by counting ticks, so it survives a throttled or sleeping tab.
- The session in progress is copied to `localStorage` under `bwct.run` by `stash()` (on every step change, rep tap, pause, and when the app is hidden) and read back by `unstash()` at start-up, so a reload or an iOS restart mid-workout resumes paused. It expires after 3 hours and is removed when the session ends.
- Pausing survives Back, Next and step changes; the big button reads Resume while paused. Step-changing buttons ignore a tap within 400 ms of the last step change (`lastStep`), so a bounced double tap cannot act on the next screen. End needs a second tap at least half a second after the first.
- Reps: one counter, or two after tapping L / R on a one-leg or one-side move. The weaker side is the number that counts; both are kept in `lr`.
- Skip (tapped twice) drops one exercise from the rest of the session by removing its steps (`skipToday()`); the saved level is untouched. Easier and Harder change the saved level, and Last session then offers "Back to ..." so a mid-session change can be a one-day swap.
- `render()` redraws the timer panel from state. `renderList()`, `renderWeek()`, `renderLast()`, `renderProg()` draw the sections below it. `renderLast()` calls `renderProg()`.
- This week has no fixed days: it counts sessions and walks, and says whether today is free for strength (not if you trained yesterday or already have three).
- Progress shows, per exercise, the average reps per round for the last 12 sessions as bars (dark at the current level, faded at others) with the top target as a dashed line, and the same in words.
- `advise()` holds the progression rule: reach the top of the rep range in every round, then move up one level. Under the bottom of the range in every round, it offers one level down. The plank goes 20, 30, 40 seconds, then up a level at 20; at the top level it goes to 60 seconds, then one more round. If reps fall by 30% or more from the first round to the last, it offers a longer rest. If one side was lower in two or more rounds, it says which. After a session ended early, or for an exercise that was skipped, the advice comes from the last full session at the same level.

## Saved data: do not break it

Stored in `localStorage` under the key `bwct.v2` as `{ s, h, w, wa }`. (`bwct.v1` was the layout before the app was in use; it is ignored and old backups are refused.)

- **Levels are stored by their key `k`**, in settings and in every history entry. Never rename or reuse a key that has shipped. Reordering levels, adding one anywhere, or changing `def` is safe. To retire a level, keep its entry so old history still reads.
- History entries are `{ ts, dur, rounds, hold, rest, lv, reps, partial }`, where `reps[exerciseId]` is one number per round (seconds for the plank, `0` meaning "not done at this level"). Optional: `lr[exerciseId]` with `[left, right]` for rounds logged per side (else `0`), `skip` (list of exercise ids skipped), `from[exerciseId]` (level at the start when it was changed mid-session).
- Changing a default only affects new installs. To move someone who already has saved settings, convert on load and only move values that still equal the old default.
- Keep the key name. If the shape must change, convert old data on load.
- History is saved whole. Do not cap it.
- `bwct.run` is a separate key for the session in progress. It is not part of the backup and can be dropped safely; `bwct.v2` cannot.
- `bwct.bk` holds the time of the last backup. The Backup section shows it with the number of sessions not yet backed up, and the finish screen points to Backup once five sessions are waiting.
- A session's `ts` is when it started (time with the app closed is counted as a pause), so one that runs past midnight is filed under the day it began.
- The Backup section (added by `build.py`) exports and restores this same JSON.

## iPhone behaviour to keep in mind

- Sound and speech only start after a tap. The Start button unlocks audio. After a lock, a call or an app switch iOS leaves the audio context `interrupted` or `suspended`; `audio()` resumes it on any tap inside the timer panel and when the app comes back into view.
- Beeps use Web Audio, which iOS silences when the phone is on silent, and which plays over music without pausing it. That mixing is wanted: do not switch to a playback mode that would interrupt the owner's music.
- Keeping the screen awake from a home-screen app needs iOS 18.4 or later. The app shows a warning when it cannot, and asks again every 5 seconds during a session because iOS can drop the lock while the app stays open. Do not add a hidden-video workaround; it can pause music.
- There is no vibration on iOS.
- Voice cues use the phone's built-in speech in this build.
- Deleting the home-screen icon deletes the saved data, which is why Backup exists. Backup uses the share sheet; a download link does nothing inside a home-screen app, so the fallback download only runs in a normal browser tab.
- iPhone SE-size screens (667 px tall, less in a home-screen app): a `max-height:720px` rule tightens the timer panel so the main button and the Pause row stay on screen during a set. Check both 390 x 844 and 375 x 647 when you touch the panel.

This code was checked in desktop Chrome, including with the network off, but written for iOS from documentation. Treat what the owner reports from the phone as the truth, and say plainly when a fix could not be tested on a real iPhone.

## The copy inside Claude

The same source also runs as a page hosted in Claude. That is why it contains `window.claude.use('tts' | 'db' | 'user')`, `window.claude.hot` and a `<claude-header>` tag. Here those are simply absent and every use is guarded. Keep them guarded and working; do not remove them unless the owner says the Claude copy is retired. This repository is the source of truth.

## Design rules

- Colours and fonts are tokens in `:root` at the top of the source, with a dark set. Style through the tokens.
- The timer panel changes colour by phase: ready (ink), warm-up (mustard), work (vermilion), rest (teal). Phase colours are meaning, not decoration.
- Display face: Sofia Sans Extra Condensed. Body: Schibsted Grotesk. Both bundled.
- Words are short and literal. A button says what it does. Errors say what went wrong and what to do.
- Respect `prefers-reduced-motion` (figures become still pictures).
- No frameworks, no bundler, no dependencies.

## Checking a change

Before pushing, run `node tools/check.js` after the build. It drives a full session at 390 x 844 and 375 x 647 (double taps, per-side reps, Easier and Harder, pause, skip, reload across midnight, finish, offline) and must end with "all passed". Add a check there when you fix a bug. It cannot judge how things look, so also do this by hand:

1. `python3 -m http.server 8000` in the repository root, open `http://localhost:8000/` at phone width (390 px).
2. Start a session, skip the warm-up, log a set, let a rest count down, use Easier and Harder, finish. Confirm "Last session" shows it and no console errors appear.
3. In dev tools, switch the network to offline and reload. The app must still load with its fonts.
4. If saved data was touched: load with data saved by the previous version and confirm history and levels survive.
5. If figures were touched: look at every changed demo in its start, middle and end pose.

## Talking to the owner

He reads on a phone and wants the result, not the process. Lead with what changed, keep it short, and name anything he needs to do (usually: open the app twice to pick up the update).
