// The built-in walkthrough: a short tour of the app, one idea per step, each
// with a small picture drawn from the app's own pieces (sample numbers only).
// Opens from Home (first time) and from Settings → How to use Setlist.
import { on, openSheet, closeSheet, go, setSetting, render, ui, icons, badge } from './core.js';
import { state } from './store.js';
import { barChart, spark } from './charts.js';
import { bodySvg, keyHtml } from './bodymap.js';

const row = (n, prev, cells, done) => `<div class="srow${done ? ' done' : ''}" style="--n:${cells.length}"><span class="snum">${n}</span><span class="sprev">${prev}</span>${cells.map(([v, ghost]) => `<span class="cell${ghost ? ' ghost' : ''}">${v}</span>`).join('')}<span class="chk">${icons.check}</span></div>`;
const head = (cols) => `<div class="srow shead" style="--n:${cols.length}"><span>SET</span><span>PREVIOUS</span>${cols.map((c) => `<span>${c}</span>`).join('')}<span>✓</span></div>`;

const STEPS = [
  {
    title: 'Welcome to Setlist',
    body: ['A workout log that lives on your phone. No account needed, and nothing you log leaves this device unless you turn on sync.', 'Five tabs run along the bottom: Home, Workout, Library, Insights and History. This tour takes about two minutes.'],
    art: () => `<div class="stats"><div><b>220</b><span>Workouts</span></div><div><b>3</b><span>This week</span></div><div><b>2<small>d</small></b><span>Streak</span></div><div><b>2.7M</b><span>Lb lifted</span></div></div>
      <div class="t-tabs">${[['home', 'Home'], ['log', 'Workout'], ['library', 'Library'], ['insights', 'Insights'], ['history', 'History']].map(([k, l], i) => `<span class="tab${i === 0 ? ' on' : ''}">${icons[k]}<span>${l}</span></span>`).join('')}</div>`,
  },
  {
    title: 'Start a workout',
    body: ['Three ways to begin: an empty workout, one of your routines, or today\'s item from a plan.', 'Inside a workout, tap + Add exercise and search by name, muscle or equipment. Your most-used exercises come first. Tick as many as you want, then add them all with one button.',
      'To change the order, tap ··· on any exercise: the workout folds into a list of names. Drag the six dots to move one, ✕ takes one out, and Done brings the full workout back.',
      'Forgot to log one? "Log a past workout" (on Home and in History) asks for the day, start time and length, then you add exercises as usual and it is saved on that day.'],
    go: { tab: 'home', label: 'Go to Home' },
    art: () => `<div class="card start"><h2>Start a workout</h2><div class="row"><span class="t-input">Name it (optional)</span><span class="btn primary">Start →</span></div>
      <div class="tiles"><span class="tile"><b>Upper</b><small>8 exercises · ≈ 31 min</small></span><span class="tile"><b>Legs</b><small>7 exercises · ≈ 27 min</small></span></div></div>`,
  },
  {
    title: 'Log a set with one tap',
    body: ['Grey numbers are what you did last time. Did the same again? Just tap ✓.', 'Did something different? Tap the number and a big number pad opens. No keyboard needed.',
      'A number that looks like a slip (1000 for 100) is outlined in red, and you are asked about it before the workout is saved.'],
    art: () => `<div class="card ex"><div class="ex-head"><span class="ex-name">Leg Press</span></div><div class="ex-sub">${badge('m')}<span>Quads · Machine</span></div>
      <div class="sets">${head(['LB', 'REPS'])}${row(1, '100×12', [['100'], ['12']], true)}${row(2, '120×12', [['120', 1], ['12', 1]], false)}</div></div>`,
  },
  {
    title: 'Last time, your best, and a note',
    body: ['Under each exercise name is a strip with what you did last time and your best set. The little bars are your top weight in each recent workout, newest on the right, with the first and latest weights beside them. Tap the strip or the name for the full history.',
      'The page icon at the top right keeps a note for that exercise, like a seat setting. Next time your latest note is there in fainter text with its date; tap it to type a new one. Followers never see notes.',
      'Something labelled wrong? Tap the exercise name, then Edit. It works for built-in exercises too, changes only your own app, and can be reset. Muscle groups are picked from a list: tick every one the exercise works.'],
    art: () => `<div class="card ex"><div class="ex-head"><span class="ex-name">Leg Press</span><span class="ex-acts"><span class="icon-btn sm on">${icons.note}</span></span></div>
      <span class="ex-note"><b>Note</b><span>Seat on 4. Felt strong.</span></span>
      <span class="ex-hist"><span><b>Last</b> Nov 25: 115×12 · 115×12</span><span><b>Best</b> 120×12 (Nov 27)</span><span class="trend"><small>Top weight, last 8 workouts</small>${spark([100, 105, 105, 110, 110, 115, 115, 120])}<small class="span">100 → 120 lb</small></span></span></div>`,
  },
  {
    title: 'The coach tells you what to aim for',
    body: ['For each exercise the coach looks at your last sessions. Hit your usual reps two sessions running and it raises the weight one step. Fall short and it keeps the weight and asks for one more rep.', 'Tap Use to put the targets into your sets. When you finish, it lists what to aim for next time.'],
    art: () => `<div class="card ex"><div class="ex-head"><span class="ex-name">Leg Press</span></div>
      <div class="coach"><div class="coach-t"><span><b>Aim</b> 105×12 · 125×12</span><small>You hit your reps two sessions running, so go up a step.</small></div><span class="btn sm">Use</span></div>
      <div class="sets">${head(['LB', 'REPS'])}${row(1, '100×12', [['105'], ['12']], false)}${row(2, '120×12', [['125'], ['12']], false)}</div></div>`,
  },
  {
    title: 'Rest timer and staying on time',
    body: ['A rest timer starts each time you tap ✓. It sits at the bottom so nothing moves under your thumb. When you scroll down, your elapsed time stays in view at the top.', 'Need a break? Tap Pause. The clock stops, and that time is left out of the workout\'s length. Tap Resume, or just tick your next set, to carry on.', 'Set a session time target in Settings, say 45 minutes, and the workout tells you whether you\'re on track.'],
    art: () => `<div class="t-rest"><span class="rest-l">REST</span><b>1:12</b><span>/ 1:30</span><span class="grow"></span><span class="t-pill">+15s</span><span class="t-pill">Skip</span></div>
      <div class="whead"><div class="wmeta"><span>Started 6:32 AM</span><span>Elapsed <b>29:10</b></span><span>11 sets</span></div><div class="eta">About 14 min left · on track for 43 min of your 45</div>
        <div class="row w-acts"><span class="btn primary grow">Finish workout</span><span class="btn">${icons.pause}Pause</span></div></div>`,
  },
  {
    title: 'Routines know how long they take',
    body: ['Library → Routines. Build your own, save any workout as a routine, or start from a template.', 'Each routine shows its length at your own pace, measured from your past workouts, and whether it fits your time target.'],
    go: { tab: 'library', lib: 'routines', label: 'Go to Routines' },
    art: () => `<div class="card rt"><h3>Upper</h3><div class="chips"><span class="chip time fits">≈ 38 min · fits your 45</span></div>
      <ul class="rx"><li>${badge('m')}<span>Chest Press Machine</span><b>2×12</b></li><li>${badge('m')}<span>Lat Pulldown</span><b>2×12</b></li><li>${badge('c')}<span>Stationary Bike</span><b>12 min</b></li></ul></div>`,
  },
  {
    title: 'Plans say what to do on which day',
    body: ['Library → Plans. Pick a plan and the date of day 1, and a calendar fills in with what to do on each date.', 'Home then shows today\'s item with a Start button. Missed a day? Push the whole plan back so you never double up.'],
    go: { tab: 'library', lib: 'plans', label: 'Go to Plans' },
    art: () => `<div class="flow"><div class="fnode k-s now"><small>Day 1 · today</small><b>Foundation A</b><span>≈ 19 min</span></div><i class="farrow">→</i><div class="fnode k-w"><small>Day 2</small><b>Easy walk</b><span>≈ 25 min</span></div><i class="farrow">→</i><div class="fnode k-s"><small>Day 3</small><b>Foundation B</b><span>≈ 21 min</span></div></div>
      <div class="cal-grid">${[['23', 'A', 's', 1], ['24', 'Walk', 'w', 1], ['25', 'B', 's'], ['26', 'Walk', 'w'], ['27', 'Mob', 'y'], ['28', 'Walk', 'w'], ['29', 'Rest', 'r']].map(([d, l, k, did]) => `<span class="cday k-${k}${d === '25' ? ' today' : ''}"><i>${d}</i><span>${l}</span>${did ? '<em>✓</em>' : ''}</span>`).join('')}</div>`,
  },
  {
    title: 'Some things are just time',
    body: ['Your mat routine (Matt), a dog walk, the bike: these are logged in minutes.', 'Tap Start timer when you begin, Pause if you stop for a bit, and Stop at the end: the minutes are filled in for you. It keeps counting if you close the app.', 'Forgot to start it? Tap the minutes box and type them, or choose "Time since I started". If that adds up to more than your elapsed time, the elapsed time goes up to match.'],
    art: () => `<div class="card ex"><div class="ex-head"><span class="ex-name">Matt</span></div><div class="ex-sub">${badge('y')}<span>Full body · Mat</span></div>
      <div class="sets">${head(['MIN'])}${row(1, '30:00', [['32']], true)}</div></div>
      <div class="cw on running"><span class="cw-l"><b class="cw-t">31:47</b><small>Set 1 · running</small></span><span class="btn sm">${icons.pause}Pause</span><span class="btn sm primary">${icons.stop}Stop</span></div>`,
  },
  {
    title: 'Guided stretching',
    body: ['Library has eight stretch sessions, from 5 to 15 minutes. Tap Start guided, change any time with − and +, then tap Start and put the phone or tablet down.', 'It counts each stretch down, beeps and says the next one, tells you when to switch sides, and moves on by itself. Every stretch it finishes is ticked, so the session saves like any workout.', 'In a workout of your own, timed holds such as a plank get a Timer button, and a routine made mostly of holds gets Guide me.'],
    go: { tab: 'library', lib: 'routines', label: 'Go to Routines' },
    art: () => `<div class="g-main" style="gap:6px"><div class="g-phase">Hold</div>
      <div class="g-ring" style="--ring:150px"><svg viewBox="0 0 120 120"><circle class="g-track" cx="60" cy="60" r="54"/><circle class="g-arc" cx="60" cy="60" r="54" stroke-dasharray="339.3" stroke-dashoffset="120" transform="rotate(-90 60 60)"/></svg><b>0:19</b></div>
      <h2 class="g-title" style="font-size:20px">Standing Side Bend</h2><div class="g-side">First side · switch at 0:15</div></div>
      <div class="g-next"><small>Next</small><b>Standing Forward Fold</b><span>0:30</span></div>`,
  },
  {
    title: 'See your progress',
    body: ['Insights shows volume by week, a consistency calendar, strength progress for every lift, and your personal records. The buttons at the top switch between the last 4 weeks, 12 weeks, 6 months, a year, or everything. If you follow friends, tap a name at the very top to see theirs.',
      'History keeps every workout, set by set. Search it, then open one to share it as a picture, repeat it, save it as a routine, or reopen it to fix a number.'],
    go: { tab: 'insights', label: 'Go to Insights' },
    art: () => `<div class="card">${barChart({ data: [8, 11, 6, 13, 9, 15, 12, 17].map((v, i) => ({ label: `W${i + 1}`, v: v * 1000 })), h: 110, hiLast: true })}
      <div class="lrow"><span><b>Leg Press</b><small>New record</small></span><span class="pr-badge">322 <small>est. 1RM</small></span></div></div>`,
  },
  {
    title: 'Body map',
    body: ['Library → Body shows which muscles you have worked: the darker the blue, the more sets each week. Pick a week, a month, 3 months or your own dates, and tap a muscle to see what worked it.',
      'Switch to Build a workout and tap the muscles you want to train, or Upper body, Lower body or Core. Setlist ticks the exercises you use most for each one; change any, then Start or Save as a routine.'],
    go: { tab: 'library', lib: 'body', label: 'Go to Body' },
    art: () => `<div class="card" style="gap:6px">${bodySvg({ fill: { chest: 3, shoulders: 2, triceps: 2, lats: 4, upperBack: 3, biceps: 1, abs: 1 }, labels: false })}${keyHtml()}</div>`,
  },
  {
    title: 'Train with friends',
    body: ['Tap the people button at the top to open Friends. Send a friend your invite link: they sign in with Google and ask to follow you, and you accept. Nobody sees anything of yours until you say yes.',
      'You see each other\'s finished workouts, can cheer them, and get a this-week scoreboard. Open one to see its time, sets and pounds, with a body map of the muscles it worked. You choose whether followers see full workouts or only summaries. Notes are never shared.'],
    art: () => `<div class="t-feed"><div class="wrow"><span class="wrow-t"><b>Sam · Legs <i class="live-tag">LIVE</i></b><small>Working out now · started 6:32 AM</small></span></div><div class="wrow"><span class="wrow-t"><b>Alex · Upper</b><small>Tue, Nov 24 · 41 min · 16 sets</small></span><span class="cheer-n">👏 2</span></div></div>
      <div class="board"><div class="brow bhead"><span></span><span>Workouts</span><span>Lb lifted</span></div><div class="brow"><span><i>1</i>Alex</span><span>3</span><span>31,200</span></div><div class="brow me"><span><i>2</i>You</span><span>2</span><span>24,600</span></div></div>`,
  },
  {
    title: 'The AI helper',
    body: ['Once you are signed in and a friend has accepted you, Home has an AI helper card.', 'Quick log turns "3 sets of 10 bench at 135" into sets, typed or spoken. Build a workout picks exercises for muscles you haven\'t trained lately. What to add next looks at your history for each lift. Weekly recap sums up your week and compares it with friends you follow.', 'You check everything before it goes into your log. Settings has a switch to turn it off, and says what is sent.'],
    art: () => `<div class="card"><h2>AI helper</h2><div class="tiles"><span class="tile"><b>Quick log</b><small>Type or say your sets</small></span><span class="tile"><b>Build a workout</b><small>For muscles you haven't hit lately</small></span><span class="tile"><b>What to add next</b><small>When to go up in weight or reps</small></span><span class="tile"><b>Weekly recap</b><small>Your week, and how friends compare</small></span></div></div>`,
  },
  {
    title: 'Keep it safe, sync it, share it',
    body: ['Your log lives on this phone. About once a month, tap the gear → Save a backup file and put it in iCloud or Drive. The app reminds you.',
      'Use more than one device? Gear → Sync across devices → Sign in with Google on each one, and a workout logged on your phone shows up on your tablet within a minute. It is optional.',
      'To give a friend the app, tap the gear → Share the link. They install it the same way and get their own empty log. If you are signed in, the same link also invites them to follow you.'],
    art: () => `<div class="t-sync"><span class="t-dev"><b>Phone</b><small>Legs · 7:10 AM</small></span><i class="farrow">⇄</i><span class="t-dev"><b>Tablet</b><small>Legs · 7:10 AM</small></span></div>
      <div class="stack"><span class="btn primary big">Save a backup file</span><span class="btn big">${icons.share}Share the link</span></div>`,
  },
];

