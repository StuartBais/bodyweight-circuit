# Bodyweight circuit timer: notes for Claude Code

Read this before changing anything. It is the standing brief, so the owner does not have to repeat it.

## What this is and how it is used

A personal workout timer for one person training at home with bodyweight only. It is installed on an iPhone home screen from GitHub Pages and **must work fully offline**.

How it is used in practice:

- Mid-workout, phone propped up or on the floor, read from a metre or two away, tapped quickly with one hand.
- One session is a 5-move guided warm-up, then 3 rounds of 6 exercises with rests between them. Three sessions a week, walks on the other days.
- There are two circuits, A and B, with different moves. By default the app swaps to the other one after each finished session.
- The owner logs reps after each set and follows the app's advice on when to move to a harder version.

What that means for every change:

- The timer panel comes first. Big numerals, big tap targets (44 px minimum), nothing important below the fold during a set.
- No sign-in, no network calls, no analytics, no external scripts, fonts or images. Everything ships in this repository.
- The app is for anyone, women and men, at any starting strength. A first visit asks "Where are you starting?" and sets every level from one of three presets (`START`, applied by `setStart()`; also under Plan, "Set starting levels"). The built-in defaults are the "Trained" preset: roughly 15 to 20 floor push-ups in a set. Do not make those defaults easier unless asked; change a preset instead. Keep wording and figures neutral.
- No jumping moves unless the owner asks for them.
- Never lose saved history or settings (see "Saved data").

## Layout of the repository

| Path | What it is |
| --- | --- |
| `src/index.html` | **The only file you edit for app changes.** One self-contained page: CSS, HTML and script. |
| `tools/build.py` | Builds the installable app from the source page. Python standard library only. |
| `tools/check.js` | Automated run-through of the built app in a headless browser (needs Node and Playwright). Not part of the app. |
| `tools/splash.js` | Draws the iPhone start-up screens into `icons/splash/` (needs Node and Playwright). Run only when the look changes. |
| `index.html`, `sw.js`, `manifest.webmanifest` | Build output. Never edit by hand; rebuild instead. |
| `fonts/`, `icons/` | Bundled assets, precached by the service worker (except `icons/splash/`, which iOS fetches itself when the app is added to the home screen). |
| `.nojekyll` | Makes GitHub Pages serve the files as they are. |

## Workflow for any change

1. Edit `src/index.html`.
2. Run `python3 tools/build.py`.
3. Check it (see "Checking a change").
4. Commit the source **and** the rebuilt `index.html`, `sw.js`, `manifest.webmanifest` together, then push to `main`. GitHub Pages serves the repository root of `main`.

`build.py` makes exact-text replacements and stops with an error if the text it expects is missing. If you change any of these in the source, update `build.py` in the same commit: the viewport meta tag, the `<title>` line, the closing `</div>\n</main>` and `</body>`. The build adds the font faces, the home-screen tags and start-up screen links, the Backup section and the service worker registration.

The service worker's cache name is a hash of the built assets, so every rebuild that changes anything produces a new cache. iOS resumes a home-screen app instead of loading it again, so the page picks an update up by itself (the registration script in `build.py`): it asks for a new worker when the app comes back into view (at most every 10 minutes), and when a new worker takes over it reloads the page, but only when nothing is in progress (no session or `bwct.run`, not on the finish screen, not while editing). Otherwise it waits and tries again every 20 seconds and on the next return to the app. So an update shows within a few seconds of opening the app, or on the next open. A phone still on a build from before this (December 2026) must be closed in the app switcher and opened twice. The worker fetches past the browser's HTTP cache (`cache:'reload'` at install, `no-cache` for the page), because GitHub Pages serves files with a 10-minute cache and a new worker would otherwise precache the old page.

## How the source page is organised

Everything lives in one IIFE at the bottom of `src/index.html`.

