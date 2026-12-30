// The Workout tab: logging sets live, and reviewing a finished workout.
import { state, saveWorkout, deleteWorkout, activeWorkout, getWorkout, exOf } from './store.js';
import { ui, on, onChange, onSubmit, registerView, render, go, toast, confirmBox, promptBox, openPad, openSheet, closeSheet, startRest, primeAudio, badge, icons, tickHooks } from './core.js';
import { TYPES, FIELDS } from './lib.js';
import { lastNote, prevSession, exSummary, wVol, wSets, elapsedMs, clockMs, finishTimes } from './stats.js';
import { spark } from './charts.js';
import { esc, num, clock, mins, fmtDate, fmtTime, fmtSet, fmtSets, plural } from './util.js';
import { startWorkout, startPast, isPast, addExercise, ghosts, newRecords, routineFromWorkout, typeKeys, blank, oddNumbers, holdsLeft, pauseWorkout, resumeWorkout } from './workout.js';
import { openPicker } from './exercises.js';
import { shareText, shareImage, workoutText } from './share.js';
import { coach, etaText } from './coach.js';
import { aiLogButtons } from './ai.js';

const current = () => getWorkout(ui.openId) || activeWorkout();
// Rep targets a routine already put into the sets still to do
const plannedReps = (we) => we.sets.map((s) => (s.done ? null : s.r));
const eta = (w) => { const e = etaText(w); return `<div class="eta${e.over ? ' over' : ''}" id="eta">${esc(e.text)}</div>`; };
tickHooks.push(() => {
  const el = document.getElementById('eta');
  const w = el && activeWorkout();
  if (!w) return;
  const e = etaText(w);
  if (el.textContent !== e.text) { el.textContent = e.text; el.classList.toggle('over', e.over); }
});
// ── Cardio stopwatch: Start / Pause / Stop for anything logged in minutes (bike, walk, Matt) ──
// It runs on the set it will fill in: s.run = when the current stretch began (ms), s.acc = seconds
// already counted before a pause. Both are saved with the workout, so the clock keeps going if the
// app is closed, and shows on a synced device. Typing the minutes by hand always still works.
const isClockable = (ex) => (TYPES[ex.type] || TYPES.wr).fields.includes('m');
const runSec = (s) => (s.acc || 0) + (s.run ? (Date.now() - s.run) / 1000 : 0);
const clockSet = (we) => we.sets.findIndex((s) => s.run || s.acc || s.held);
function stopwatch(we, ei) {
  const si = clockSet(we);
  const s = si >= 0 ? we.sets[si] : null;
  if (!s) {
    const open = we.sets.findIndex((x) => !x.done);
    return `<div class="cw"><button class="btn sm cw-go" data-a="cw-start" data-ei="${ei}">${icons.play}Start timer</button><small>${open >= 0 ? `Times set ${open + 1}` : 'Adds a set'}, or tap the minutes to type them</small></div>`;
  }
  return `<div class="cw on${s.run ? ' running' : ''}" role="timer" aria-label="Timer for set ${si + 1}">
    <span class="cw-l"><b class="cw-t" data-cw="${ei}" data-run="${s.run || ''}" data-acc="${s.acc || 0}">${clock(runSec(s))}</b><small>Set ${si + 1}${s.run ? ' · running' : ' · paused'}</small></span>
    ${s.run ? `<button class="btn sm" data-a="cw-pause" data-ei="${ei}">${icons.pause}Pause</button>` : `<button class="btn sm" data-a="cw-start" data-ei="${ei}">${icons.play}Resume</button>`}
    <button class="btn sm primary" data-a="cw-stop" data-ei="${ei}">${icons.stop}Stop</button>
  </div>`;
}
tickHooks.push(() => {
  for (const el of document.querySelectorAll('[data-cw][data-run]')) {
    if (!el.dataset.run) continue;
    const t = clock(+el.dataset.acc + (Date.now() - +el.dataset.run) / 1000);
    if (el.textContent !== t) el.textContent = t;
  }
});
// Write the clock's time into its set (to the nearest 6 seconds, so minutes read 22.5, not 22.53)
function clockInto(s) {
  const sec = runSec(s);
  delete s.run; delete s.acc; delete s.held;
  if (sec < 1) return 0;
  s.t = Math.max(6, Math.round(sec / 6) * 6);
  delete s.sure;
  return s.t;
}
on('cw-start', (el) => {
  const { w, we } = ctx(el);
  if (resumeWorkout(w)) toast('Workout resumed');
  let si = clockSet(we);
  if (si < 0) si = we.sets.findIndex((x) => !x.done);
  if (si < 0) { we.sets.push(blank()); si = we.sets.length - 1; }
  const s = we.sets[si];
  if (!s.run) s.run = Date.now();
  saveWorkout(w); render();
});
on('cw-pause', (el) => {
  const { w, we } = ctx(el);
  const s = we.sets[clockSet(we)];
  if (!s || !s.run) return;
  s.acc = Math.round(runSec(s));
  delete s.run;
  saveWorkout(w); render();
});
on('cw-stop', (el) => {
  const { w, we, ex } = ctx(el);
  const si = clockSet(we);
  const s = we.sets[si];
  if (!s) return;
  const t = clockInto(s);
  if (!t) { saveWorkout(w); render(); return; }
  const minTxt = `${num(t / 60, 1)} min`;
  // Minutes only (Matt, a walk): that is the whole set, so tick it. Distance + minutes: leave the
  // distance to the person (last time's shows in grey, and ✓ takes it as it is).
  const more = typeKeys(ex).some((k) => k !== 't');
  if (!more) { s.done = true; resumeWorkout(w); startRest(state.settings.rest); }
  saveWorkout(w); render();
  toast(more ? `${minTxt} filled in. Check the distance, then tap ✓` : `${minTxt} logged`, 4000);
});
const KIND_LABEL = { w: 'W', d: 'D', f: 'F' };
const KIND_NAME = { w: 'Warm-up set', d: 'Drop set', f: 'Set to failure' };

