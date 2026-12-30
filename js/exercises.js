// The exercise picker, the exercise detail pop-up, and the custom exercise form.
import { state, uid, getEx, findExByName, allExercises, saveCustom, deleteCustom, originalEx, EDITABLE, activeWorkout } from './store.js';
import { ui, on, onInput, onChange, onSubmit, openSheet, closeSheet, render, go, toast, confirmBox, badge, catIcon, icons } from './core.js';
import { CATS, CAT_ORDER, TYPES, MUSCLES, listedMuscle, splitMuscles, norm } from './lib.js';
import { exSummary, progress, sessions } from './stats.js';
import { lineChart } from './charts.js';
import { esc, num, clock, mins, fmtDate, fmtShort, fmtSets, plural } from './util.js';
import { addExercise } from './workout.js';
import { coach } from './coach.js';

const DEFAULT_TYPE = { m: 'wr', f: 'wr', b: 'r', c: 'c', y: 't' };

// Search by name, muscle or equipment; most-used first
export function filterExercises(q, cat) {
  const words = norm(q).split(' ').filter(Boolean);
  return allExercises()
    .filter((e) => (cat === 'all' || e.cat === cat) && words.every((wd) => norm(`${e.name} ${e.muscle} ${e.equip} ${(e.aka || []).join(' ')}`).includes(wd)))
    .map((e) => ({ e, n: sessions(e.id).length, first: words.length && norm(e.name).startsWith(words[0]) ? 1 : 0 }))
    // names that start with what was typed come first, then most-used
    .sort((a, b) => b.first - a.first || b.n - a.n || a.e.name.localeCompare(b.e.name));
}

export const catPills = (active, action) => `<div class="pills">
  <button class="pill${active === 'all' ? ' on' : ''}" data-a="${action}" data-cat="all" aria-pressed="${active === 'all'}">All</button>
  ${CAT_ORDER.map((c) => `<button class="pill${active === c ? ' on' : ''}" data-a="${action}" data-cat="${c}" aria-pressed="${active === c}">${catIcon(c)}${CATS[c].short}</button>`).join('')}
</div>`;

// pick: only in a choose-several list. 0 = not chosen, 1+ = the order it was chosen in
export const exRow = ({ e, n }, action, extra = '', pick = null) => `
  <div class="ex-row${pick ? ' sel' : ''}">
    <button class="ex-row-main" data-a="${action}" data-id="${esc(e.id)}"${pick == null ? '' : ` aria-pressed="${!!pick}"`}>
      ${pick == null ? '' : `<span class="pick-mark">${pick || ''}</span>`}
      <span class="ex-row-t"><b>${esc(e.name)}</b><small>${esc([e.muscle, e.equip].filter(Boolean).join(' · '))}${n ? ` · ${plural(n, 'session')}` : ''}</small></span>
      ${badge(e.cat)}
    </button>${extra}
  </div>`;

