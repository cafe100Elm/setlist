# Setlist — workout log (personal, shared with friends)

An installable web app (PWA): plain HTML/CSS/JS, **no build step, no server, no account needed** (optional sync,
below, is the one exception and is off unless someone signs in). It replaces the
Workouts half of the old Health Dashboard that ran inside Muse. Folder: `~/Projects/personal/workout-health`.

## The rules that matter
- **No one's workout history goes in the code.** Each person's log lives only in their own phone's browser
  storage (IndexedDB, database name `setlist`), plus their own private cloud space if they turned on sync. `js/lib.js` holds only the generic exercise list and routine
  templates. Jeremy's history arrives by importing his export file inside the app.
- **`reference/` is private and gitignored**: Jeremy's exports (`workout-tracker-data-export.json`,
  `workout-tracker-hevy-export.csv`) and the old app's guide. Never commit or publish it. `.gitignore` also
  blocks `*.csv`, `*-export.json` and `setlist-backup-*.json` anywhere in the folder.
- Friends-only, no $99 Apple fee: that is why it is a PWA (Add to Home Screen) and not an App Store app.
  A real iOS app without the fee can't be shared (7-day personal installs only). Don't propose it again.
- **Live at https://cafe100elm.github.io/setlist/** (published 2026-11-15). Repo: https://github.com/cafe100Elm/setlist
  (public; GitHub Pages serves the `main` branch root, no build). **A push to `main` goes live to Jeremy's and his
  friends' phones within a minute or two**, so show Jeremy the change and get his OK before pushing.
