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
| `index.html`, `sw.js`, `manifest.webmanifest` | Build output. Never edit by hand; rebuild instead. |
| `fonts/`, `icons/` | Bundled assets, precached by the service worker. |
| `.nojekyll` | Makes GitHub Pages serve the files as they are. |

## Workflow for any change

1. Edit `src/index.html`.
2. Run `python3 tools/build.py`.
3. Check it (see "Checking a change").
4. Commit the source **and** the rebuilt `index.html`, `sw.js`, `manifest.webmanifest` together, then push to `main`. GitHub Pages serves the repository root of `main`.

`build.py` makes exact-text replacements and stops with an error if the text it expects is missing. If you change any of these in the source, update `build.py` in the same commit: the Google Fonts `<link>` tags, the `claude:search` meta tag, the viewport meta tag, the `<title>` line, the `<claude-header>` line and its CSS rule, the sentence "Your levels, sessions and walks are saved in this browser." (appears twice), the closing `</div>\n</main>` and `</body>`.

The service worker's cache name is a hash of the built assets, so every rebuild that changes anything produces a new cache. The app shows an update on the **second** launch after a deploy (first launch fetches it in the background). Tell the owner that when you ship something.

## How the source page is organised

Everything lives in one IIFE at the bottom of `src/index.html`.

- `EX`: the six exercise slots. Each has `id`, `def` (default level index), optional `ord` (difficulty order), optional `timed`, and `levels` (`n` name, `d` detail, `lo`/`hi` rep range, `each` = `'leg'` or `'side'`, `cue`).
- `WARM`: the five one-minute warm-up moves.
- `/* FIG-START */ ... /* FIG-END */`: the stick-figure demos. `DEMO[exerciseId][levelIndex]` must exist for every level, and `DEMO.warm[name]` for every warm-up move. A demo is two key poses `a` and `b` in a 220 x 140 box (floor line at y = 132, feet at y = 128). Pose keys: `P` hip, `S` shoulder, `H` head, `W`/`W2` hands, `A`/`A2` feet. Elbows and knees are solved so limb lengths stay fixed. Helpers: `lean()` for a rigid body pivoting on the feet (push-ups, rows), `hips: true` for hands on hips, `flat: true` for an arm seen end-on, `props` for furniture as an SVG path.
- Settings `S`, history `H`, walks `W`: loaded by `load()`, written by `save()`.
- A session is a flat list of steps from `buildSteps()` with kinds `warm`, `work`, `set`, `hold`, `rest`. All timing is computed from `Date.now()` differences, never by counting ticks, so it survives a throttled or sleeping tab.
- `render()` redraws the timer panel from state. `renderList()`, `renderWeek()`, `renderLast()` draw the sections below it.
- `advise()` holds the progression rule: reach the top of the rep range in every round, then move up one level.

## Saved data: do not break it

Stored in `localStorage` under the key `bwct.v1` as `{ s, h, w, wa }`.

- **Levels are stored by their index in `levels`.** Never reorder or delete entries in a `levels` array. Add new levels at the end and place them in the difficulty order with `ord`.
- History entries are `{ ts, dur, rounds, hold, lv, reps, partial }`, where `reps[exerciseId]` is one number per round (seconds for the plank, `0` meaning "not done at this level").
- To change defaults for someone who already has saved settings, add a step to `migrate()` and raise `cal`. Only move values that still equal the old default.
- Keep the key name. If the shape must change, convert old data on load.
- The Backup section (added by `build.py`) exports and restores this same JSON.

## iPhone behaviour to keep in mind

- Sound and speech only start after a tap. The Start button unlocks audio.
- Beeps use Web Audio, which iOS silences when the phone is on silent, and which plays over music without pausing it. That mixing is wanted: do not switch to a playback mode that would interrupt the owner's music.
- Keeping the screen awake from a home-screen app needs iOS 18.4 or later. The app shows a warning when it cannot. Do not add a hidden-video workaround; it can pause music.
- There is no vibration on iOS.
- Voice cues use the phone's built-in speech in this build.
- Deleting the home-screen icon deletes the saved data, which is why Backup exists.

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

There is no test suite. Before pushing:

1. `python3 -m http.server 8000` in the repository root, open `http://localhost:8000/` at phone width (390 px).
2. Start a session, skip the warm-up, log a set, let a rest count down, use Easier and Harder, finish. Confirm "Last session" shows it and no console errors appear.
3. In dev tools, switch the network to offline and reload. The app must still load with its fonts.
4. If saved data was touched: load with data saved by the previous version and confirm history and levels survive.
5. If figures were touched: look at every changed demo in its start, middle and end pose.

## Talking to the owner

He reads on a phone and wants the result, not the process. Lead with what changed, keep it short, and name anything he needs to do (usually: open the app twice to pick up the update).