// ── Picker ──
// multi: tap as many as you like, then one button adds them all; onPick gets a list of ids.
// Without it, the first tap picks and closes; onPick gets one id.
let P = null;
export function openPicker({ title = 'Add exercise', onPick, multi = false }) {
  P = { q: '', cat: 'all', onPick, multi, sel: [] };
  P.sheet = openSheet({
    cls: 'tall picker',
    html: `
      <div class="sheet-top">
        <div class="sheet-head"><h3>${esc(title)}</h3><button class="btn sm" data-a="sheet-close">Close</button></div>
        <label class="search">${icons.search}<input type="search" placeholder="Search name, muscle or equipment" data-i="pick-q" autocomplete="off" autocapitalize="off" enterkeyhint="search" aria-label="Search exercises"></label>
        <div id="pick-cats"></div>
        <div class="count" id="pick-count" aria-live="polite"></div>
      </div>
      <div class="sheet-scroll" id="pick-list"></div>
      ${multi ? '<div class="pick-foot"><button class="btn primary big" data-a="pick-add" id="pick-add" disabled></button></div>' : ''}`,
    onClose: () => { P = null; },
  });
  fillPicker();
}
function fillPicker() {
  if (!P) return;
  const list = filterExercises(P.q, P.cat);
  document.getElementById('pick-cats').innerHTML = catPills(P.cat, 'pick-cat');
  document.getElementById('pick-count').textContent = `${plural(list.length, 'exercise')}${P.q ? ` matching “${P.q}”` : ''}`;
  const hit = P.q && findExByName(P.q);
  const exact = hit && !getEx(hit).archived;
  let h = list.map((x) => exRow(x, 'pick', '', P.multi ? P.sel.indexOf(x.e.id) + 1 : null)).join('');
  if (P.q.trim() && !exact) h += `<button class="ex-create" data-a="pick-create">${icons.plus}<span>Create “${esc(P.q.trim())}” as a custom exercise</span></button>`;
  if (!list.length && !P.q.trim()) h = '<p class="empty">Nothing in this category yet.</p>';
  document.getElementById('pick-list').innerHTML = h;
  const add = document.getElementById('pick-add');
  if (add) { add.disabled = !P.sel.length; add.textContent = P.sel.length ? `Add ${plural(P.sel.length, 'exercise')}` : 'Tap one or more exercises'; }
}
onInput('pick-q', (el) => { P.q = el.value; fillPicker(); });
on('pick-cat', (el) => { P.cat = el.dataset.cat; fillPicker(); });
on('pick', (el) => {
  const id = el.dataset.id;
  if (!P.multi) { const cb = P.onPick; closeSheet(P.sheet); cb(id); return; }
  const i = P.sel.indexOf(id);
  if (i < 0) P.sel.push(id); else P.sel.splice(i, 1);
  // put the keyboard away so the Add button at the bottom is in view
  const a = document.activeElement;
  if (a && a.tagName === 'INPUT') a.blur();
  fillPicker();
});
on('pick-add', () => { if (!P.sel.length) return; const cb = P.onPick, ids = P.sel.slice(); closeSheet(P.sheet); cb(ids); });
on('pick-create', () => {
  const cb = P.onPick, sheet = P.sheet, name = P.q.trim(), multi = P.multi;
  openCustomForm({
    name,
    onSave: (ex) => {
      if (!multi) { closeSheet(sheet); cb(ex.id); return; }
      // stay in the list with the new exercise already chosen
      P.sel.push(ex.id); P.q = '';
      const q = sheet.body.querySelector('[data-i="pick-q"]');
      if (q) q.value = '';
      fillPicker();
    },
  });
});

// ── Custom exercise form ──
// Chosen from a set list (as many as apply), never typed. An older typed-in group that matches
// nothing on the list stays as that one exercise's own extra choice, so saving another change can't lose it.
function musclePick(now) {
  const cur = [...new Set(splitMuscles(now).map((m) => listedMuscle(m) || m))];
  const extra = cur.filter((m) => !listedMuscle(m));
  const chip = (m) => `<label class="mus-chip"><input type="checkbox" name="muscle" value="${esc(m)}" data-c="custom-muscle"${cur.includes(m) ? ' checked' : ''}><span>${esc(m)}</span></label>`;
  const group = (g, names) => `<div class="mus-g" role="group" aria-label="${g}"><b>${g}</b><div>${names.map(chip).join('')}</div></div>`;
  return `<details class="mus"><summary><span id="mus-now">${esc(cur.join(', ') || MUSCLE_NONE)}</span></summary>
    <div class="mus-list">${extra.length ? group('Typed earlier', extra) : ''}${MUSCLES.map(([g, names]) => group(g, names)).join('')}</div></details>`;
}
const MUSCLE_NONE = 'Choose muscle groups';
const chosenMuscles = (form) => new FormData(form).getAll('muscle').join(', ');
onChange('custom-muscle', (el) => { el.form.querySelector('#mus-now').textContent = chosenMuscles(el.form) || MUSCLE_NONE; });