function cell(ei, si, f, s, g, live, odd) {
  const def = FIELDS[f], sc = def.scale || 1;
  const v = s[def.key], gv = g[def.key];
  if (!live) return `<span class="cell ro">${v != null ? num(v / sc, 2) : '–'}</span>`;
  const txt = v != null ? num(v / sc, 2) : gv != null ? num(gv / sc, 2) : def.unit;
  const cls = v != null ? '' : gv != null ? ' ghost' : ' ph';
  const flag = odd && odd.has(`${ei}:${si}:${def.key}`); // looks like a typing slip
  return `<button class="cell${cls}${flag ? ' odd' : ''}" data-a="cell" data-ei="${ei}" data-si="${si}" data-f="${f}" aria-label="${def.label}, set ${si + 1}${v == null && gv != null ? ', suggested ' + txt : ''}${flag ? ', check this number' : ''}">${txt}</button>`;
}

function exCard(w, we, ei, live, odd) {
  const ex = exOf(we);
  const fields = (TYPES[ex.type] || TYPES.wr).fields;
  const prev = prevSession(we.exId, w);
  const old = we.note ? null : lastNote(we.exId, w); // one note at a time: this workout's, else the latest earlier one
  const sum = exSummary(we.exId);
  const g = live ? ghosts(w, we) : [];
  let hist = '';
  if (prev) {
    const bits = [`<span><b>Last</b> ${fmtDate(prev.at)}: ${esc(fmtSets(prev.sets))}</span>`];
    if (sum.best) bits.push(`<span><b>Best</b> ${num(sum.best.w)}${sum.best.r ? '×' + sum.best.r : ''} (${fmtDate(sum.best.at)})</span>`);
    else if (sum.longest) bits.push(`<span><b>Best</b> ${clock(sum.longest.t)} (${fmtDate(sum.longest.at)})</span>`);
    bits.push(`<span>${plural(sum.count, 'session')}</span>`);
    // The little bars: the heaviest weight in each of the last workouts, newest on the right.
    // The numbers after them (first → latest) are what make the picture readable.
    const lifted = sum.trend.filter(Boolean);
    let trend = '';
    if (lifted.length > 1) {
      const a = lifted[0], b = lifted[lifted.length - 1];
      trend = `<span class="trend"><small>Top weight, last ${sum.trend.length} workouts</small>${spark(sum.trend)}<small class="span">${a === b ? `${num(b)} lb` : `${num(a)} → ${num(b)} lb`}</small></span>`;
    }
    hist = `<button class="ex-hist" data-a="ex-detail" data-id="${esc(we.exId)}" aria-label="History for ${esc(ex.name)}">${bits.join('')}${trend}</button>`;
  }
  // Coach: what to aim for today, with one tap to put it into the sets
  let aim = '';
  if (live && we.sets.some((s) => !s.done)) {
    const c = coach(ex, w, plannedReps(we));
    if (c) {
      const inPlace = we.sets.every((s, i) => s.done || !c.sets[i] || ['w', 'r', 't'].every((k) => c.sets[i][k] == null || s[k] === c.sets[i][k]));
      aim = `<div class="coach"><div class="coach-t"><span><b>Aim</b> ${esc(c.text)}</span><small>${esc(c.note)}</small></div>${!c.changed ? '' : inPlace ? '<span class="saved">✓ Set</span>' : `<button class="btn sm" data-a="coach-use" data-ei="${ei}">Use</button>`}</div>`;
    }
  }
  const rows = we.sets.map((s, si) => {
    const p = prev && prev.sets[si];
    const kind = KIND_LABEL[s.kind];
    return `<div class="srow${s.done ? ' done' : ''}" style="--n:${fields.length}">
      ${live ? `<button class="snum${kind ? ' k' : ''}" data-a="set-kind" data-ei="${ei}" data-si="${si}" aria-label="Set ${si + 1}${kind ? ', ' + KIND_NAME[s.kind] : ''}. Tap to change set type">${kind || si + 1}</button>` : `<span class="snum${kind ? ' k' : ''}">${kind || si + 1}</span>`}
      <span class="sprev">${p ? esc(fmtSet(p)) : '–'}${si === 0 && prev && prev.sets.length !== we.sets.length ? `<small>${plural(prev.sets.length, 'set')} last time</small>` : ''}</span>
      ${fields.map((f) => cell(ei, si, f, s, g[si] || {}, live, odd)).join('')}
      ${live ? `<button class="chk" data-a="set-done" data-ei="${ei}" data-si="${si}" aria-pressed="${!!s.done}" aria-label="Set ${si + 1} complete">${icons.check}</button>` : `<span class="chk ro${s.done ? ' on' : ''}">${s.done ? icons.check : ''}</span>`}
    </div>`;
  }).join('');
  return `<section class="card ex" id="ex-${ei}">
    <div class="ex-head">
      <button class="ex-name" data-a="ex-detail" data-id="${esc(we.exId)}">${esc(ex.name)}</button>
      <span class="ex-acts">
        <button class="icon-btn sm${we.note ? ' on' : ''}" data-a="ex-note" data-ei="${ei}" aria-label="${we.note ? 'Edit the note' : 'Add a note'} for ${esc(ex.name)}" title="${we.note ? 'Edit note' : 'Add a note'}">${we.note ? icons.note : icons.noteAdd}</button>
        ${live ? `<button class="icon-btn sm" data-a="ex-menu" data-ei="${ei}" aria-label="Reorder or remove exercises" title="Reorder or remove">${icons.dots}</button>` : ''}
      </span>
    </div>
    <div class="ex-sub">${badge(ex.cat)}<span>${esc([ex.muscle, ex.equip].filter(Boolean).join(' · '))}</span></div>
    ${we.note ? `<button class="ex-note" data-a="ex-note" data-ei="${ei}" aria-label="Note for ${esc(ex.name)}. Tap to change"><b>Note</b><span>${esc(we.note)}</span></button>` : old ? `<button class="ex-note old" data-a="ex-note" data-ei="${ei}" aria-label="Last note for ${esc(ex.name)}, ${fmtDate(old.at)}: ${esc(old.note)}. Tap to add a new note"><b>${fmtDate(old.at)}</b><span>${esc(old.note)}</span></button>` : ''}
    ${hist}${aim}
    <div class="sets">
      <div class="srow shead" style="--n:${fields.length}"><span>SET</span><span>PREVIOUS</span>${fields.map((f) => `<span>${FIELDS[f].head}</span>`).join('')}<span>${live ? '✓' : ''}</span></div>
      ${rows}
    </div>
    ${live && !w.len && isClockable(ex) ? stopwatch(we, ei) : ''}
    ${live ? `<div class="row set-btns">${ex.type === 't' && !w.len && we.sets.some((s) => !s.done) ? `<button class="btn sm timer-btn" data-a="guide-open" data-ei="${ei}" aria-label="Count down ${esc(ex.name)} for me">${icons.play}Timer</button>` : ''}<button class="btn sm grow" data-a="set-add" data-ei="${ei}">+ Add set</button>${we.sets.length > 1 ? `<button class="btn sm" data-a="set-del" data-ei="${ei}">− Set</button>` : ''}</div>` : ''}
  </section>`;
}