- The page is five views switched by the tab bar (`#tabs`, `setView()`): Timer (timer panel and This week), Plan (exercise list), Log (totals, Last session, All sessions), Progress, Settings (settings, Backup, footer). A section belongs to a view through its `data-v` attribute; `body[data-view]` says which one shows. The bar is fixed to the bottom, except on a phone during a session, when it sits under the timer panel so nothing covers the Pause row (`body.running`). From 900 px wide the timer panel always shows.
- `COOL`: four 45-second stretches. After a finished session the finish screen offers "Cool-down"; `startCool()` runs them as a session of its own (`run.cool`, steps of kind `warm`) that saves nothing. Their figures are in `DEMO.cool`.
- `YOGA`: a 12-pose flow of about 12 minutes for a day without strength, started from the Yoga button on the start screen (`startYoga()`). It runs like the cool-down (`run.cool` and `run.yoga`, figures in `DEMO.yoga`), saves no history entry, and marks the day in `Y` once five minutes are done. `movesOf()` gives the move list of the run in progress.
- The finish screen totals the reps, compares them with the last session of that circuit, names any bests (`bestAt()`: highest single round at that level so far) and asks "How did it feel?", saved as `feel` on the entry. It also says how many moves Log has a change for (`fin.nextN`, counted from `advise()`), with an Open Log button (`#toLog`).

