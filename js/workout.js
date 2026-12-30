// The rules for building and changing a workout (no screen code here).
import { state, uid, saveWorkout, activeWorkout, getEx, exOf, saveRoutine } from './store.js';
import { ui, go, toast, primeAudio, syncWake } from './core.js';
import { TYPES, FIELDS } from './lib.js';
import { prevSession, sessions } from './stats.js';
import { fmtDate, num, clock } from './util.js';

const KEYS = ['w', 'r', 't', 'd'];
export const blank = () => ({ w: null, r: null, t: null, d: null, done: false });
export const typeKeys = (ex) => (TYPES[ex.type] || TYPES.wr).fields.map((f) => FIELDS[f].key);

// A hold a guided session can count down (js/guide.js): a timed-hold exercise
export const isHold = (we) => (getEx(we.exId) || exOf(we)).type === 't';
export function holdsLeft(w) {
  let n = 0;
  for (const we of w.exercises) if (isHold(we)) n += we.sets.filter((s) => !s.done).length;
  return n;
}

// Sets for an exercise that was just added: mirror last time if there is one
function freshSets(ex, w) {
  const prev = prevSession(ex.id, w);
  if (prev) return prev.sets.map(blank);
  if (ex.type === 'wr' || ex.type === 'r') return [0, 1, 2].map(() => ({ ...blank(), r: 10 }));
  if (ex.type === 't') return [{ ...blank(), t: 60 }];
  return [blank()];
}

// A workout being logged after the fact: it has a fixed length (w.len, ms) instead of a running clock.
// Finish saves it as start + len. No rest timer, no stopwatch, nothing published as "working out now".
export const isPast = (w) => !!w && !w.end && w.len != null;
export function startPast({ title, start, len }) {
  if (activeWorkout()) { ui.openId = activeWorkout().id; go('log'); toast('Finish your workout in progress first'); return null; }
  const w = { id: uid(), title: (title || '').trim() || `Workout — ${fmtDate(start)}`, notes: '', start, end: null, len, exercises: [] };
  saveWorkout(w);
  ui.openId = w.id;
  go('log');
  return w;
}

// Pause: the workout clock, the rest timer and a running cardio timer all stop. Saved with the workout,
// so it stays paused with the app closed and on a synced device. w.idle is kept after finishing, so
// reopening soon afterwards doesn't bring the pauses back. s.held = a cardio timer to start again on resume.
export function pauseWorkout(w) {
  if (!w || w.end || isPast(w) || w.pausedAt) return false;
  const now = Date.now();
  w.pausedAt = now;
  for (const we of w.exercises) for (const s of we.sets) if (s.run) { s.acc = Math.round((s.acc || 0) + (now - s.run) / 1000); delete s.run; s.held = true; }
  ui.rest = null;
  saveWorkout(w);
  syncWake();
  return true;
}
export function resumeWorkout(w) {
  if (!w || !w.pausedAt) return false;
  const now = Date.now();
  w.idle = (w.idle || 0) + Math.max(0, now - w.pausedAt);
  delete w.pausedAt;
  for (const we of w.exercises) for (const s of we.sets) if (s.held) { delete s.held; s.run = now; }
  saveWorkout(w);
  syncWake();
  return true;
}

export function startWorkout({ title, from } = {}) {
  const act = activeWorkout();
  if (act) {
    ui.openId = act.id;
    go('log');
    toast('Finish your workout in progress first');
    return null;
  }
  const now = Date.now();
  const w = { id: uid(), title: (title || '').trim() || `Workout — ${fmtDate(now)}`, notes: '', start: now, end: null, exercises: [] };
  if (from) {
    for (const re of from.exercises) {
      const ex = getEx(re.exId);
      if (!ex) continue;
      const hasHistory = sessions(ex.id).length > 0;
      const sets = (re.sets && re.sets.length ? re.sets : [{}]).map((t) => ({
        // With history, leave the weight blank so last time's weight shows as the greyed suggestion
        w: hasHistory ? null : t.w ?? null, r: t.r ?? null, t: t.t ?? null, d: t.d ?? null, done: false,
      }));
      w.exercises.push({ exId: ex.id, name: ex.name, sets });
    }
  }
  saveWorkout(w);
  ui.openId = w.id;
  primeAudio();
  go('log');
  return w;
}

export function addExercise(w, exId) {
  const ex = getEx(exId);
  if (!ex) return;
  w.exercises.push({ exId: ex.id, name: ex.name, sets: freshSets(ex, w) });
  saveWorkout(w);
}

// The greyed suggestion for every set: the same set number last time, else
// whatever the set above it holds.
export function ghosts(w, we) {
  const prev = prevSession(we.exId, w);
  const out = [];
  let above = {};
  we.sets.forEach((s, i) => {
    const p = prev && prev.sets[i];
    const g = {};
    for (const k of KEYS) g[k] = (p && p[k]) || above[k] || null;
    out.push(g);
    above = {};
    for (const k of KEYS) above[k] = s[k] ?? g[k];
  });
  return out;
}