registerView('log', () => {
  const w = current();
  if (w && !w.end && ui.reorder) return reorderView(w);
  ui.reorder = null;
  if (!w) {
    const last = state.workouts[0];
    return `<div class="empty-box"><div class="empty-ic">${icons.log}</div><h2>No workout open</h2><p>Start an empty workout and add exercises as you go, or begin from one of your routines.</p>
      <div class="stack"><button class="btn primary big" data-a="start-now">Start an empty workout</button><button class="btn big" data-a="go" data-tab="library" data-lib="routines">Choose a routine</button><button class="btn big" data-a="past-open">Log a past workout</button>${last ? `<button class="btn big" data-a="open-workout" data-id="${last.id}">Open my last workout</button>` : ''}</div></div>`;
  }
  const live = !w.end;
  const past = isPast(w), paused = live && !!w.pausedAt;
  const vol = wVol(w), sets = wSets(w);
  const meta = [live && !past ? `Started ${fmtTime(w.start)}` : `${fmtDate(w.start, { weekday: true })} · ${fmtTime(w.start)}`];
  meta.push(past ? mins(elapsedMs(w)) : live ? `<span class="elapsed">${paused ? 'Paused at' : 'Elapsed'} <b id="elapsed">${clock(elapsedMs(w) / 1000)}</b></span>` : mins(w.end - w.start));
  meta.push(plural(sets, 'set'));
  if (vol) meta.push(`${num(vol, 0)} lb`);
  // Mostly timed holds (a stretching or yoga session): offer to count them down
  let guide = '';
  if (live && !past) {
    const holds = holdsLeft(w), open = w.exercises.reduce((n, e) => n + e.sets.filter((s) => !s.done).length, 0);
    if (holds >= 2 && holds * 2 >= open) guide = `<button class="btn big guide-me" data-a="guide-open">${icons.play}Guide me through ${holds === open ? 'it' : `the ${holds} holds`}</button>`;
  }
  let h = `<section class="whead">
    <input class="wtitle" value="${esc(w.title)}" data-c="w-title" aria-label="Workout name" autocomplete="off" enterkeyhint="done">
    <div class="wmeta">${meta.map((m) => `<span>${m}</span>`).join('')}</div>
    ${past ? `<p class="past-note">Logging a past workout. Add what you did, tick each set, then save it. <button class="link" data-a="past-edit">Change day or time</button></p>` : live ? eta(w) : ''}
    ${live
    ? `${paused ? `<p class="past-note" role="status">Paused since ${fmtTime(w.pausedAt)}. This time won't count.</p>` : ''}<div class="row w-acts">${paused ? `<button class="btn primary grow" data-a="w-resume">${icons.play}Resume</button><button class="btn" data-a="w-finish">Finish</button>` : `<button class="btn primary grow" data-a="w-finish">${past ? 'Save to History' : 'Finish workout'}</button>${past ? '' : `<button class="btn" data-a="w-pause">${icons.pause}Pause</button>`}`}<button class="btn danger-text" data-a="w-discard">Discard</button></div>${guide}`
    : `<div class="row acts"><button class="btn" data-a="w-share">${icons.share}Share</button><button class="btn" data-a="w-repeat">Repeat</button><button class="btn" data-a="w-routine">Save routine</button><button class="btn" data-a="w-reopen">Reopen</button></div>`}
  </section>`;
  if (live && !past && !paused) {
    h += `<div class="restrow"><span class="lbl">REST</span>${[60, 90, 120, 180].map((s) => `<button class="pill" data-a="rest" data-sec="${s}">${clock(s)}</button>`).join('')}</div>`;
  }
  if (live) {
    if (w.exercises.length) h += `<p class="hint">Tap a number to change it. Grey numbers are from last time: leave them and tap ✓ to log the same again.</p>`;
  } else {
    h += `<p class="hint">This workout is saved in History. Reopen it to add or change sets.</p>`;
  }
  const odd = live ? new Set(oddNumbers(w).map((o) => `${o.ei}:${o.si}:${o.k}`)) : null;
  h += w.exercises.map((we, ei) => exCard(w, we, ei, live, odd)).join('');
  if (live) {
    h += `<button class="btn big add-ex" data-a="ex-add">${icons.plus}Add exercise</button>${aiLogButtons()}`;
    if (!w.exercises.length) h += `<p class="hint center">No exercises yet. Add your first one: machines, free weights, bodyweight, cardio or yoga.</p>`;
  }
  h += `<label class="fld notes"><span>Workout notes</span><textarea rows="2" data-c="w-notes" placeholder="How did the whole workout go?">${esc(w.notes || '')}</textarea></label>`;
  if (live && w.exercises.length) h += `<button class="link block" data-a="w-routine">Save these exercises as a routine</button>`;
  if (!live) h += `<button class="btn danger-text center-btn" data-a="w-delete">Delete this workout</button>`;
  return h;
});