- `CIRC.a` and `CIRC.b`: the two circuits, six exercise slots each; `ALL` is both. `EX` is the exercise list in use: `plan(S.circ, S.len)`, switched by `setCirc()`. With `S.len` at 8 or 10, `plan()` adds moves from the other circuit in the order given by `EXTRA`, keeping the timed hold last. A running session keeps its own list in `run.ids`; `listOf(h)` gives the exercises a saved session contains. Each slot has `id`, `name`, `def` (the default level's key), optional `timed`, and `levels`, listed easiest first (`k` key, `n` name, `d` detail, `lo`/`hi` rep range, `each` = `'leg'` or `'side'`, `cue`). `byKey()`, `lvPos()` and `stepLv()` look levels up and step between them.
- `S.custom[circuit]` holds the owner's own choice of moves for the rep slots (Plan, "Change moves"); `plan()` applies it over `planStd()`. The timed slot cannot be changed, so each circuit keeps its own hold.
- Swap on the timer (`swapToday()`) trades one exercise for its similar move in `PAIR` for the rest of that session only. A move swapped out after it was logged stays in the entry (`run.out`); `EX` goes back to `plan()` when the session ends.
- Settings also cover: warm-up length (`S.warm` 5, 3 or 0 minutes), cool-down by itself after the last set (`S.autoCool`), 15 seconds more rest each round (`S.restUp`), and tempo beeps during a set (`S.tempo`: low beep, lower for 3 seconds; high beep, come up; the figure moves in time and the panel shows the word).
- Easy week (`renderDeload()`): after two sessions in a row marked hard, or six weeks in a row, This week offers 2 rounds until Monday. `S.deload` keeps the week and the round count to go back to; `S.deloadAt` stops a new offer for 28 days.
- Log also has a month calendar (`renderCal()`) and a note per session (`note`, edited with the reps). Progress starts with total reps per week for 12 weeks.
- The screen-awake warning is one short line at the very top of the timer panel.
- Settings has Test sound, a Colours choice (`S.theme`: auto, light or dark, applied as `data-theme` on the root) and a Timer style (`S.look`, applied as `data-look` on the root). The three styles change the timer panel only. `full` is the default, chosen by the owner (`S.lookV` marks that saved settings were moved to it once, so a later choice in Settings stays); `card` is the coloured panel on the page; `plain` is a neutral panel with the phase colour on a top band and the main button. `full` turns the whole page the phase colour during a session on a phone, stacks the figure over larger numbers on screens 760 px or taller, and keeps the buttons at the bottom. `fill()` sets `data-fill` on the root to the phase while `full` is showing a session on the Timer view, and gives the status bar the same colour. In `full` on a tall phone the page is exactly one screen high, and the figure shrinks to whatever height is left, so check the two-counter case when adding anything to the panel. Plan rows show last time's reps at the current level.
- `WARM`: the five one-minute warm-up moves. The last one is an easy incline push-up, so the shoulders and wrists are warm before the first push set.
- `/* FIG-START */ ... /* FIG-END */`: the figure demos. The skeleton is the stick figure described next; `figPaths()` draws a body over it from rounded, tapering parts (`part()`: two circles joined by their tangents) in layers: far leg and arm at half strength, then trunk and head, near leg, a hip disc, near arm. The near leg and arm carry a thin edge in the colour behind the figure (`--figbg`), so they read in front of the body. Keep it one neutral figure, no hair or clothes. `figTop()` crops the empty space above a move done low on the floor, so in the `full` style it is shown closer. Motion: a move without its own `period` follows `repU()` (lower, a beat, come up a little faster, a beat); with tempo beeps on, `tempoAt()` puts the figure on the same clock as the beeps (3 seconds down, 1 up) and `#tempoW` says "Lower 3, 2, 1" and "Up". `up: true` marks a move whose top is pose `b` (rows, bridges, back raises, calf raises); `toe: true` keeps the toes down while the heel lifts. Look at every figure with a contact sheet after any change to the drawing. `DEMO[exerciseId][levelKey]` must exist for every level, and `DEMO.warm[name]` for every warm-up move. A demo is two key poses `a` and `b` in a 220 x 140 box (floor line at y = 132, feet at y = 128). Pose keys: `P` hip, `S` shoulder, `H` head, `W`/`W2` hands, `A`/`A2` feet. Elbows and knees are solved so limb lengths stay fixed. Helpers: `lean()` for a rigid body pivoting on the feet (push-ups, rows), `hips: true` for hands on hips, `flat: true` for an arm seen end-on, `props` for furniture as an SVG path.
- Settings `S`, history `H`, walks `W`: loaded by `load()`, written by `save()`. Each circuit has its own hold time in `S.holds`; `S.hold` always mirrors the circuit in use, so read another circuit's hold with `holdOf(e)` and write it with `setHold(e, v)`.
- A session is a flat list of steps from `buildSteps()` with kinds `warm`, `work`, `set`, `hold`, `rest`. All timing is computed from `Date.now()` differences, never by counting ticks, so it survives a throttled or sleeping tab.
- The session in progress is copied to `localStorage` under `bwct.run` by `stash()` (on every step change, rep tap, pause, and when the app is hidden) and read back by `unstash()` at start-up, so a reload or an iOS restart mid-workout resumes paused. It expires after 3 hours and is removed when the session ends.
- Pausing survives Back, Next and step changes; the big button reads Resume while paused. Step-changing buttons ignore a tap within 400 ms of the last step change (`lastStep`), so a bounced double tap cannot act on the next screen. End needs a second tap at least half a second after the first.
- Reps: one counter, or two after tapping L / R on a one-leg or one-side move. The number is large with its label under it (`.rc`); the second row has a spacer (`.gap`) the width of the L / R button so the two numbers line up. The weaker side is the number that counts; both are kept in `lr`.
- Delete session needs a second tap at least half a second after the first, like End.
- Skip (tapped twice) drops one exercise from the rest of the session by removing its steps (`skipToday()`); the saved level is untouched. Easier and Harder change the saved level, and Last session then offers "Back to ..." so a mid-session change can be a one-day swap.
- The figure shows during a session unless Settings, Look, "During a session" is set to Timer (`S.big`, a large timer in its place). It used to be a tap on the figure, which hid it with nothing to say so; `S.figV` marks that everyone was moved back to the figure once. During a set the panel shows what comes next. Rests of 30 seconds or more give one extra beep at 10 seconds left.
- Last session shows the newest session of each circuit. All sessions lists every session; tapping one opens it in place (`viewTs`), without advice if it is not the newest of its circuit. Edit reps and Delete session (tapped twice) work on whichever is shown.
- `window.bwcCsv()` returns the history as CSV; it is the one global, there for the Backup section's spreadsheet button.
- `render()` redraws the timer panel from state. `renderList()`, `renderWeek()`, `renderLast()`, `renderProg()` draw the sections below it. `renderLast()` calls `renderProg()`.
- This week has no fixed days: it counts sessions against `S.days` (3 to 6 strength days) and walks, shown as meters with one pip per planned session or walk (`#goals`, built in `renderWeek()`), and says whether today is free for strength (not if you already have the week's number, or trained yesterday on a three-day week). A walk is logged with the "Walk today" choice under the days (`#walkopt`: None, 30, 45 or 60 minutes, one tap). Tapping a day only picks it (`walkDay`), and the choice then reads "Walk on Tue 8"; it goes back to today when the app comes back into view. The owner found the earlier tap-a-day-to-cycle obscure: keep every action a labelled button, never a hidden gesture.
- Progress shows, per exercise, the average reps per round for the last 12 sessions as bars (dark at the current level, faded at others) with the top target as a dashed line, and the same in words.
- `advise()` holds the progression rule: reach the top of the rep range in every round, then move up one level. Under the bottom of the range in every round, it offers one level down. The plank goes 20, 30, 40 seconds, then up a level at 20; at the top level it goes to 60 seconds, then one more round. If reps fall by 30% or more from the first round to the last, it offers a longer rest. If one side was lower in two or more rounds, it says which. Four full sessions at a level with no gain in total reps marks the row ("No gain in four sessions."); the tip itself is written once under the session (`#stuck`), not on every row. After a session ended early, or for an exercise that was skipped, the advice comes from the last full session at the same level.

## Saved data: do not break it

Stored in `localStorage` under the key `bwct.v2` as `{ s, h, w, y }`. `w` maps a day (`YYYY-MM-DD`) to the minutes walked, `y` to the minutes of yoga. (`bwct.v1` was the layout before the app was in use; it is ignored and old backups are refused.)

- **Levels are stored by their key `k`**, in settings and in every history entry. Never rename or reuse a key that has shipped. Reordering levels, adding one anywhere, or changing `def` is safe. To retire a level, keep its entry so old history still reads.
- Exercise ids are unique across both circuits and are saved in history, like level keys: never rename one that has shipped.
- History entries are `{ ts, c, dur, rounds, hold, rest, lv, reps, partial }` (`c` is the circuit, `'a'` or `'b'`; `hold` is that circuit's hold), where `reps[exerciseId]` is one number per round (seconds for the plank, `0` meaning "not done at this level"). Optional: `lr[exerciseId]` with `[left, right]` for rounds logged per side (else `0`), `skip` (list of exercise ids skipped), `from[exerciseId]` (level at the start when it was changed mid-session), `feel` (1 easy, 2 about right, 3 hard), `note` (text), `ids` (the exercises in the order done; older entries lack it and `listOf()` works it out).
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
- Voice cues use the phone's built-in speech.
- Deleting the home-screen icon deletes the saved data, which is why Backup exists. Backup uses the share sheet; a download link does nothing inside a home-screen app, so the fallback download only runs in a normal browser tab.
- iPhone SE-size screens (667 px tall, less in a home-screen app): a `max-height:720px` rule tightens the timer panel so the main button and the Pause row stay on screen during a set. On the start and finish screens the fixed tab bar must not cover the panel's buttons. Check both 390 x 844 and 375 x 647 when you touch the panel, in each Timer style. The owner's phone is an iPhone 15 Pro Max (430 x 932).

This code was checked in desktop Chrome, including with the network off, but written for iOS from documentation. Treat what the owner reports from the phone as the truth, and say plainly when a fix could not be tested on a real iPhone.

## Design rules

- Colours and fonts are tokens in `:root` at the top of the source, with a dark set. Style through the tokens. The page colour `--bg` is also written in `build.py` (theme-color tags, manifest), `tools/splash.js` and `syncOpts()`: change all of them together, and redraw the start-up screens.
- Outside the timer panel, content sits in white cards (`.card`, 20 px corners) on the tinted page, under one large title per view. Controls are filled with `--fill`, never outlined: buttons, the segmented choices (`.seg`, the chosen one in ink), selects, day cells. Inside the panel the same buttons are a tint of the panel's text colour. The one solid-ink button outside the panel is the advice action in Log (`#up-...`). Keep new parts in this language.
- iOS 26 blurs the top 40 px or so of a home-screen app, text included (the owner's screenshot showed the app name itself blurred). So on a phone the first 48 px of every view stay empty: `.hdr` is a blank 36 px strip of page colour (phase colour in the `full` style) and `.wrap` adds 12 px. Never put text, an icon or a panel edge in that strip. The name in the header shows only from 900 px wide. Do not use `backdrop-filter` anywhere: the owner found blur bad on the phone, so the tab bar is solid.
- The tab bar has an icon over a short label per tab; the open tab's icon sits in a pill. Icons are inline SVG paths in the page, drawn with strokes in the current colour.
- The timer panel changes colour by phase: ready (ink), warm-up (mustard), work (vermilion), rest (teal). Phase colours are meaning, not decoration.
- Display face: Sofia Sans Extra Condensed. Body: Schibsted Grotesk. Both bundled.
- Words are short and literal. A button says what it does. Errors say what went wrong and what to do.
- Respect `prefers-reduced-motion` (figures become still pictures).
- Motion is feedback, never decoration, and stays short: a press answers in about 100 ms (`button:active` scale), a tab or a step eases in over about 200 ms (`body.vin`, `.stage.stepin`), nothing runs longer than half a second. The reduced-motion rule switches all of it off.
- iOS gives a web app no vibration (the switch-checkbox trick was closed in iOS 26.5), and the silent switch mutes the beeps, so timing cues are also shown: the digits pulse in the last three seconds (`.digits.tick`) and the panel flashes once when a timer runs out (`.stage.flash`). Keep a visual twin for any new sound cue.
- A finished session, cool-down or yoga flow ends on `chime()` (three rising notes) and the round rail fills in a wave (`.stage.cele`). Keep the finish calm: no confetti, no streak guilt.
- No frameworks, no bundler, no dependencies.

## Checking a change

Before pushing, run `node tools/check.js` after the build. It drives a full session at 390 x 844 and 375 x 647 (double taps, per-side reps, Easier and Harder, pause, skip, reload across midnight, finish, the swap to circuit B, the tabs, the finish summary, the cool-down, opening an old session, editing, notes, the month, walks, export, yoga, own moves, the short warm-up, Swap, the easy week, the Full and Plain timer styles, offline, delete, the figure and its timing with the tempo beeps, and an update arriving while the app is open) and must end with "all passed". Add a check there when you fix a bug. It cannot judge how things look, so also do this by hand:

1. `python3 -m http.server 8000` in the repository root, open `http://localhost:8000/` at phone width (390 px).
2. Start a session, skip the warm-up, log a set, let a rest count down, use Easier and Harder, finish. Confirm "Last session" shows it and no console errors appear.
3. In dev tools, switch the network to offline and reload. The app must still load with its fonts.
4. If saved data was touched: load with data saved by the previous version and confirm history and levels survive.
5. If figures were touched: look at every changed demo in its start, middle and end pose.

## Talking to the owner

He reads on a phone and wants the result, not the process. Lead with what changed, keep it short, and name anything he needs to do (usually nothing: the app reloads itself with the update a few seconds after it is opened).