let F = null;
export function openCustomForm({ ex = null, name = '', onSave } = {}) {
  F = { ex, onSave };
  const v = ex || { name, cat: 'm', type: 'wr', muscle: '', equip: '', cue: '' };
  openSheet({
    cls: 'tall',
    html: `
      <div class="sheet-top"><div class="sheet-head"><h3>${ex ? 'Edit exercise' : 'New custom exercise'}</h3><button class="btn sm" data-a="sheet-close">Cancel</button></div></div>
      <form class="sheet-scroll form" data-s="custom">
        <label class="fld"><span>Name</span><input name="name" value="${esc(v.name)}" placeholder="e.g. Landmine Press" required autocomplete="off"></label>
        <label class="fld"><span>Category</span><select name="cat" data-c="custom-cat">${CAT_ORDER.map((c) => `<option value="${c}"${v.cat === c ? ' selected' : ''}>${CATS[c].name}</option>`).join('')}</select></label>
        <label class="fld"><span>How it's logged</span><select name="type">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}"${v.type === k ? ' selected' : ''}>${t.name}</option>`).join('')}</select></label>
        <div class="fld"><span>Muscle groups <i>optional, pick all that apply</i></span>${musclePick(v.muscle)}</div>
        <label class="fld"><span>Equipment <i>optional</i></span><input name="equip" value="${esc(v.equip || '')}" placeholder="e.g. Barbell" autocomplete="off"></label>
        <label class="fld"><span>Instructions <i>optional</i></span><textarea name="cue" rows="2" placeholder="A form cue to remember">${esc(v.cue || '')}</textarea></label>
        ${ex && ex.builtin ? '<p class="hint">This is a built-in exercise. Your changes are for your app only: everyone else keeps the original. All your logged sets stay.</p>' : ''}
        <button class="btn primary big">${ex ? 'Save changes' : 'Save custom exercise'}</button>
        ${ex && ex.edited ? `<button type="button" class="btn big" data-a="ex-reset" data-id="${esc(ex.id)}">Reset to original</button>` : ''}
      </form>`,
    onClose: () => { F = null; },
  });
}
onChange('custom-cat', (el) => { if (!F.ex) el.form.type.value = DEFAULT_TYPE[el.value]; });
onSubmit('custom', (form) => {
  const name = form.name.value.trim();
  if (!name) return;
  const clash = findExByName(name);
  if (clash && (!F.ex || clash !== F.ex.id)) {
    const old = getEx(clash);
    // Re-creating one that was removed earlier brings the old one back, history and all
    if (old.archived && !F.ex) { F.ex = old; old.archived = false; }
    else { toast(norm(old.name) === norm(name) ? 'An exercise with that name already exists' : `That's another name for “${old.name}”, already in the library`); return; }
  }
  const vals = { name, cat: form.cat.value, type: form.type.value, muscle: chosenMuscles(form), equip: form.equip.value.trim(), cue: form.cue.value.trim() };
  const cb = F.onSave;
  let ex = F.ex;
  if (ex && ex.builtin) {
    // Kept as this person's own edit; the built-in itself never changes
    const orig = originalEx(ex.id), mine = state.custom.find((c) => c.id === ex.id);
    if (EDITABLE.some((f) => vals[f] !== orig[f])) {
      const rec = mine || { id: ex.id, created: Date.now() };
      delete rec.archived;
      saveCustom(Object.assign(rec, vals));
    } else if (mine) deleteCustom(ex.id); // typed back to how it was
  } else {
    ex = ex || { id: 'c-' + uid(), created: Date.now() };
    saveCustom(Object.assign(ex, vals));
  }
  closeSheet();
  toast('Exercise saved');
  if (cb) cb(ex); else render();
});
on('custom-new', () => openCustomForm({ onSave: (ex) => { render(); openExercise(ex.id); } }));