const ctx = (el) => {
  const w = current();
  const we = w.exercises[+el.dataset.ei];
  return { w, we, s: we && el.dataset.si != null ? we.sets[+el.dataset.si] : null, ex: we && exOf(we) };
};

onChange('w-title', (el) => { const w = current(); const v = el.value.trim(); if (!w) return; if (!v) { el.value = w.title; return; } w.title = v; saveWorkout(w); });
onChange('w-notes', (el) => { const w = current(); if (w) { w.notes = el.value.trim(); saveWorkout(w); } });

on('open-workout', (el) => { ui.openId = el.dataset.id; go('log'); });
on('start-now', () => startWorkout({}));

on('cell', (el) => {
  const { w, we, s, ex } = ctx(el);
  const f = el.dataset.f, def = FIELDS[f], sc = def.scale || 1;
  const si = +el.dataset.si;
  const g = ghosts(w, we)[si][def.key];
  const start = s[def.key] ?? g;
  // For minutes, offer the time since this workout began as a one-tap answer
  const extra = [];
  const since = Math.round(clockMs(w) / 60000);
  if (f === 'm' && since >= 1 && !isPast(w)) extra.push({ label: `Time since I started${w.idle || w.pausedAt ? ', less pauses' : ''}: ${since} min`, v: since });
  openPad({
    title: `${ex.name} · Set ${si + 1}`, field: f, extra, value: start == null ? null : start / sc,
    onDone: (v) => { s[def.key] = v == null ? null : Math.round(v * sc * 100) / 100; delete s.sure; saveWorkout(w); render(); },
  });
});

on('set-done', (el) => {
  const { w, we, s, ex } = ctx(el);
  if (s.done) { s.done = false; saveWorkout(w); render(); return; }
  const g = ghosts(w, we)[+el.dataset.si];
  const keys = typeKeys(ex);
  for (const k of keys) if (s[k] == null && g[k] != null) s[k] = g[k];
  if (keys.every((k) => s[k] == null)) { toast('Enter a number for this set first'); el.parentElement.querySelector('.cell').click(); return; }
  s.done = true;
  saveWorkout(w);
  if (resumeWorkout(w)) toast('Workout resumed'); // back at it: the clock should be too
  primeAudio();
  if (!isPast(w)) startRest(ex.cat === 'y' ? state.settings.restYoga : state.settings.rest);
  render();
  // a number far out of line with the usual is outlined, with a heads-up
  const o = oddNumbers(w).find((x) => x.ei === +el.dataset.ei && x.si === +el.dataset.si);
  if (o) toast(`${o.text}? ${o.why[0].toUpperCase() + o.why.slice(1)}. Tap the number to fix it.`, 5000);
});