// What's new: the latest changes, newest first. Home shows a small "What's new" line until the person opens it
// (settings.newsSeen = the newest date they have seen). Each item's "Show me" opens the tour at its step.
// Add a line here when a change is worth knowing about; keep each to one sentence.
export const NEWS = [
  { d: '2026-12-30', t: 'Pause a workout', x: 'Tap Pause for a break: the clock, rest and cardio timers stop, and the break is left out.', step: 'Rest timer and staying on time' },
  { d: '2026-12-30', t: 'Muscle groups from a list', x: 'When you edit an exercise, tick every muscle it works instead of typing one.', step: 'Last time, your best, and a note' },
  { d: '2026-12-30', t: 'Your last note, with its date', x: 'An exercise shows its latest note from before, in fainter text, until you write a new one.', step: 'Last time, your best, and a note' },
  { d: '2026-12-29', t: '"Working out now" clears properly', x: 'Friends see your workout finish straight away, even if your phone was locked.', step: 'Train with friends' },
  { d: '2026-12-28', t: 'AI helper', x: 'Quick log by typing or talking, workout ideas, tips and a weekly recap. Needs sign-in.', step: 'The AI helper' },
  { d: '2026-12-26', t: 'Your time stays in view', x: 'Scroll down a workout and the elapsed time stays at the top.', step: 'Rest timer and staying on time' },
  { d: '2026-12-26', t: "Friends' Insights", x: 'Tap a friend\'s name at the top of Insights to see their charts.', step: 'See your progress' },
  { d: '2026-12-21', t: 'Edit any exercise', x: 'Fix a name, category or muscle, even on built-in exercises. Only your app changes.', step: 'Last time, your best, and a note' },
  { d: '2026-12-16', t: 'Log a past workout', x: 'Forgot one? Add it on the day you did it, from Home or History.', step: 'Start a workout' },
];
const latest = NEWS[0].d;
const fresh = () => NEWS.filter((n) => n.d > (state.settings.newsSeen || ''));
// The line on Home: only for people who already know the app (new people get the tour instead)
export function newsLine() {
  if (!state.settings.tourSeen) return '';
  const n = fresh().length;
  if (!n) return '';
  return `<div class="news"><button class="news-go" data-a="news-open"><span class="news-dot" aria-hidden="true"></span><b>What's new</b><span class="news-n">${n === 1 ? '1 update' : n + ' updates'}</span><span class="news-arrow" aria-hidden="true">→</span></button><button class="news-x" data-a="news-hide" aria-label="Hide What's new">×</button></div>`;
}
function openNews() {
  const isNew = new Set(fresh());
  if (state.settings.newsSeen !== latest) setSetting('newsSeen', latest);
  const day = (d) => new Date(d + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  openSheet({
    cls: 'news-sheet',
    html: `<div class="sheet-top"><div class="sheet-head"><h3>What's new</h3><button class="btn sm" data-a="sheet-close">Done</button></div></div>
      <div class="sheet-scroll"><ul class="news-list">${NEWS.map((n, i) => `<li${isNew.has(n) ? ' class="on"' : ''}><small>${day(n.d)}${isNew.has(n) ? ' · <b>New</b>' : ''}</small><b>${n.t}</b><p>${n.x}</p><button class="link" data-a="news-show" data-i="${i}">Show me →</button></li>`).join('')}</ul></div>`,
    onClose: () => render(),
  });
}
on('news-open', openNews);
on('news-hide', () => { setSetting('newsSeen', latest); render(); });
on('news-show', (el) => {
  const i = STEPS.findIndex((s) => s.title === NEWS[+el.dataset.i].step);
  closeSheet();
  openTour(Math.max(0, i));
});

let sheet = null;
function html(i) {
  const s = STEPS[i];
  const last = i === STEPS.length - 1;
  return `
    <div class="sheet-top"><div class="sheet-head"><h3>How Setlist works</h3><button class="btn sm" data-a="tour-close">${last ? 'Done' : 'Close'}</button></div></div>
    <div class="sheet-scroll tour-body">
      <div class="t-art" aria-hidden="true">${s.art()}</div>
      <div class="t-text"><small>Step ${i + 1} of ${STEPS.length}</small><h2>${s.title}</h2>${s.body.map((p) => `<p>${p}</p>`).join('')}
        ${s.go ? `<button class="link" data-a="tour-go">${s.go.label} →</button>` : ''}</div>
    </div>
    <div class="tour-nav">
      <button class="btn" data-a="tour-step" data-d="-1"${i === 0 ? ' disabled' : ''}>Back</button>
      <div class="t-dots" role="img" aria-label="Step ${i + 1} of ${STEPS.length}">${STEPS.map((_, j) => `<i${j === i ? ' class="on"' : ''}></i>`).join('')}</div>
      <button class="btn primary" data-a="${last ? 'tour-close' : 'tour-step'}" data-d="1">${last ? 'Done' : 'Next'}</button>
    </div>`;
}

export function openTour(at = 0) {
  ui.tour = at;
  if (!ui.tourSeenSet) { setSetting('tourSeen', true); ui.tourSeenSet = true; }
  if (!state.settings.newsSeen) setSetting('newsSeen', latest); // someone taking the tour has nothing to catch up on
  sheet = openSheet({ cls: 'tall tour', html: html(at), onClose: () => { sheet = null; render(); } });
  // swipe left / right to move between steps
  let x0 = null;
  sheet.body.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  sheet.body.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 60) step(dx < 0 ? 1 : -1);
  }, { passive: true });
}
function step(d) {
  if (!sheet) return;
  const i = Math.max(0, Math.min(STEPS.length - 1, ui.tour + d));
  if (i === ui.tour) return;
  ui.tour = i;
  sheet.set(html(i));
}
on('tour', () => openTour());
on('tour-step', (el) => step(+el.dataset.d));
on('tour-close', () => closeSheet(sheet));
on('tour-go', () => {
  const g = STEPS[ui.tour].go;
  closeSheet(sheet);
  if (g.lib) ui.lib = g.lib;
  go(g.tab);
});
on('tour-skip', () => { setSetting('tourSeen', true); if (!state.settings.newsSeen) setSetting('newsSeen', latest); render(); });
on('news-all', () => { closeSheet(); openNews(); });
document.addEventListener('keydown', (e) => { if (sheet && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) step(e.key === 'ArrowRight' ? 1 : -1); });
