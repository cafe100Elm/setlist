// Guided sessions: the app counts down each timed hold in a workout and moves
// on by itself, so a stretching routine can be followed without touching the
// phone. Each hold it completes is ticked in the workout exactly as if the
// person had tapped ✓, so the session saves like any other workout.
//
// Two ways in:
//   • a ready-made stretch routine (Library, Home): the list opens first, and
//     the workout is only created when Start is tapped;
//   • a workout already in progress: "Guide me" runs every timed hold not yet
//     ticked, and "▶ Timer" on one exercise runs just that exercise.
import { state, saveWorkout, activeWorkout, getEx, exOf } from './store.js';
import { ui, on, openSheet, closeSheet, render, go, toast, icons, chime, say, hush, canSay, primeAudio, syncWake, setSetting } from './core.js';
import { STRETCH } from './lib.js';
import { esc, clock, plural } from './util.js';
import { startWorkout, resumeWorkout, ghosts, isHold } from './workout.js';
import { finishWorkout } from './log.js';

const GAP = 5; // seconds to get into position before each hold
const STEP = 15, MIN = 15, MAX = 600; // − / + on the list
const R = 54, C = 2 * Math.PI * R; // the countdown ring

// Seconds a list of holds takes when guided (the holds plus the get-ready gaps)
export const guidedSec = (exercises) => exercises.reduce((a, e) => a + e.sets.reduce((b, s) => b + (s.t || 30) + GAP, 0), 0);
export const guidedMin = (exercises) => Math.max(1, Math.round(guidedSec(exercises) / 60));

let G = null;
// G = { w, draft, title, q: [{ ei, si }], i, phase, end, total, left, half, sheet, timer, only, did, dirty }
//   phase: list (before Start) · ready (get into position) · hold · done
//   left: milliseconds remaining while paused, else null

const item = (k = G.i) => {
  const q = G.q[k];
  if (!q) return null;
  const we = G.w.exercises[q.ei];
  return { we, s: we.sets[q.si], ex: getEx(we.exId) || exOf(we), si: q.si };
};
let filled = false; // queueOf put a time into a set that had none
const queueOf = (w, only) => {
  const q = [];
  filled = false;
  w.exercises.forEach((we, ei) => {
    if ((only != null && ei !== only) || !isHold(we)) return;
    const g = w.id ? ghosts(w, we) : [];
    we.sets.forEach((s, si) => {
      if (s.done) return;
      if (!s.t) { s.t = (g[si] && g[si].t) || 30; filled = true; } // nothing planned: last time's hold, else half a minute
      q.push({ ei, si });
    });
  });
  return q;
};
const totalSec = () => G.q.reduce((a, q) => a + G.w.exercises[q.ei].sets[q.si].t + GAP, 0);
const label = (it) => it.ex.name + (it.we.sets.length > 1 ? ` · ${it.si + 1} of ${it.we.sets.length}` : '');

// ── Drawing ──
function listHtml() {
  const n = G.q.length;
  return `
    <div class="sheet-top"><div class="sheet-head"><h3>${esc(G.title)}</h3><button class="btn sm" data-a="guide-close">Close</button></div>
      <p class="g-sum"><b>${plural(n, 'hold')} · about ${Math.max(1, Math.round(totalSec() / 60))} min</b><span>Tap Start and put the phone down. It counts each one down, tells you when to switch sides, and moves on by itself.</span></p></div>
    <div class="sheet-scroll g-list">
      ${G.q.map((q, k) => { const it = item(k); return `<div class="g-row">
        <span class="g-n">${k + 1}</span>
        <span class="g-name"><b>${esc(label(it))}</b>${it.ex.sides ? `<small>${icons.sides}Both sides, ${clock(it.s.t / 2)} each</small>` : it.ex.cue ? `<small>${esc(it.ex.cue)}</small>` : ''}</span>
        <span class="stepper g-step"><button data-a="guide-time" data-k="${k}" data-d="-1" aria-label="Less time for ${esc(it.ex.name)}"${it.s.t <= MIN ? ' disabled' : ''}>−</button><span>${clock(it.s.t)}</span><button data-a="guide-time" data-k="${k}" data-d="1" aria-label="More time for ${esc(it.ex.name)}"${it.s.t >= MAX ? ' disabled' : ''}>+</button></span>
      </div>`; }).join('')}
    </div>
    <div class="g-foot"><button class="btn primary big" data-a="guide-start">${icons.play}Start</button></div>`;
}

