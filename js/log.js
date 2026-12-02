// The Workout tab: logging sets live, and reviewing a finished workout.
import { state, saveWorkout, deleteWorkout, activeWorkout, getWorkout, exOf } from './store.js';
import { ui, on, onChange, onSubmit, registerView, render, go, toast, confirmBox, promptBox, openPad, openSheet, closeSheet, startRest, primeAudio, badge, icons, tickHooks } from './core.js';
import { TYPES, FIELDS } from './lib.js';
import { prevSession, exSummary, wVol, wSets } from './stats.js';
import { spark } from './charts.js';
import { esc, num, clock, mins, fmtDate, fmtTime, fmtSet, fmtSets, plural } from './util.js';
import { startWorkout, addExercise, ghosts, newRecords, routineFromWorkout, typeKeys, blank, oddNumbers, holdsLeft } from './workout.js';
import { openPicker } from './exercises.js';
import { shareText, shareImage, workoutText } from './share.js';
import { coach, etaText } from './coach.js';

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
  const sum = exSummary(we.exId);
  const g = live ? ghosts(w, we) : [];
  let hist = '';
  if (prev) {
    const bits = [`<span><b>Last</b> ${fmtDate(prev.at)}: ${esc(fmtSets(prev.sets))}</span>`];
    if (sum.best) bits.push(`<span><b>Best</b> ${num(sum.best.w)}${sum.best.r ? '×' + sum.best.r : ''} (${fmtDate(sum.best.at)})</span>`);
    else if (sum.longest) bits.push(`<span><b>Best</b> ${clock(sum.longest.t)} (${fmtDate(sum.longest.at)})</span>`);
    bits.push(`<span>${plural(sum.count, 'session')}</span>`);
    if (prev.we.note) bits.push(`<span class="last-note"><b>Last note</b> ${esc(prev.we.note.length > 90 ? prev.we.note.slice(0, 90) + '…' : prev.we.note)}</span>`);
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
        ${live ? `<button class="icon-btn sm" data-a="ex-menu" data-ei="${ei}" aria-label="Options for ${esc(ex.name)}">${icons.dots}</button>` : ''}
      </span>
    </div>
    <div class="ex-sub">${badge(ex.cat)}<span>${esc([ex.muscle, ex.equip].filter(Boolean).join(' · '))}</span></div>
    ${we.note ? `<button class="ex-note" data-a="ex-note" data-ei="${ei}" aria-label="Note for ${esc(ex.name)}. Tap to change"><b>Note</b><span>${esc(we.note)}</span></button>` : ''}
    ${hist}${aim}
    <div class="sets">
      <div class="srow shead" style="--n:${fields.length}"><span>SET</span><span>PREVIOUS</span>${fields.map((f) => `<span>${FIELDS[f].head}</span>`).join('')}<span>${live ? '✓' : ''}</span></div>
      ${rows}
    </div>
    ${live ? `<div class="row set-btns">${ex.type === 't' && we.sets.some((s) => !s.done) ? `<button class="btn sm timer-btn" data-a="guide-open" data-ei="${ei}" aria-label="Count down ${esc(ex.name)} for me">${icons.play}Timer</button>` : ''}<button class="btn sm grow" data-a="set-add" data-ei="${ei}">+ Add set</button>${we.sets.length > 1 ? `<button class="btn sm" data-a="set-del" data-ei="${ei}">− Set</button>` : ''}</div>` : ''}
  </section>`;
}

registerView('log', () => {
  const w = current();
  if (!w) {
    const last = state.workouts[0];
    return `<div class="empty-box"><div class="empty-ic">${icons.log}</div><h2>No workout open</h2><p>Start an empty workout and add exercises as you go, or begin from one of your routines.</p>
      <div class="stack"><button class="btn primary big" data-a="start-now">Start an empty workout</button><button class="btn big" data-a="go" data-tab="library" data-lib="routines">Choose a routine</button>${last ? `<button class="btn big" data-a="open-workout" data-id="${last.id}">Open my last workout</button>` : ''}</div></div>`;
  }
  const live = !w.end;
  const vol = wVol(w), sets = wSets(w);
  const meta = [live ? `Started ${fmtTime(w.start)}` : `${fmtDate(w.start, { weekday: true })} · ${fmtTime(w.start)}`];
  meta.push(live ? `<span class="elapsed">Elapsed <b id="elapsed">${clock((Date.now() - w.start) / 1000)}</b></span>` : mins(w.end - w.start));
  meta.push(plural(sets, 'set'));
  if (vol) meta.push(`${num(vol, 0)} lb`);
  // Mostly timed holds (a stretching or yoga session): offer to count them down
  let guide = '';
  if (live) {
    const holds = holdsLeft(w), open = w.exercises.reduce((n, e) => n + e.sets.filter((s) => !s.done).length, 0);
    if (holds >= 2 && holds * 2 >= open) guide = `<button class="btn big guide-me" data-a="guide-open">${icons.play}Guide me through ${holds === open ? 'it' : `the ${holds} holds`}</button>`;
  }
  let h = `<section class="whead">
    <input class="wtitle" value="${esc(w.title)}" data-c="w-title" aria-label="Workout name" autocomplete="off" enterkeyhint="done">
    <div class="wmeta">${meta.map((m) => `<span>${m}</span>`).join('')}</div>
    ${live ? eta(w) : ''}
    ${live
    ? `<div class="row"><button class="btn primary grow" data-a="w-finish">Finish workout</button><button class="btn danger-text" data-a="w-discard">Discard</button></div>${guide}`
    : `<div class="row acts"><button class="btn" data-a="w-share">${icons.share}Share</button><button class="btn" data-a="w-repeat">Repeat</button><button class="btn" data-a="w-routine">Save routine</button><button class="btn" data-a="w-reopen">Reopen</button></div>`}
  </section>`;
  if (live) {
    h += `<div class="restrow"><span class="lbl">REST</span>${[60, 90, 120, 180].map((s) => `<button class="pill" data-a="rest" data-sec="${s}">${clock(s)}</button>`).join('')}</div>`;
    if (w.exercises.length) h += `<p class="hint">Tap a number to change it. Grey numbers are from last time: leave them and tap ✓ to log the same again.</p>`;
  } else {
    h += `<p class="hint">This workout is saved in History. Reopen it to add or change sets.</p>`;
  }
  const odd = live ? new Set(oddNumbers(w).map((o) => `${o.ei}:${o.si}:${o.k}`)) : null;
  h += w.exercises.map((we, ei) => exCard(w, we, ei, live, odd)).join('');
  if (live) {
    h += `<button class="btn big add-ex" data-a="ex-add">${icons.plus}Add exercise</button>`;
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
  const since = Math.round((Date.now() - w.start) / 60000);
  if (f === 'm' && since >= 1) extra.push({ label: `Time since I started: ${since} min`, v: since });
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
  primeAudio();
  startRest(ex.cat === 'y' ? state.settings.restYoga : state.settings.rest);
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
  const { we, ex } = ctx(el);
  openSheet({
    cls: 'dialog',
    html: `<h3>Note · ${esc(ex.name)}</h3>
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

on('ex-menu', (el) => {
  const { w, we, ex } = ctx(el);
  const ei = +el.dataset.ei;
  openSheet({
    cls: 'menu',
    html: `<h3>${esc(ex.name)}</h3>
      ${ei > 0 ? `<button class="menu-item" data-a="ex-move" data-ei="${ei}" data-d="-1">Move up</button>` : ''}
      ${ei < w.exercises.length - 1 ? `<button class="menu-item" data-a="ex-move" data-ei="${ei}" data-d="1">Move down</button>` : ''}
      <button class="menu-item" data-a="ex-detail-close" data-id="${esc(we.exId)}">Details and history</button>
      <button class="menu-item danger-text" data-a="ex-remove" data-ei="${ei}">Remove from this workout</button>
      <button class="btn big" data-a="sheet-close">Cancel</button>`,
  });
});
on('ex-move', (el) => {
  const w = current(), i = +el.dataset.ei, j = i + +el.dataset.d;
  [w.exercises[i], w.exercises[j]] = [w.exercises[j], w.exercises[i]];
  saveWorkout(w); closeSheet(); render();
});
on('ex-remove', async (el) => {
  const { w, we, ex } = ctx(el);
  closeSheet();
  const n = we.sets.filter((s) => s.done).length;
  if (n && !(await confirmBox({ title: `Remove ${ex.name}?`, body: `${plural(n, 'completed set')} will be removed from this workout.`, ok: 'Remove', danger: true }))) return;
  w.exercises.splice(w.exercises.indexOf(we), 1);
  saveWorkout(w); render();
});

export async function finishWorkout() {
  const w = current();
  if (!w || w.end) return;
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
  w.end = Date.now();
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
