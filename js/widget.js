// Weekly totals for a home-screen widget.
//
// A widget can't sign in, so the app's owner keeps one small public document,
// widgetStats/main, that anyone can read. It holds weekly totals and nothing
// else: no workout names, exercises, notes, friends or ids.
//
// Only the owner's account ever writes it (`widgetOwner` in firebase-config.js, and
// the database rules hold the same fingerprint of its id). For everyone else this file does nothing.
//
// It is written once each time the app opens, then again when a finished workout is
// added, edited or deleted, and only while sync is fully caught up, so a device that
// is behind can't put up old totals. Nothing is written while a workout is in
// progress (apart from that first write), so it doesn't follow a workout set by set.
import cfg from './firebase-config.js';
import { state, exOf, onLocalChange, activeWorkout } from './store.js';
import { syncUser, syncInfo, onSyncStatus, onSyncData } from './sync.js';
import * as cloud from './cloud.js';
import { wVol, wSets } from './stats.js';
import { dayKey, startOfWeek, addDays } from './util.js';

const PATH = 'widgetStats/main';
const WEEKS = 8; // this week and the seven before it

// The totals, without the time they were worked out. Weeks start on Monday, by this device's clock.
export function widgetStats(now = Date.now()) {
  const monday = startOfWeek(now);
  const weeks = [];
  for (let i = WEEKS - 1; i >= 0; i--) weeks.push({ start: dayKey(addDays(monday, -7 * i)), volume: 0, workouts: 0 });
  const byStart = new Map(weeks.map((x) => [x.start, x]));
  const none = () => [0, 0, 0, 0, 0, 0, 0];
  // cardio and yoga are minutes, from the time logged on each finished set
  const thisWeek = { volume: 0, sets: 0, workouts: 0, cardio: 0, yoga: 0, byDay: none(), workoutsByDay: none(), cardioByDay: none(), yogaByDay: none() };
  for (const w of state.workouts) {
    const start = dayKey(startOfWeek(w.start));
    const week = byStart.get(start);
    const sets = week ? wSets(w) : 0;
    if (!sets) continue;
    const vol = wVol(w);
    week.volume += vol;
    week.workouts++;
    if (start !== dayKey(monday)) continue;
    thisWeek.volume += vol;
    thisWeek.sets += sets;
    thisWeek.workouts++;
    const day = (new Date(w.start).getDay() + 6) % 7;
    thisWeek.byDay[day] += vol;
    thisWeek.workoutsByDay[day]++;
    for (const we of w.exercises) {
      const cat = exOf(we).cat, list = cat === 'c' ? thisWeek.cardioByDay : cat === 'y' ? thisWeek.yogaByDay : null;
      if (list) for (const s of we.sets) if (s.done && s.t) list[day] += s.t; // seconds
    }
  }
  for (const x of weeks) x.volume = Math.round(x.volume);
  thisWeek.volume = Math.round(thisWeek.volume);
  thisWeek.byDay = thisWeek.byDay.map(Math.round);
  for (const k of ['cardio', 'yoga']) {
    const list = thisWeek[k + 'ByDay'];
    thisWeek[k] = Math.round(list.reduce((a, b) => a + b, 0) / 60);
    thisWeek[k + 'ByDay'] = list.map((sec) => (sec ? Math.max(1, Math.round(sec / 60)) : 0));
  }
  return { unit: 'lb', thisWeek, weeks };
}

// "2026-12-20T22:30:00-05:00": local time with its offset from UTC
export function localIso(ts = Date.now()) {
  const d = new Date(ts), off = -d.getTimezoneOffset(), a = Math.abs(off);
  const p = (n) => String(n).padStart(2, '0');
  return `${dayKey(ts)}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${off < 0 ? '-' : '+'}${p(Math.floor(a / 60))}:${p(a % 60)}`;
}

let sent = ''; // what was last written since the app opened ('' = nothing yet)
let timer = 0, busy = false, refused = false;
// Is the signed-in account the owner's? Worked out once per account.
let checked = { uid: '', yes: false };
async function isOwner() {
  const u = syncUser();
  if (!u) return false;
  if (checked.uid !== u.uid) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(u.uid)));
    checked = { uid: u.uid, yes: btoa(String.fromCharCode(...hash)) === cfg.widgetOwner };
  }
  const now = syncUser(); // they may have signed out meanwhile
  return checked.yes && !!now && now.uid === checked.uid;
}

function queue(ms = 800) {
  const u = syncUser();
  if (refused || !u || (checked.uid === u.uid && !checked.yes)) return;
  clearTimeout(timer);
  timer = setTimeout(publish, ms);
}
async function publish() {
  clearTimeout(timer); timer = 0;
  if (busy || refused || !(await isOwner()) || busy || syncInfo().phase !== 'live' || navigator.onLine === false) return;
  if (sent && activeWorkout()) return;
  const stats = widgetStats();
  const text = JSON.stringify(stats);
  if (text === sent) return;
  busy = true;
  try {
    await cloud.put(PATH, { payload: JSON.stringify({ updatedAt: localIso(), ...stats }) });
    sent = text;
  } catch (e) {
    console.warn('Widget: updating the totals failed', e);
    if (e && e.code === 'permission-denied') refused = true; // asking again won't help until the app is reopened
    else setTimeout(queue, 30000);
  }
  busy = false;
  if (!refused && sent && JSON.stringify(widgetStats()) !== sent) queue(); // something changed while it was being sent
}

export function initWidget() {
  if (!cloud.configured() || !cfg.widgetOwner) return;
  onSyncStatus(() => { if (!timer) queue(); }); // signed in, caught up, or back online
  onSyncData(() => queue()); // another device's workout arrived
  onLocalChange((list) => { if (list === 'workouts') queue(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') queue(); // a new week may have begun
    else if (timer) publish(); // leaving right after Finish: don't wait
  });
}