const voiceOn = () => state.settings.sound && state.settings.voice !== false;
function runHtml() {
  const it = item(), next = item(G.i + 1);
  const ready = G.phase === 'ready';
  const paused = G.left != null;
  return `
    <div class="g-top">
      <button class="btn sm" data-a="guide-close">Stop</button>
      <span class="g-count">${G.i + 1} of ${G.q.length}</span>
      ${canSay() ? `<button class="icon-btn" data-a="guide-voice" aria-pressed="${voiceOn()}" aria-label="${voiceOn() ? 'Voice is on. Tap to turn it off' : 'Voice is off. Tap to turn it on'}">${voiceOn() ? icons.voice : icons.voiceOff}</button>` : '<span class="g-sp"></span>'}
    </div>
    <div class="g-bar" aria-hidden="true">${G.q.map((q, k) => `<i class="${k === G.i ? 'now' : G.w.exercises[q.ei].sets[q.si].done ? 'on' : ''}"></i>`).join('')}</div>
    <div class="g-main${ready ? ' ready' : ''}${paused ? ' paused' : ''}">
      <div class="g-phase" id="g-phase">${paused ? 'Paused' : ready ? 'Get ready' : 'Hold'}</div>
      <div class="g-ring">
        <svg viewBox="0 0 120 120" aria-hidden="true"><circle class="g-track" cx="60" cy="60" r="${R}"/><circle class="g-arc" id="g-arc" cx="60" cy="60" r="${R}" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="0" transform="rotate(-90 60 60)"/></svg>
        <b id="g-left" role="timer"></b>
      </div>
      <h2 class="g-title">${esc(label(it))}</h2>
      ${it.ex.cue ? `<p class="g-cue">${esc(it.ex.cue)}</p>` : ''}
      <div class="g-side" id="g-side"${it.ex.sides ? '' : ' hidden'}></div>
    </div>
    <div class="g-ctl">
      <button class="icon-btn g-b" data-a="guide-prev" aria-label="Back to the one before"${G.i === 0 ? ' disabled' : ''}>${icons.prev}</button>
      <button class="g-play" data-a="guide-pause" aria-label="${paused ? 'Carry on' : 'Pause'}">${paused ? icons.play : icons.pause}</button>
      <button class="icon-btn g-b" data-a="guide-skip" aria-label="Skip this one">${icons.next}</button>
    </div>
    <div class="g-more"><button class="link" data-a="guide-add"${ready ? ' disabled' : ''}>+ 15 seconds</button></div>
    <div class="g-next">${next ? `<small>Next</small><b>${esc(label(next))}</b><span>${clock(next.s.t)}</span>` : '<small>Next</small><b>That is the last one</b>'}</div>`;
}

function doneHtml() {
  const all = G.did.n === G.q.length;
  const more = !G.only && G.w.exercises.some((we) => we.sets.some((s) => !s.done));
  return `
    <div class="g-done">
      <div class="done-ic">${icons.check}</div>
      <h2>${all ? 'Session complete' : 'That is the end of the list'}</h2>
      <div class="figs"><div><b>${G.did.n}</b><span>${G.did.n === 1 ? 'Hold' : 'Holds'} done</span></div><div><b>${clock(G.did.sec)}</b><span>Time held</span></div></div>
      ${more ? `<p class="muted">${all ? 'There is more in this workout that the timer does not run (anything logged by weight, reps or distance).' : 'The ones you skipped are still open in the workout.'}</p>` : ''}
      <div class="stack"><button class="btn primary big" data-a="guide-finish">Finish and save</button><button class="btn big" data-a="guide-close">${more ? 'Back to the workout' : 'Keep the workout open'}</button></div>
    </div>`;
}