- The repo is public: keep personal details out of every committed file. Commits in this folder use the GitHub
  no-reply address (set in this repo's git config), not Jeremy's email.

## How it's put together
- `index.html` — shell. `css/app.css` — all styling. `sw.js` — offline copy of the app files. `manifest.webmanifest` + `icons/` — install info.
- `js/store.js` storage · `js/lib.js` exercises, templates, name-guessing · `js/stats.js` every calculation ·
  `js/io.js` import/export · `js/core.js` frame, sheets, number pad, rest timer, theme · `js/workout.js` workout rules ·
  one file per screen: `home`, `log`, `library` (+ `exercises`, `plans`), `insights`, `history`, `settings` · `js/share.js` · `js/charts.js` ·
  `js/guide.js` (guided sessions: the count-down player) · `js/bodymap.js` (the body map: Library → Body) ·
  `js/coach.js` (time estimates + what-to-aim-for) · `js/tour.js` (the built-in walkthrough) ·
  `js/sync.js` (optional sync: what to send, what to accept, merging) · `js/cloud.js` (the only file that talks to
  Firebase) · `js/social.js` (following: requests, feeds, cheers, publishing) · `js/friends.js` (the Friends screen) ·
  `js/firebase-config.js` · `firebase/` (database rules and their tests; not part of the app).
- All paths are relative, so it works from a sub-folder URL (GitHub Pages) as well as a domain root.
- A workout = `{id, title, notes, start, end, exercises:[{exId, name, note, sets:[{w, r, t, d, done, kind, sure}]}]}`.
  `note` = that exercise's own note for that session (added 2026-11-29; shown next time as "Last note", in exercise
  history, in share-as-text and the CSV's `exercise_notes`; **never published to followers**, like `notes`).
  `sure` = the person confirmed an unusual number, so the check below stops asking.
  `w` lb, `r` reps, `t` seconds (cardio shows minutes but stores seconds), `d` miles, `end: null` = in progress.
- Exercise "type" decides the set columns: `wr` weight+reps, `r` reps, `t` seconds, `c` miles+minutes, `wd` weight+distance,
  `tm` minutes only (added for "Matt", Jeremy's name for his mat routine: he only wants time spent).
- **Past workouts** (added 2026-12-16; "Log a past workout" on Home, History and the empty Workout tab): a sheet asks
  day / start time / minutes, then it is an ordinary in-progress workout with `len` (ms) instead of a running clock
  (`isPast()` in workout.js). It shows "PAST · Dec 14" where a live one shows its clock; no rest timer, stopwatch,
  time-left line, Guide me or "Time since I started"; never published to friends as "working out now". Finish
  ("Save to History") sets `end = start + len`. **Reopening a workout more than 3 hours after it ended** uses the same
  mode, so it keeps its own day and length (before, finishing it again moved its end to now).
- **Yoga Session** (`yoga-session`) is type `tm` (minutes) since 2026-12-16; it was `t` (seconds). Sets store seconds
  either way, so earlier sessions read correctly. The poses and stretches stay in seconds.
- **Plans** (Library → Plans, added 2026-11-25): `PLANS` in `js/lib.js` are repeating day cycles built from the routine
  templates. Following one saves `settings.plan = { id, start }`; `js/plans.js` draws the flow diagram, the month
  calendar (✓ = a workout was logged that day) and Home's "Today" card. Dates come from day 1, not weekdays.
  "Push back 1 day" just moves `start`. Plans from a person's own routines are not built yet.

## Coach, time estimates, tour (added 2026-11-25)
- **No AI, on purpose.** Jeremy asked for coaching "with AI if it needs it"; it doesn't. Everything is worked out on
  the phone from the person's own log, so it works offline, costs nothing and no data leaves the device. A static
  site also can't hold an API key safely. Only revisit if he asks for free-form advice (the pattern would be Pip's relay).
- **Time** (`stats.js` `pace()` / `estimate()`): a person's pace = median seconds per ordinary set across their last 40
  finished workouts (rest and changeovers included; Jeremy's is ~100 s). Timed sets (cardio, Matt, holds) count as the
  time they say. Under 5 workouts it falls back to rest setting + 50 s. `settings.budget` = session time target in
  minutes (Jeremy trains M/W/F 6:30 am and wants to finish in 45 including cardio). Routine cards show "≈ N min · fits
  your 45"; a live workout shows "About N min left · on track for …".
- **Coach** (`coach.js` `coach()`), per set: reached the usual reps → next weight up; fell short → same weight, one
  more rep. `settings.coach`: `steady` (default: go up after hitting the reps two sessions running), `fast` (after
  one), `off`. "Next weight up" = the next heavier weight the person has already used on that exercise (matches their
  machine), else +2.5 / 5 / 10 by size. Shown as the "Aim" strip in a live workout (Use fills the sets; nothing is
  changed silently), on the finish sheet ("What to aim for next time") and in exercise details.
- **Tour** (`tour.js`): fourteen steps (step 4 explains the Last / Best strip, its bars and the note icon; step 10 is "Guided stretching"; step 12 is "Body map"; step 13 is "Train with friends"), pictures built from the app's own CSS classes with sample numbers. Opens from
  Settings → How to use Setlist, and once from a Home card (`settings.tourSeen`). **When a feature changes how the
  app is used, update the matching tour step in the same change.** Jeremy preferred this over a YouTube video.

## Sync across devices (added 2026-11-25, optional; who gets in: see "Who may sync")
- Jeremy wanted his Android phone and iPad to hold the same log. Settings → Sync across devices → Sign in with
  Google on each device. Never signed in = exactly the old app: Google's code isn't even downloaded.
- Firebase project **`setlist-log-sync`** on Jeremy's personal Google account (free plan): Google sign-in + Firestore.
  Layout: `users/{uid}/workouts|routines|custom/{id}` and `users/{uid}/settings/main`, each `{u, del, d, s}`
  (`u` = when it changed on a device, `del` = deleted marker, `d` = the item as JSON text, `s` = server time).
- **Who may sync** ("members"): anyone on the email list in the Firestore document `config/access` → `emails` (only
  Jeremy; the list lives in the database so no address is in this public repo), **plus anyone an existing member has
  accepted as a follower** (that creates `members/{their id}`; see Friends below). Someone who signs in before being
  accepted stays signed in but "waiting" (`state.sync.wait`): nothing is uploaded, and sync starts by itself the
  moment they are accepted. To remove someone entirely, delete their `members/{id}` document in the Firebase console.
- The phone's own database stays the one the screens read. `store.js` stamps every save with `u` and tells
  `sync.js`, which keeps a saved "to send" list (`state.sync.out`), so offline changes go up later. Newest `u` wins.
  It always listens before it sends. Deletes are remembered (`state.sync.dead`) so an offline device can't bring
  one back. Sync bookkeeping is in IndexedDB `kv` → `sync`.
- **Twins:** two devices that each imported the same history have the same workouts under different ids. On sync
  they are matched (workouts: title + start minute; routines: name + exercise names; custom exercises: name) and
  merged, and workouts are re-pointed at the exercise that was kept. Don't remove this: without it a second
  device doubles the log.
- Not synced on purpose: backup date and reminder, theme. A workout in progress does sync (it appears as live on
  the other device).
- "Erase everything" signs the device out first and leaves the cloud copy alone. There is no in-app way to delete
  the cloud copy; do it in the Firebase console if ever needed.
- Sign-in opens Google's small window; if the browser blocks it the button turns into "Continue with Google"
  (second tap works).
- **iPhone / iPad home-screen app: the small window can never work** (found 2026-11-29 when Jeremy's son sat on
  "Connecting…" for ever). Firebase opens the window there with a made-up link click and gets no handle to it, and
  Safari keeps the two sites' storage apart, so the answer never arrives and nothing times out. So `sync.js` `signIn()`
  sends a home-screen Apple device (and any browser that blocks the window twice) to **Google's own page and straight
  back**: `cloud.js` `goToGoogle()` → Google returns to the app's address with `#id_token=…` → `landed` reads it at
  start-up, checks it answers a question this device asked in the last 15 minutes (the nonce in localStorage
  `setlist-sync-nonce`; without that check a crafted link could sign someone in as another person), wipes it from the
  address bar, and `finishLanding()` hands it to Firebase. Firebase's own `signInWithRedirect` is not used for this: it
  is unreliable on Safari because the app (github.io) and the sign-in address (firebaseapp.com) are different sites.
- That route needs the app's address listed in **Google Cloud console → APIs & Services → Credentials → "Web client
  (auto created by Google Service)" → Authorized redirect URIs** (project `setlist-log-sync`), and the same addresses in
  `signInReturn` in `js/firebase-config.js`: `https://cafe100elm.github.io/setlist/` and `http://localhost:8817/`.
  Check without signing in: open Google's sign-in address with that `redirect_uri` in curl; "redirect_uri_mismatch"
  means it is not listed. If the app ever moves to a new address, add it in both places first.
- A "Connecting…" button always has "Not getting anywhere? Start again" under it (`resetSignIn()`); keep that.
- Rules: edit `firebase/firestore.rules`, then `cd firebase && npx -y firebase-tools@latest deploy --only firestore:rules`
  (`firebase login:list` must show Jeremy's personal account). Allowed sign-in addresses (Firebase console →
  Authentication → Settings): `cafe100elm.github.io`, `localhost`, `127.0.0.1`.
- "Newest wins" is per whole item: if the same workout is edited on both devices before they sync, the later
  edit replaces the earlier one entirely (it does not blend the two).
- `js/sync.js`, `js/cloud.js` and `js/firebase-config.js` **must be in `sw.js` `SHELL`**: `app.js` imports them at
  start-up, so if they aren't saved for offline the whole app fails to open without a signal.
- Published 2026-11-25 (commit 6516c02). **Sign-in from an iPhone home-screen app confirmed working on a real phone
  2026-12-01** (Jeremy's son, using the go-to-Google-and-back route). Still to confirm: a real airplane-mode run.
- Verified 2026-11-25 with two signed-in browser tabs against the real project: new workout, ticked sets, finish,
  edit and delete carried over in seconds; changes made with no connection were sent after reopening; 220 made-up
  workouts imported on both under different ids merged to one set. Test data was then removed from the cloud.
- Testing without two real devices: `localhost:8817` and `127.0.0.1:8817` are separate "devices" to the browser
  (separate storage and sign-in), so two tabs give a two-device test.

## Friends: follow and be followed (added 2026-11-25)
- Jeremy's choices (2026-11-25): people get in when **a member accepts their follow request** (friends can bring in
  their own friends; no list for Jeremy to keep); followers see **full workouts, and each person can switch to
  summaries only** (`settings.shareLevel` = `summary`); extras: **cheers, "working out now", this-week scoreboard**.
- Where: people button in the header (left of the gear; a dot = someone is waiting to be accepted), a "Friends" card
  on Home, and Settings → Share. The Home date uses a short month so three header buttons fit on a phone.
- **Invite link** = the app address + `?f=CODE` (a 6-character code, `codes/{CODE}` → whose it is). Opening it
  remembers the code (localStorage `setlist-follow`), opens Friends, and after sign-in offers "Ask to follow NAME".
  An iPhone home-screen app has separate storage from Safari, so the Friends screen also has a box to type the code.
- **Settings → Share sends the invite link too** once the person is signed in and has a code (`inviteReady()` in
  friends.js); signed out, it is the plain app address. Jeremy first shared the plain link and nobody followed him
  (2026-11-29), so there is now no "wrong link". Keep the two share paths on `shareInvite()` / `copyInvite()`.
- The app cannot say who installed it (nothing is collected). Who has signed in: `cd firebase && npx -y
  firebase-tools@latest auth:export <scratch file> --format=json --project setlist-log-sync`, then delete the file.
- **Nothing is visible without a yes.** A follow is a request (`users/{them}/followers/{me}`, `st: 'req'`); only the
  owner can set `st: 'ok'`. Accepting also writes `members/{follower}` (lets them in).
- **What a follower can read is a separate published copy**, never the log itself: `users/{uid}/feed/{workoutId}` =
  `{t, e, title, sets, vol, n, lv, u, d, ch}` (`d` = exercises with their sets as text, empty for summaries; `ch` =
  cheers, follower id → name). Notes, routines and settings are never published. `social.js` `publish()` keeps the
  newest 20 workouts there, only once the person has an accepted follower, and **only while sync is fully caught up**
  (so a device that is behind can't publish old work or take down a workout it hasn't received yet). A workout in
  progress is published with no numbers ("LIVE"; ignored after 6 hours).
- Followers may add or remove only their own cheer on a feed item (the rules check exactly that).
- Scoreboard = this week from Monday, worked out on the viewer's device from the feeds.
- The last feed is kept on the device (IndexedDB `kv` → `social`) so Friends opens offline; signing out clears it.
- Anything read from a friend's feed is **their data**: always `esc()` it, and only use a category letter from it
  through `safeCat()` (friends.js). Keep that if you add fields.
- Names: `profiles/{uid}` → `name` (first name from Google by default; changeable in Friends → You).
- Rules: `firebase/firestore.rules` (plain-language comments inside). `member()` checks the owner list first so
  Jeremy's own sync path is the same as before.
- **Testing following** needs two different people, which the real project can't give you without real accounts.
  Use the pretend cloud: `cd firebase && npx -y firebase-tools@latest emulators:start --only auth,firestore --project
  demo-setlist` (needs Java; this Mac has none, so a temporary Temurin JRE was downloaded to the session scratch
  folder with Jeremy's OK and `JAVA_HOME`/`PATH` pointed at it). Then `node firebase/test/rules-test.mjs` (77 checks
  of who can and can't do what) and `node firebase/test/serve.mjs "$PWD"` (the app on port 8819 wired to the pretend
  cloud; `localhost:8819` and `127.0.0.1:8819` are two people). Google's sign-in window can't be used there; sign a
  made-up person in from the browser console with `signInWithCredential(getAuth(),
  GoogleAuthProvider.credential('{"sub":"sam1","email":"sam@example.com","email_verified":true,"name":"Sam"}'))`
  after setting localStorage `setlist-sync-signin` to the current time and reloading (that makes the app connect).
  `cloud.js` only talks to the pretend cloud when the config has `emulator: true`, which the real config never has.
- Verified 2026-11-25 on the pretend cloud with made-up people: invite link → ask → accept → the newcomer is let in
  and sync starts; feed, details, cheers both ways, live badge, scoreboard, follow back, summaries only, delete,
  remove a follower, typed code, wrong code, sign out. Notes were confirmed absent from what was published.
- **Status:** published 2026-11-25 (rules deployed first, then the app pushed). Sign-in inside an iPhone
  home-screen app works as of 2026-12-01 (see Sync). Following between two real phones is not yet confirmed.
  When changing the rules again, deploy them **before** pushing app code that needs them.
- Not built: comments, notifications when the app is closed (a web app on a free plan can't push), blocking a
  person from asking again, deleting your cloud data from inside the app.

## Guided stretching (added 2026-12-01, after Jeremy showed screenshots of the Bend app)
- **What it is:** a hands-free count-down for timed holds (`js/guide.js`). 5 seconds "Get ready", then the hold; a beep
  and the phone's own voice name each stretch, "Switch sides" comes halfway for two-sided holds, three quiet ticks end
  each hold, and it moves on by itself. Each hold it finishes is ticked in the workout (`done`, with the seconds
  actually held), so the session saves, syncs and shows on the calendar like any workout. Nothing new is stored.
- **Ways in:** `STRETCH` in `js/lib.js` = eight ready-made sessions (Library → Routines → "Guided stretching"; two on
  Home's "Stretch" card). Their list opens first with − / + per stretch, and **the workout is only created when Start
  is tapped** (so peeking leaves no stray workout). In any live workout a timed-hold exercise (type `t`) has a
  "▶ Timer" button, and a workout that is at least half holds gets "Guide me". Weights, reps and cardio are never run
  by the timer.
- **Two-sided holds:** `SIDED` in `js/lib.js` gives the exercise `sides: true`. The set's time covers both sides.
  Custom exercises can't be marked two-sided yet.
- **Ours, not Bend's:** stretch names are the common ones, but the line-ups, wording and look are our own, and there
  are no pictures (Bend's drawings are theirs). Don't copy their routines or artwork. Simple original figures were
  offered as a later step.
- Leaving the app mid-hold pauses it (nothing is ticked that wasn't done). The screen is kept on during a session even
  if "Keep the screen on" is off. The player's sheet is `lock: true`, so a tap outside it can't end a session.
- Voice = the device's speech (`say()` in core.js), free and offline; the speaker button in the player switches it
  (`settings.voice`), and Settings → Sounds turns beeps and voice off together. iPhone: no vibration, and sound only
  while the screen is on (the app keeps it on).
- The running timer is full-screen on phone and tablet with a ring sized from the screen (`--ring`), so it can be read
  from the mat on the iPad. The list and the "Session complete" card stay as normal sheets on a tablet.
- Routine time estimates elsewhere add 30 s of changeover per hold; guided sessions use `guidedMin()` (5 s) instead.
- Not built: pictures of the stretches, a category grid, multi-day stretch series, marking a custom exercise two-sided.

## Body map (added 2026-12-12; Library → Body, also "Body map →" on Insights' Muscle focus)
- Jeremy asked for four features on 2026-12-12, built and published one at a time with a check-in between:
  1 body map (this), 2 drag to reorder exercises in a workout, 3 friends' workouts shown with the body map + headline
  stats, 4 Start / Pause / Stop timer for cardio (typing the time stays possible). 1 was published on its own; then
  Jeremy said "do all of the features without stopping at each feature", so 2–4 went out together (see below).
- **Jeremy is red-green colour blind.** Worked muscles use one blue scale (light → dark; in dark mode dark → light),
  always with a key ("Sets a week" 0 / 1–2 / 3–5 / 6–9 / 10+) and numbers in the list. Chosen muscles in "Build a
  workout" are orange with a thick outline. Never show meaning with red against green.
- The figure is our own simple SVG (front + back, right side drawn and mirrored). 18 groups in `REGIONS`. An
  exercise's `muscle` text maps to groups through `MAP` (e.g. "Back" → upper back + lats, "Core" → abs + obliques,
  "Grip" → forearms). Only strength categories (machine, free weight, bodyweight) count; cardio and stretching are
  listed under the map as "Not on the map". Warm-up sets are left out.
- Shading = sets a week (sets × 7 / days in range), so a week and a month read the same way.
- "Build a workout": tap groups, or Upper body / Lower body / Core. Those buttons tick one exercise per main group:
  the one the person has logged most, else a starter from `STARTER`. Start creates the workout titled after the
  group; Save makes a routine. Sets come from last time, as when adding an exercise normally.

## Reorder, friends' body map, cardio timer (added 2026-12-12)
- **Reorder:** the "…" on an exercise in a live workout no longer opens a menu. It folds the workout into a list of
  names (`ui.reorder`, `reorderView()` in log.js) with a six-dot handle to drag (pointer events, so finger, mouse
  or pen; arrow keys on a focused handle), ✕ to remove, Done to go back. "Details and history" moved nowhere: tapping
  the exercise name already does that. While a row is being dragged, `render()` waits (`ui.dragging`), so a sync
  arriving mid-drag can't drop it.
- **Friends' workouts:** a friend's workout opens with time / sets / lb, then a body map ("Sets in this workout",
  same blue steps) and "Mostly: …". Published rows now also carry `m` (the exercise's muscle) and `k` (working
  sets) inside the `d` text, so **no rules change was needed** (the owner can write anything under their own
  `users/{uid}`). `publish()` republishes older full items once so they gain `m`. Items published before that are
  matched by name on the viewer's device (`findExByName`, else `guessMuscle`). Summaries-only friends: no map.
  `detailHtml` is exported only so it can be tried with made-up workouts in the preview.
- **Cardio timer:** exercises with a minutes column (types `c` and `tm`: bike, walks, Matt) get Start timer /
  Pause / Resume / Stop. It runs on the set it will fill: `s.run` (when this stretch began) and `s.acc` (seconds
  before a pause) are saved with the workout, so it keeps counting with the app closed and shows on a synced device.
  Stop writes the time (nearest 6 s, so 22.5 min, not 22.53) and ticks the set if minutes are its only number;
  with distance it leaves ✓ to the person. Finish workout stops any timer still going and counts that set done.
  Typing the minutes (and "Time since I started") still works.

## Workout screen details (added 2026-11-29, from Jeremy using it on his Galaxy A35)
- **Number check** (`workout.js` `oddNumbers()`): a finished set is flagged when weight or reps are more than double
  the person's most in earlier workouts on that exercise (triple while the exercise has under 3 sessions; cardio time
  and distance need 4x, because they swing a lot), when a weight is a fifth or less of their recent lightest (a
  dropped zero), or, with no history, when it is 3x the sets beside it or over a plain limit. Flagged numbers are
  outlined red, a heads-up shows on ✓, and Finish asks "Check these numbers" (Go back and fix / They're right, save
  it). It warns; it never blocks or changes. Saying "they're right" marks the sets `sure` so it doesn't ask again.
  Tuned against Jeremy's 220 imported workouts: 14 of 4,245 sets flagged, including real slips (2,422 reps, 124 reps).
- (Moving exercises: see "Reorder" above; the old Move up / Move down menu is gone.)
- **Add exercise picks several** (`openPicker({ multi: true })`, used by the workout and the routine editor): tap to
  tick, numbered in the order chosen, one "Add N exercises" button. Without `multi` the first tap picks and closes.
- The strip under an exercise name (Last / Best / little bars) is a button that opens the exercise's history; the bars
  read "Top weight, last N workouts ▮▮▮ 100 → 120 lb" (first and latest of those weights). Jeremy could not tell what
  the unlabelled bars meant, and did not want a "Full history" link there (the exercise name already goes to history).
- The per-exercise note is added from a **page icon in the exercise's header row** (page-with-plus = none yet, orange
  page = has one), in live and finished workouts. Jeremy did not want a text link that costs a row of height.
- A finished workout's Share / Repeat / Save routine / Reopen must stay on one row (`.acts`); check at 360px wide.

## Gotchas
- **Adding a JS/CSS/icon file? Add it to the `SHELL` list in `sw.js`** or it won't work offline (files not in the
  list are never saved on the device).
- Updates reach phones automatically and are **all-or-nothing**: the app opens from its saved copy; a few seconds
  later the helper downloads every `SHELL` file and swaps them in together only if all arrive. The new version shows
  on the *next* open. No version number to bump. (Before 2026-11-25 files refreshed one by one, and an interrupted
  refresh could leave a half-old, half-new app that opened blank once. Don't go back to that.)
- To rehearse an update: serve a `git archive` of the old commit from a scratch folder, open it in headless Chrome,
  swap the new files in, reopen twice, then reopen offline. The helper re-checks at most once a minute.
- Imports only add. Duplicates are matched on title + start minute, so re-importing is safe.
- Imported exercises match built-ins by exact name or a listed alias (`aka` in `js/lib.js`); anything else
  becomes a custom exercise. Similar-but-different machines are deliberately *not* merged
  (e.g. "Lat Pulldown (Machine)" stays separate from "Lat Pulldown").
- **Adding a built-in exercise later** (first done 2026-12-01: two preacher curls, Incline Dumbbell Curl, JM Press,
  Weighted Decline Crunch): add a row to `L` in `js/lib.js` with the names other apps use as `aka`. Someone may
  already have their own exercise by that name with history (Jeremy has "Preacher Curl (Barbell)" and "(Dumbbell)"
  from his import). `store.js` `reindex()` handles it: their own one wins, the matching built-in is hidden from the
  lists (`shadowed`), and nothing in their log is changed. If they remove their own, the built-in shows again.
  Run the duplicate-name check before publishing (every built-in name and alias must be unique after `norm`).
- The rest timer sits at the bottom on purpose: at the top it pushed the page down right after tapping ✓.
- iPhone: no vibration, and the timer can't beep while the phone is locked (web-app limits). Data is erased
  if the home-screen icon is deleted, hence the backup reminder on Home.
- The preview pane now runs the service worker, so after an edit the **first reload still shows the old files**;
  reload twice. Offline behaviour is still best checked in real Chrome.
- **Jeremy uses Setlist on his iPad as well as his phone** (told 2026-12-01): check every screen change at phone size
  (about 384 wide) **and** iPad size, portrait 768x1024 and landscape 1024x768, before showing it to him.
- **Seeing an edit in the preview:** the offline helper serves its saved copy first, so use the app's own update
  path: open the page, wait about 8 seconds (it downloads the new files in the background), then open it again.
  It re-checks at most once a minute. Unregistering the worker and clearing caches by hand was unreliable.
  If a reload still runs an old module even though the saved copy is new (seen 2026-12-12), open the address with a
  new `?t=N` on the end: a plain reload can keep the old modules in memory.
- The local preview uses port 8817 (8791 collided with another project's cached page in the pane).
- Theme follows the house standard: one header button cycles Light → Dark → System (sun / moon / screen icon = the
  current setting); System follows the phone live. `data-theme="dark"` on `<html>`, key `setlist-theme` = light | dark |
  system, light by default. `index.html`'s head script paints it first; `js/core.js` (Theme) owns the cycle and the live
  device listener (added 2026-11-20). The button stays 42px to match the gear beside it. The rest
  of the design is deliberately its own (Jeremy: "don't constrain yourself to my other app designs").

## Deploy
- `git push` to `main`. That's all. Check https://cafe100elm.github.io/setlist/ a minute later.
- Before any commit: `git status` must not list anything from `reference/`.
- **Don't check the live site until GitHub says the build is done** (`gh api repos/cafe100Elm/setlist/pages/builds/latest`
  → `status: built` for the new commit). Fetching a file a moment too early makes GitHub's delivery network keep the
  OLD copy of that file for 10 minutes (a `?x=123` on the address does not get round it, and it can't be cleared by
  hand), so phones that update in that window could get a mix of old and new files. Happened to `js/sync.js` on
  2026-11-25; it cleared by itself.

## Run / test
- Preview: `.claude/launch.json` → "setlist" (python static server). Or `python3 -m http.server 8817` and open http://localhost:8817.
- To load Jeremy's history in a test browser: Settings (gear) → Import workouts → pick the JSON in `reference/`.
  Expected: 220 workouts, 4,245 sets. Wipe it afterwards (Settings → Erase everything).

## Not built (ideas, only if asked)
- Daily calorie/weight half of the old Health Dashboard (left out on purpose; the import skips those rows).
- Deleting the cloud copy from inside the app. (Friends get sync by being accepted as a follower; see Friends.)
- kg / km display.
- Build-your-own plans (a weekly schedule from saved routines).