// ── Exercise detail ──
export function openExercise(id) {
  const ex = getEx(id);
  if (!ex) { toast('That exercise is no longer in the library'); return; }
  const sum = exSummary(id);
  const prog = progress(id);
  const ss = sessions(id).slice(0, 20);
  const act = activeWorkout();
  const next = coach(ex, null);
  let chart = '';
  if (prog.length >= 2) {
    const d = prog[prog.length - 1].e - prog[0].e;
    chart = `<div class="sub-h">Strength progress <span class="delta ${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '▲' : '▼'} ${num(Math.abs(d))} lb est. 1RM</span></div>
      ${lineChart({
        series: [{ cls: 'green', pts: prog.map((p) => p.e) }, { cls: 'blue dash', pts: prog.map((p) => p.top) }],
        tips: prog.map((p) => `${fmtDate(p.at)} · top ${num(p.top)}×${p.topR} · est. 1RM ${num(p.e)}`),
        labels: prog.map((p) => fmtShort(p.at)), yFmt: (v) => num(v, 0),
      })}
      <div class="legend"><span><i class="lg green"></i>Estimated 1RM</span><span><i class="lg blue dash"></i>Top set weight</span></div>`;
  }
  const figs = [];
  figs.push(['Sessions', num(sum.count, 0)]);
  if (sum.best) figs.push(['Best', `${num(sum.best.w)}${sum.best.r ? ' × ' + sum.best.r : ''}`]);
  else if (sum.longest) { figs.push(['Longest', clock(sum.longest.t)]); figs.push(['Total time', mins(sum.totalT * 1000)]); }
  if (sum.farthest && !sum.best) figs.push(['Farthest', `${num(sum.farthest.d, 2)} mi`]);
  figs.push(['Last done', sum.last ? fmtDate(sum.last.at) : 'Never']);
  openSheet({
    cls: 'tall',
    html: `
      <div class="sheet-top"><div class="sheet-head"><h3>${esc(ex.name)}</h3><span class="head-acts"><button class="btn sm" data-a="custom-edit" data-id="${esc(id)}">Edit</button><button class="btn sm" data-a="sheet-close">Close</button></span></div>
        <div class="ex-sub">${badge(ex.cat)}<span>${esc([ex.muscle, ex.equip].filter(Boolean).join(' · '))}</span>${ex.builtin ? (ex.edited ? '<span class="tag">Edited</span>' : '') : '<span class="tag">Custom</span>'}</div></div>
      <div class="sheet-scroll">
        ${ex.cue ? `<p class="cue">${esc(ex.cue)}</p>` : ''}
        <div class="figs${figs.length > 3 ? ' four' : ''}">${figs.map(([l, v]) => `<div><b>${esc(v)}</b><span>${l}</span></div>`).join('')}</div>
        ${next ? `<div class="coach"><div class="coach-t"><span><b>Next time, aim for</b> ${esc(next.text)}</span><small>${esc(next.note)}</small></div></div>` : ''}
        ${chart}
        <div class="sub-h">History</div>
        ${ss.length ? `<ul class="hist-mini">${ss.map((s) => `<li><div><b>${esc(s.w.title)}</b><span>${fmtDate(s.at, { year: true })}</span></div><p>${esc(fmtSets(s.sets))}</p>${s.we.note ? `<p class="hist-note">${esc(s.we.note)}</p>` : ''}</li>`).join('')}</ul>` : '<p class="empty">Not logged yet. It will show up here after your first set.</p>'}
        <div class="stack">
          ${act ? `<button class="btn primary big" data-a="ex-add-live" data-id="${esc(id)}">Add to workout in progress</button>` : ''}
          ${ex.builtin ? '' : `<button class="btn danger-text" data-a="custom-del" data-id="${esc(id)}">Remove from library</button>`}
        </div>
      </div>`,
  });
}
on('ex-detail', (el) => openExercise(el.dataset.id));
on('ex-detail-close', (el) => { closeSheet(); openExercise(el.dataset.id); });
on('ex-add-live', (el) => {
  const act = activeWorkout();
  if (!act) return;
  addExercise(act, el.dataset.id);
  closeSheet();
  ui.openId = act.id;
  go('log');
  toast('Added to your workout');
});
on('custom-edit', (el) => { const ex = getEx(el.dataset.id); closeSheet(); openCustomForm({ ex, onSave: () => { render(); openExercise(ex.id); } }); });
on('ex-reset', async (el) => {
  const o = originalEx(el.dataset.id);
  const ok = await confirmBox({
    title: 'Reset to original?',
    body: `It goes back to “${o.name}”: ${[CATS[o.cat].name, TYPES[o.type].name, o.muscle, o.equip].filter(Boolean).join(' · ')}. All your logged sets stay.`,
    ok: 'Reset',
  });
  if (!ok) return;
  deleteCustom(o.id);
  closeSheet();
  render();
  openExercise(o.id);
  toast('Back to the original');
});
on('custom-del', async (el) => {
  const ex = getEx(el.dataset.id);
  const n = sessions(ex.id).length;
  const ok = await confirmBox({ title: `Remove “${ex.name}”?`, body: n ? `It stays in the ${plural(n, 'workout')} where you logged it, but won't be offered when adding exercises.` : 'It will no longer be offered when adding exercises.', ok: 'Remove', danger: true });
  if (!ok) return;
  ex.archived = true;
  saveCustom(ex);
  closeSheet();
  render();
  toast('Removed from library');
});

// ── Exercises list (Library tab) ──
export function exercisesPanel() {
  return `
    <div class="row">
      <label class="search grow">${icons.search}<input type="search" value="${esc(ui.q)}" placeholder="Search name, muscle or equipment" data-i="ex-q" autocomplete="off" autocapitalize="off" aria-label="Search exercises"></label>
      <button class="btn" data-a="custom-new">${icons.plus}Custom</button>
    </div>
    <div id="ex-cats">${catPills(ui.cat, 'ex-cat')}</div>
    <div id="ex-list">${exList()}</div>`;
}
function exList() {
  const list = filterExercises(ui.q, ui.cat);
  if (!list.length) return '<p class="empty">No exercises match. Try a different search or category, or add a custom exercise.</p>';
  return `<div class="count">${plural(list.length, 'exercise')}</div><div class="card list">${list.map((x) => exRow(x, 'ex-detail')).join('')}</div>`;
}
onInput('ex-q', (el) => { ui.q = el.value; document.getElementById('ex-list').innerHTML = exList(); });
on('ex-cat', (el) => { ui.cat = el.dataset.cat; document.getElementById('ex-cats').innerHTML = catPills(ui.cat, 'ex-cat'); document.getElementById('ex-list').innerHTML = exList(); });