// Records set this workout: heavier than anything logged before it
export function newRecords(w) {
  const out = [];
  for (const we of w.exercises) {
    let top = null;
    for (const s of we.sets) if (s.done && s.w && s.r && (!top || s.w > top.w)) top = s;
    if (!top) continue;
    let before = 0;
    for (const ses of sessions(we.exId)) if (ses.w.id !== w.id && ses.at < w.start) for (const x of ses.sets) if (x.w > before) before = x.w;
    if (before && top.w > before && !out.some((o) => o.exId === we.exId)) out.push({ exId: we.exId, name: (getEx(we.exId) || we).name, w: top.w, r: top.r, before });
  }
  return out;
}

export function routineFromWorkout(w, name) {
  const r = {
    id: uid(), name, desc: '', created: Date.now(),
    exercises: w.exercises.map((we) => {
      const done = we.sets.filter((s) => s.done);
      return { exId: we.exId, name: we.name, sets: (done.length ? done : we.sets).map((s) => ({ w: s.w ?? null, r: s.r ?? null, t: s.t ?? null, d: s.d ?? null })) };
    }),
  };
  saveRoutine(r);
  return r;
}

export function routineFromTemplate(tpl) {
  const existing = state.routines.find((r) => r.name === tpl.name);
  if (existing) return existing;
  const r = { id: uid(), name: tpl.name, desc: tpl.desc || '', created: Date.now(), exercises: tpl.exercises.map((e) => ({ exId: e.exId, name: getEx(e.exId).name, sets: e.sets.map((s) => ({ ...s })) })) };
  saveRoutine(r);
  return r;
}

// Numbers that look like a slip of the finger (1000 for 100, 200 reps for 20).
// Each finished set is compared with the person's own history on that exercise
// and with the other sets beside it. With nothing to compare, only a plain
// upper limit applies. Sets the person already confirmed (s.sure) are skipped.
//   → [{ ei, si, k, name, text, why }]
const median = (a) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.floor((b.length - 1) / 2)] : 0; };
export function oddNumbers(w) {
  const out = [];
  w.exercises.forEach((we, ei) => {
    const ex = getEx(we.exId) || we;
    const keys = typeKeys(ex);
    const hold = ex.type === 't'; // seconds; the other timed kinds are shown in minutes
    // x = how many times the previous most counts as out of line; gap = and by at least this much.
    // Cardio time and distance swing a lot from day to day (a 5-minute warm-up, a 30-minute
    // session), so they need a much bigger jump than weight or reps before anything is said.
    const CHECKS = {
      w: { fmt: (v) => `${num(v)} lb`, cap: 700, x: 2, gap: 40 },
      r: { fmt: (v) => `${num(v, 0)} reps`, cap: 100, x: 2, gap: 15 },
      t: { fmt: (v) => (hold ? clock(v) : `${num(v / 60, 0)} min`), cap: hold ? 1800 : 4 * 3600, x: hold ? 3 : 4, gap: hold ? 60 : 1800 },
      d: { fmt: (v) => `${num(v, 2)} mi`, cap: 60, x: 4, gap: 5 },
    };
    // only what came before this workout, so reopening an old one isn't judged by later progress
    const past = sessions(we.exId).filter((s) => s.w.id !== w.id && s.at < w.start);
    we.sets.forEach((s, si) => {
      if (!s.done || s.sure) return;
      for (const k of keys) {
        const c = CHECKS[k], v = s[k];
        if (!c || !v) continue;
        let most = 0;
        for (const p of past) for (const x of p.sets) if (x[k] > most) most = x[k];
        const beside = median(we.sets.filter((x, i) => i !== si && x.done && x[k]).map((x) => x[k]));
        let why = '';
        // with only a session or two to go on, "your most" isn't settled yet, so allow more room
        const x = past.length < 3 ? c.x * 1.5 : c.x;
        if (most && v > most * x && v - most >= c.gap) why = `your most before is ${c.fmt(most)}`;
        // no history to judge by: compare with the sets beside it instead
        else if (!most && beside && v >= beside * (c.x + 1) && v - beside >= c.gap) why = `your other sets here are around ${c.fmt(beside)}`;
        else if (!most && v > c.cap) why = 'that is a very large number';
        else if (k === 'w' && s.kind !== 'w' && past.length) {
          // a dropped zero: far below anything used lately (warm-ups aside)
          let low = Infinity;
          for (const p of past.slice(0, 3)) for (const x of p.sets) if (x.w && x.kind !== 'w' && x.w < low) low = x.w;
          if (low < Infinity && v * 5 <= low && low - v >= 30) why = `your lightest lately is ${c.fmt(low)}`;
        }
        if (why) out.push({ ei, si, k, name: ex.name, text: c.fmt(v), why });
      }
    });
  });
  return out;
}