on('set-kind', (el) => {
  const { w, s } = ctx(el);
  const order = [undefined, 'w', 'd', 'f'];
  const next = order[(order.indexOf(s.kind) + 1) % order.length];
  if (next) s.kind = next; else delete s.kind;
  saveWorkout(w); render();
  toast(next ? KIND_NAME[next] : 'Normal set');
});
on('coach-use', (el) => {
  const { w, we, ex } = ctx(el);
  const c = coach(ex, w, plannedReps(we));
  if (!c) return;
  we.sets.forEach((s, i) => {
    const t = c.sets[i];
    if (!t || s.done) return;
    for (const k of ['w', 'r', 't']) if (t[k] != null) s[k] = t[k];
  });
  saveWorkout(w); render();
  toast('Targets are in your sets. Tap ✓ as you finish each one.');
});
on('set-add', (el) => { const { w, we } = ctx(el); we.sets.push(blank()); saveWorkout(w); render(); });
on('set-del', (el) => { const { w, we } = ctx(el); if (we.sets.length > 1) { we.sets.pop(); saveWorkout(w); render(); } });

on('ex-add', () => openPicker({
  multi: true,
  onPick: (ids) => {
    const w = current();
    const first = w.exercises.length;
    for (const id of ids) addExercise(w, id);
    render();
    const card = document.getElementById('ex-' + first);
    if (card) card.scrollIntoView({ behavior: 'smooth', block: ids.length > 1 ? 'start' : 'center' });
    if (ids.length > 1) toast(`${ids.length} exercises added`);
  },
}));