function draw() {
  if (!G) return;
  G.sheet.set(G.phase === 'list' ? listHtml() : G.phase === 'done' ? doneHtml() : runHtml());
  G.sheet.body.dataset.phase = G.phase;
  paint();
}

// The parts that change every moment: the number, the ring, the side
function paint() {
  if (!G || (G.phase !== 'ready' && G.phase !== 'hold')) return;
  const ms = G.left != null ? G.left : G.end - Date.now();
  const left = Math.max(0, ms / 1000);
  const num = document.getElementById('g-left'), arc = document.getElementById('g-arc'), side = document.getElementById('g-side');
  if (!num) return;
  const txt = G.phase === 'ready' ? String(Math.ceil(left)) : clock(Math.ceil(left));
  if (num.textContent !== txt) num.textContent = txt;
  arc.style.strokeDashoffset = (C * (1 - Math.min(1, left / G.total))).toFixed(1);
  if (side && !side.hidden) {
    const it = item();
    const t = G.phase === 'ready' ? `First side, then switch at ${clock(it.s.t / 2)}` : G.half ? 'Second side' : `First side · switch at ${clock(Math.ceil(G.total / 2))}`;
    if (side.textContent !== t) { side.textContent = t; side.classList.toggle('two', G.phase === 'hold' && G.half); }
  }
}

// ── Running ──
function enter(phase) {
  const it = item();
  G.phase = phase;
  G.left = null;
  G.half = false;
  G.lastTick = 0;
  G.total = phase === 'ready' ? GAP : it.s.t;
  G.end = Date.now() + G.total * 1000;
  if (phase === 'ready') say(it.ex.name + (it.ex.sides ? '. Both sides.' : '.'));
  else chime('go');
  draw();
}

function finishHold() {
  const it = item();
  it.s.t = Math.round(G.total); // what was actually held, including any + 15 seconds
  it.s.done = true;
  delete it.s.sure;
  saveWorkout(G.w);
  G.did.n++; G.did.sec += it.s.t;
  advance(1);
}

function advance(d) {
  const k = G.i + d;
  if (k < 0) return;
  if (k >= G.q.length) return allDone();
  G.i = k;
  enter('ready');
}

function allDone() {
  chime('end');
  if (G.only) { // one exercise's timer: straight back to the workout
    const n = G.did.n, name = item(G.q.length - 1).ex.name;
    closeSheet(G.sheet);
    if (n) toast(`${name}: ${plural(n, 'hold')} ticked`);
    return;
  }
  say(G.did.n === G.q.length ? 'All done. Nice work.' : 'That is the end of the list.');
  G.phase = 'done';
  ui.guiding = false;
  syncWake();
  draw();
}

function tick() {
  if (!G || G.left != null || (G.phase !== 'ready' && G.phase !== 'hold')) return;
  const left = (G.end - Date.now()) / 1000;
  if (left <= 0) { if (G.phase === 'ready') enter('hold'); else finishHold(); return; }
  if (G.phase === 'hold') {
    const it = item();
    if (it.ex.sides && !G.half && left <= G.total / 2) { G.half = true; chime('switch'); say('Switch sides.'); }
    // a quiet tick on each of the last three seconds
    const sec = Math.ceil(left);
    if (sec <= 3 && sec !== G.lastTick) { G.lastTick = sec; chime('tick'); }
  }
  paint();
}

function pause(on) {
  if (!G || (G.phase !== 'ready' && G.phase !== 'hold')) return;
  if (on && G.left == null) { G.left = Math.max(0, G.end - Date.now()); hush(); } else if (!on && G.left != null) { G.end = Date.now() + G.left; G.left = null; primeAudio(); }
  draw();
}

function begin() {
  if (G.draft) {
    // only now does the routine become a workout
    const w = startWorkout({ title: G.title, from: G.w });
    if (!w) { closeSheet(G.sheet); return; }
    G.w = w; G.draft = false; G.dirty = false;
    G.q = queueOf(w, null);
  } else if (G.dirty) { saveWorkout(G.w); G.dirty = false; }
  if (!G.q.length) { closeSheet(G.sheet); return; }
  primeAudio();
  ui.guiding = true;
  syncWake();
  G.i = 0;
  G.timer = setInterval(tick, 200);
  enter('ready');
}