// A note for one exercise in this workout (the box at the bottom is for the whole workout)
on('ex-note', (el) => {
  const { w, we, ex } = ctx(el);
  const old = lastNote(we.exId, w);
  openSheet({
    cls: 'dialog',
    html: `<h3>Note · ${esc(ex.name)}</h3>
      ${old ? `<div class="ex-note old"><b>${fmtDate(old.at)}</b><span>${esc(old.note)}</span></div>` : ''}
      <form data-s="ex-note" data-ei="${+el.dataset.ei}"><label class="fld"><span>For this exercise, in this workout</span><textarea name="v" rows="3" maxlength="500" placeholder="Seat setting, how it felt, what to change next time">${esc(we.note || '')}</textarea></label>
      <p class="muted small">It shows next time you do ${esc(ex.name)}. Clear the box and save to remove it.</p>
      <div class="row end"><button type="button" class="btn" data-a="sheet-close">Cancel</button><button class="btn primary">Save note</button></div></form>`,
  });
  setTimeout(() => { const t = document.querySelector('#sheets textarea[name=v]'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, 50);
});
onSubmit('ex-note', (form) => {
  const w = current();
  const we = w && w.exercises[+form.dataset.ei];
  if (!we) return;
  const v = form.v.value.trim().slice(0, 500);
  if (v) we.note = v; else delete we.note;
  saveWorkout(w);
  closeSheet();
  render();
  toast(v ? 'Note saved' : 'Note removed');
});

// "Check these numbers" before a workout is saved. Resolves true to save anyway.
function checkNumbers(odd) {
  return new Promise((res) => {
    const s = openSheet({
      cls: 'dialog',
      html: `<h3>Check ${odd.length === 1 ? 'this number' : 'these numbers'}</h3>
        <p>${odd.length === 1 ? 'It looks' : 'They look'} out of line with what you usually do. A slip of the finger?</p>
        <ul class="odd-list">${odd.map((o) => `<li><b>${esc(o.name)} · set ${o.si + 1}</b><span><em>${esc(o.text)}</em>, but ${esc(o.why)}</span></li>`).join('')}</ul>
        <div class="stack"><button class="btn primary big" data-a="dlg-no">Go back and fix</button><button class="btn big" data-a="dlg-yes">${odd.length === 1 ? "It's right, save it" : "They're right, save it"}</button></div>`,
      onClose: (r) => res(r === true),
    });
    s.dlg = true;
  });
}

// ── Reorder: the "…" on an exercise folds the workout into a list of names to drag into order ──
// (Details and history = tap the exercise name; removing an exercise is the ✕ in this list.)
function reorderView(w) {
  const from = ui.reorder.from;
  return `<section class="ro-head">
      <div class="ro-top"><h2>Reorder exercises</h2><button class="btn primary" data-a="ro-done">Done</button></div>
      <p class="hint">Drag <span class="ro-dots">${icons.grip}</span> to move an exercise. ✕ takes it out of this workout.</p>
    </section>
    <div class="ro-list" id="ro-list">${w.exercises.map((we, ei) => {
      const ex = exOf(we);
      const done = we.sets.filter((s) => s.done).length;
      return `<div class="ro-row${ei === from ? ' from' : ''}">
        <button class="ro-handle" data-ei="${ei}" aria-label="Move ${esc(ex.name)}: drag, or use the up and down arrow keys">${icons.grip}</button>
        <span class="ro-t"><b>${esc(ex.name)}</b><small>${done ? `${done} of ${plural(we.sets.length, 'set')} done` : plural(we.sets.length, 'set')}</small></span>
        ${badge(ex.cat)}
        <button class="icon-btn sm ro-del" data-a="ex-remove" data-ei="${ei}" aria-label="Remove ${esc(ex.name)} from this workout">✕</button>
      </div>`;
    }).join('')}</div>
    <button class="btn primary big ro-done" data-a="ro-done">Done</button>`;
}
on('ex-menu', (el) => {
  ui.reorder = { from: +el.dataset.ei };
  render();
  window.scrollTo(0, 0);
});
on('ro-done', () => {
  const i = ui.reorder ? ui.reorder.from : -1;
  ui.reorder = null;
  render();
  const card = document.getElementById('ex-' + i);
  if (card) card.scrollIntoView({ block: 'center' });
});
function moveEx(from, to) {
  const w = current();
  if (!w || from === to) return;
  const [m] = w.exercises.splice(from, 1);
  w.exercises.splice(to, 0, m);
  ui.reorder.from = to;
  saveWorkout(w);
}
// Dragging by the six-dot handle (finger, mouse or pen)
let drag = null;
document.addEventListener('pointerdown', (e) => {
  const h = e.target.closest && e.target.closest('.ro-handle');
  if (!h || drag) return;
  e.preventDefault();
  const list = document.getElementById('ro-list');
  const rows = [...list.children];
  const row = h.closest('.ro-row');
  const from = rows.indexOf(row);
  const rects = rows.map((r) => r.getBoundingClientRect());
  const gap = rows.length > 1 ? rects[1].top - rects[0].bottom : 0;
  drag = { id: e.pointerId, rows, row, from, to: from, y: e.clientY, y0: e.clientY, sy0: window.scrollY, rects, step: rects[from].height + gap };
  ui.dragging = true;
  row.classList.add('lift');
  list.classList.add('dragging');
  try { h.setPointerCapture(e.pointerId); } catch (err) { /* fine without it */ }
  requestAnimationFrame(edgeScroll);
});
function place() {
  const d = drag;
  const dy = d.y - d.y0 + (window.scrollY - d.sy0);
  d.row.style.transform = `translateY(${dy}px)`;
  const mid = d.rects[d.from].top + d.rects[d.from].height / 2 + dy;
  let to = d.from;
  d.rects.forEach((r, i) => {
    const m = r.top + r.height / 2;
    if (i < d.from && mid < m) to = Math.min(to, i);
    if (i > d.from && mid > m) to = Math.max(to, i);
  });
  d.to = to;
  d.rows.forEach((r, i) => {
    if (i === d.from) return;
    const s = i >= to && i < d.from ? d.step : i <= to && i > d.from ? -d.step : 0;
    r.style.transform = s ? `translateY(${s}px)` : '';
  });
}
// Near the top or bottom of the screen, the page scrolls so a long list can be reordered
function edgeScroll() {
  if (!drag) return;
  const edge = 90, bottom = window.innerHeight - 110;
  const v = drag.y < edge ? -Math.ceil((edge - drag.y) / 8) : drag.y > bottom ? Math.ceil((drag.y - bottom) / 8) : 0;
  if (v) { window.scrollBy(0, v); place(); }
  requestAnimationFrame(edgeScroll);
}
document.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  e.preventDefault();
  drag.y = e.clientY;
  place();
}, { passive: false });
function drop(e) {
  if (!drag || (e && e.pointerId !== drag.id)) return;
  const { from, to } = drag;
  drag = null;
  ui.dragging = false;
  moveEx(from, to);
  ui.renderLater = false;
  render();
  if (from !== to) {
    const h = document.querySelectorAll('.ro-handle')[to];
    if (h) h.focus({ preventScroll: true });
  }
}
document.addEventListener('pointerup', drop);
document.addEventListener('pointercancel', drop);
// Without a finger: focus a handle and use the arrow keys
document.addEventListener('keydown', (e) => {
  const h = e.target.closest && e.target.closest('.ro-handle');
  if (!h || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  e.preventDefault();
  const from = +h.dataset.ei, to = from + (e.key === 'ArrowUp' ? -1 : 1);
  const w = current();
  if (!w || to < 0 || to >= w.exercises.length) return;
  moveEx(from, to);
  render();
  const n = document.querySelectorAll('.ro-handle')[to];
  if (n) n.focus();
});
on('ex-remove', async (el) => {
  const { w, we, ex } = ctx(el);
  closeSheet();
  const n = we.sets.filter((s) => s.done).length;
  if (n && !(await confirmBox({ title: `Remove ${ex.name}?`, body: `${plural(n, 'completed set')} will be removed from this workout.`, ok: 'Remove', danger: true }))) return;
  const i = w.exercises.indexOf(we);
  w.exercises.splice(i, 1);
  if (ui.reorder) { ui.reorder.from = Math.min(ui.reorder.from, w.exercises.length - 1); if (!w.exercises.length) ui.reorder = null; }
  saveWorkout(w); render();
});

export async function finishWorkout() {
  const w = current();
  if (!w || w.end) return;
  // A cardio timer still going (or paused): stop it and count that set as done
  let clocked = false;
  for (const we of w.exercises) for (const s of we.sets) if ((s.run || s.acc || s.held) && clockInto(s)) { s.done = true; clocked = true; }
  if (clocked) { saveWorkout(w); render(); }
  if (!wSets(w)) {
    const ok = await confirmBox({ title: 'Nothing to save yet', body: 'No sets are marked complete, so finishing now discards this workout. Nothing will be saved to History.', ok: 'Discard workout', cancel: 'Keep going', danger: true });
    if (!ok) return;
    await deleteWorkout(w.id);
    ui.openId = null; ui.rest = null;
    go('home');
    toast('Workout discarded — nothing was saved');
    return;
  }
  const open = w.exercises.reduce((n, e) => n + e.sets.filter((s) => !s.done).length, 0);
  if (open && !(await confirmBox({ title: 'Finish workout?', body: `${plural(open, 'set')} not marked complete will be left out.`, ok: 'Finish', cancel: 'Keep going' }))) return;
  const odd = oddNumbers(w);
  if (odd.length) {
    if (!(await checkNumbers(odd))) {
      const card = document.getElementById('ex-' + odd[0].ei);
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    for (const o of odd) w.exercises[o.ei].sets[o.si].sure = true; // don't ask about these again
  }
  for (const e of w.exercises) e.sets = e.sets.filter((s) => s.done);
  w.exercises = w.exercises.filter((e) => e.sets.length);
  Object.assign(w, finishTimes(w)); // a past workout keeps the day and length it was given; never shorter than its timed exercises
  delete w.len;
  if (w.pausedAt) { w.idle = (w.idle || 0) + Date.now() - w.pausedAt; delete w.pausedAt; }
  state.workouts.sort((a, b) => b.start - a.start);
  ui.rest = null;
  saveWorkout(w);
  render();
  window.scrollTo(0, 0);
  const prs = newRecords(w);
  const next = w.exercises.map((we) => ({ name: exOf(we).name, c: coach(exOf(we), null) })).filter((x) => x.c);
  const vol = wVol(w);
  openSheet({
    cls: 'dialog done-sheet',
    html: `<div class="done-ic">${icons.check}</div><h3>Workout saved</h3>
      <div class="figs"><div><b>${mins(w.end - w.start)}</b><span>Time</span></div><div><b>${wSets(w)}</b><span>Sets</span></div>${vol ? `<div><b>${num(vol, 0)}</b><span>Pounds</span></div>` : ''}</div>
      ${prs.length ? `<div class="pr-list"><div class="sub-h">New personal records</div>${prs.map((p) => `<div class="pr"><b>${esc(p.name)}</b><span>${num(p.w)} × ${p.r} <small>was ${num(p.before)}</small></span></div>`).join('')}</div>` : ''}
      ${next.length ? `<details class="next" open><summary>What to aim for next time</summary>${next.map((x) => `<div class="nx"><b>${esc(x.name)}</b><span>${x.c.up ? '↑ ' : ''}${esc(x.c.text)}</span></div>`).join('')}<p class="next-key">↑ means go up in weight. No arrow: match it again, or add a rep.</p></details>` : ''}
      <div class="stack"><button class="btn primary big" data-a="w-share">${icons.share}Share this workout</button><button class="btn big" data-a="sheet-close">Done</button></div>`,
  });
}
on('w-finish', finishWorkout);
on('w-pause', () => { if (pauseWorkout(activeWorkout())) render(); });
on('w-resume', () => { if (resumeWorkout(activeWorkout())) { primeAudio(); render(); } });

// ── Logging a workout after the fact ──
const p2 = (n) => String(n).padStart(2, '0');
const dayStr = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const timeStr = (ts) => { const d = new Date(ts); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
function pastSheet(w) {
  const done = state.workouts.filter((x) => x.end).slice(0, 15);
  // Defaults: yesterday, at the time you usually start, for as long as you usually take
  const usual = done.length ? done[0].start : new Date().setHours(7, 0, 0, 0);
  const lens = done.map((x) => x.end - x.start).sort((a, b) => a - b);
  const len = w ? w.len : lens.length ? Math.min(120, Math.max(10, Math.round(lens[lens.length >> 1] / 300000) * 5)) * 60000 : 45 * 60000;
  const at = w ? w.start : (() => { const d = new Date(Date.now() - 864e5); const u = new Date(usual); d.setHours(u.getHours(), u.getMinutes(), 0, 0); return d.getTime(); })();
  openSheet({
    cls: 'dialog',
    html: `<h3>${w ? 'Change day or time' : 'Log a past workout'}</h3>
      <p class="muted small">For a workout you did but didn't log. It is saved on the day you pick.</p>
      <form data-s="past" class="stack">
        <div class="row past-when"><label class="fld"><span>Day</span><input type="date" name="day" value="${dayStr(at)}" max="${dayStr(Date.now())}" required></label>
        <label class="fld"><span>Started at</span><input type="time" name="time" value="${timeStr(at)}" required></label></div>
        <label class="fld"><span>How long (minutes)</span><input type="number" name="len" inputmode="numeric" min="1" max="600" value="${Math.round(len / 60000)}" required></label>
        ${w ? '' : '<label class="fld"><span>Name</span><input name="title" placeholder="Name it (optional)" autocomplete="off"></label>'}
        <div class="row end"><button type="button" class="btn" data-a="sheet-close">Cancel</button><button class="btn primary">${w ? 'Save' : 'Next: add exercises'}</button></div>
      </form>`,
  });
}
on('past-open', () => { if (activeWorkout()) { toast('Finish your workout in progress first'); return; } pastSheet(null); });
on('past-edit', () => { const w = current(); if (isPast(w)) pastSheet(w); });
onSubmit('past', (form) => {
  const [y, mo, d] = form.day.value.split('-').map(Number);
  const [h, mi] = form.time.value.split(':').map(Number);
  const start = new Date(y, mo - 1, d, h, mi).getTime();
  const len = Math.round(Math.min(600, Math.max(1, +form.len.value || 0))) * 60000;
  if (!y || isNaN(start)) { toast('Pick a day and a time'); return; }
  if (start + len > Date.now()) { toast("That's still to come. Pick a time that has already ended."); return; }
  const w = current();
  closeSheet();
  if (isPast(w)) {
    w.start = start; w.len = len;
    state.workouts.sort((a, b) => b.start - a.start);
    saveWorkout(w); render();
    toast(`Moved to ${fmtDate(start, { weekday: true })}`);
    return;
  }
  startPast({ title: form.title.value, start, len });
});

on('w-discard', async () => {
  const w = current();
  const n = wSets(w);
  const ok = await confirmBox({ title: 'Discard this workout?', body: n ? `${plural(n, 'completed set')} will be deleted. This can't be undone.` : 'Nothing has been logged yet.', ok: 'Discard', danger: true });
  if (!ok) return;
  await deleteWorkout(w.id);
  ui.openId = null; ui.rest = null;
  go('home');
  toast('Workout discarded');
});

on('w-reopen', () => {
  const w = current(), act = activeWorkout();
  if (act && act.id !== w.id) { toast('Finish your workout in progress first'); return; }
  // Reopened hours or days later (to add something forgotten): keep its day and length, as a past workout.
  // Reopened soon after finishing: the clock carries on as before.
  if (Date.now() - w.end > 3 * 3600e3) { w.len = w.end - w.start; delete w.idle; }
  w.end = null;
  saveWorkout(w); render();
});

on('w-repeat', (el) => {
  const w = el.dataset.id ? getWorkout(el.dataset.id) : current();
  startWorkout({ title: w.title.replace(/ \(repeat\)$/, '') + ' (repeat)', from: { exercises: w.exercises.map((we) => ({ exId: we.exId, sets: we.sets.map(() => ({})) })) } });
});

on('w-routine', async (el) => {
  const w = el.dataset.id ? getWorkout(el.dataset.id) : current();
  if (!w.exercises.length) { toast('Add an exercise first'); return; }
  const name = await promptBox({ title: 'Save as routine', label: 'Routine name', value: w.title, ok: 'Save routine' });
  if (!name) return;
  routineFromWorkout(w, name);
  toast('Routine saved');
  render();
});

on('w-delete', async (el) => {
  const w = el.dataset.id ? getWorkout(el.dataset.id) : current();
  const ok = await confirmBox({ title: 'Delete this workout?', body: `${w.title}, ${fmtDate(w.start, { year: true })}: ${plural(wSets(w), 'set')}${wVol(w) ? ` and ${num(wVol(w), 0)} lb` : ''}. This can't be undone.`, ok: 'Delete', danger: true });
  if (!ok) return;
  await deleteWorkout(w.id);
  if (ui.openId === w.id) ui.openId = null;
  if (ui.tab === 'log') go('history'); else render();
  toast('Workout deleted');
});

on('w-share', (el) => {
  const w = el.dataset.id ? getWorkout(el.dataset.id) : current();
  if (document.querySelector('.done-sheet')) closeSheet();
  openSheet({
    cls: 'menu',
    html: `<h3>Share “${esc(w.title)}”</h3>
      <button class="menu-item" data-a="share-img" data-id="${w.id}">As a picture</button>
      <button class="menu-item" data-a="share-txt" data-id="${w.id}">As text</button>
      <button class="btn big" data-a="sheet-close">Cancel</button>`,
  });
});
on('share-img', (el) => { const w = getWorkout(el.dataset.id); closeSheet(); shareImage(w); });
on('share-txt', (el) => { const w = getWorkout(el.dataset.id); closeSheet(); shareText(workoutText(w), w.title); });