function open({ w, draft = false, title, only = null }) {
  if (G) return;
  const q = queueOf(w, only);
  if (!q.length) { toast('Nothing left here for the timer to run'); return; }
  G = { w, draft, title: title || w.title, q, i: 0, phase: 'list', left: null, only: only != null, did: { n: 0, sec: 0 }, dirty: filled };
  G.sheet = openSheet({ cls: 'tall guide', html: '', onClose: closed, lock: true });
  if (G.only) begin(); else draw();
}

function closed() {
  if (!G) return;
  clearInterval(G.timer);
  hush();
  if (G.dirty && !G.draft) saveWorkout(G.w);
  const ran = G.phase === 'ready' || G.phase === 'hold';
  const n = G.did.n, only = G.only;
  G = null;
  ui.guiding = false;
  syncWake();
  render();
  if (ran && !only) toast(n ? `Stopped. ${plural(n, 'hold')} ticked so far.` : 'Stopped. Nothing was ticked.');
}

// A ready-made stretch routine: show the list first; the workout starts with Start
export function openStretch(id) {
  const tpl = STRETCH.find((t) => t.id === id);
  if (!tpl) return;
  const act = activeWorkout();
  if (act) { ui.openId = act.id; go('log'); toast('Finish your workout in progress first'); return; }
  open({ draft: true, title: tpl.name, w: { title: tpl.name, exercises: tpl.exercises.map((e) => ({ exId: e.exId, name: getEx(e.exId).name, sets: e.sets.map((s) => ({ ...s })) })) } });
}

on('sx-open', (el) => { if (ui.tab === 'library') ui.sxOpen = true; openStretch(el.dataset.id); });
on('sx-all', () => { ui.lib = 'routines'; ui.sxOpen = true; go('library'); const g = document.getElementById('sx-group'); if (g) g.scrollIntoView({ block: 'start' }); });
// From a workout in progress: every hold left, or (data-ei) one exercise's holds
on('guide-open', (el) => {
  const w = activeWorkout();
  if (!w) return;
  open({ w, only: el.dataset.ei != null ? +el.dataset.ei : null });
});
on('guide-time', (el) => {
  const it = item(+el.dataset.k);
  it.s.t = Math.max(MIN, Math.min(MAX, it.s.t + +el.dataset.d * STEP));
  G.dirty = true;
  const sc = G.sheet.body.querySelector('.g-list'), y = sc ? sc.scrollTop : 0;
  draw();
  const sc2 = G.sheet.body.querySelector('.g-list');
  if (sc2) sc2.scrollTop = y;
});
on('guide-start', () => { if (resumeWorkout(activeWorkout())) render(); begin(); });
on('guide-pause', () => pause(G.left == null));
on('guide-skip', () => advance(1));
on('guide-prev', () => {
  if (G.i === 0) return;
  const it = item(G.i - 1);
  if (it.s.done) { // going back to redo one: untick it so it isn't counted twice
    it.s.done = false;
    G.did.n = Math.max(0, G.did.n - 1); G.did.sec = Math.max(0, G.did.sec - it.s.t);
    saveWorkout(G.w);
  }
  advance(-1);
});
on('guide-add', () => { if (G.phase !== 'hold') return; G.total += 15; if (G.left != null) G.left += 15000; else G.end += 15000; paint(); });
on('guide-voice', () => {
  const next = !voiceOn();
  if (next && !state.settings.sound) setSetting('sound', true);
  setSetting('voice', next);
  if (!next) hush(); else { primeAudio(); say('Voice on.'); }
  draw();
});
on('guide-close', () => closeSheet(G && G.sheet));
on('guide-finish', () => { closeSheet(G && G.sheet); finishWorkout(); });

// Leaving the app mid-hold pauses it: nothing is ticked that wasn't done
document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') pause(true); });
