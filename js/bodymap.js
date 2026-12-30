// The body map: a front and back outline of the body, split into muscle groups.
//   • Worked: each group shaded by how many sets hit it in a chosen time range.
//   • Build a workout: tap groups (or Upper body / Lower body / Core) to list
//     the exercises that work them, tick some, and start.
// Shading is one blue scale, light to dark, with a key and numbers beside it:
// Nothing here relies on red against green, so it works with red-green colour blindness.
// Chosen groups in "Build" are orange with a thick outline (blue and orange stay
// distinct for red-green colour blindness).
import { state, getEx, exOf, allExercises, saveRoutine, uid } from './store.js';
import { ui, on, onChange, render, go, toast, promptBox, badge, icons } from './core.js';
import { sessions } from './stats.js';
import { norm, splitMuscles } from './lib.js';
import { esc, plural, fmtDate, startOfDay, addDays, dayKey } from './util.js';
import { startWorkout, addExercise } from './workout.js';
import { timeChip } from './coach.js';

// ── The muscle groups on the map ──
export const REGIONS = {
  neck: 'Neck', traps: 'Traps', shoulders: 'Shoulders', chest: 'Chest', biceps: 'Biceps', triceps: 'Triceps',
  forearms: 'Forearms', abs: 'Abs', obliques: 'Obliques', upperBack: 'Upper back', lats: 'Lats', lowerBack: 'Lower back',
  glutes: 'Glutes', hipFlexors: 'Hip flexors', adductors: 'Inner thighs', quads: 'Quads', hamstrings: 'Hamstrings', calves: 'Calves',
};
export const GROUPS = {
  upper: { name: 'Upper body', regions: ['chest', 'shoulders', 'lats', 'upperBack', 'traps', 'biceps', 'triceps', 'forearms', 'neck'], pick: ['chest', 'lats', 'upperBack', 'shoulders', 'biceps', 'triceps'] },
  lower: { name: 'Lower body', regions: ['quads', 'hamstrings', 'glutes', 'adductors', 'hipFlexors', 'calves'], pick: ['quads', 'hamstrings', 'glutes', 'calves'] },
  core: { name: 'Core', regions: ['abs', 'obliques', 'lowerBack'], pick: ['abs', 'obliques', 'lowerBack'] },
};
// Used for a suggestion when the person has never done anything for that group
const STARTER = {
  chest: 'chest-press-machine', lats: 'lat-pulldown', upperBack: 'seated-row', shoulders: 'shoulder-press-machine', biceps: 'bicep-curl',
  triceps: 'tricep-pushdown', quads: 'leg-press', hamstrings: 'leg-curl', glutes: 'hip-thrust', calves: 'calf-machine',
  abs: 'cable-crunch', obliques: 'side-plank', lowerBack: 'back-extension',
};

// An exercise's muscle (the library's words, or whatever someone typed for their
// own exercise) → the groups it lights up. Anything not listed is "not on the map".
const MAP = {
  quads: ['quads'], quadriceps: ['quads'], hamstrings: ['hamstrings'], hamstring: ['hamstrings'], calves: ['calves'], calf: ['calves'],
  glutes: ['glutes'], glute: ['glutes'], adductors: ['adductors'], abductors: ['glutes'], 'inner thighs': ['adductors'],
  legs: ['quads', 'hamstrings', 'glutes', 'calves'], 'lower body': ['quads', 'hamstrings', 'glutes', 'calves'],
  chest: ['chest'], pecs: ['chest'], shoulders: ['shoulders'], shoulder: ['shoulders'], delts: ['shoulders'],
  lats: ['lats'], back: ['upperBack', 'lats'], 'upper back': ['upperBack'], 'mid back': ['upperBack'],
  triceps: ['triceps'], biceps: ['biceps'], arms: ['biceps', 'triceps'],
  core: ['abs', 'obliques'], abs: ['abs'], abdominals: ['abs'], obliques: ['obliques'],
  'lower back': ['lowerBack'], spine: ['upperBack', 'lowerBack'], traps: ['traps'],
  grip: ['forearms'], forearms: ['forearms'], neck: ['neck'], hips: ['hipFlexors', 'glutes'], 'hip flexors': ['hipFlexors'],
};
// Several groups ("Chest, Triceps") light up all of theirs, each once.
export const regionsOf = (muscle) => MAP[norm(muscle)] || [...new Set(splitMuscles(muscle).flatMap((m) => MAP[norm(m)] || []))];
const STRENGTH = new Set(['m', 'f', 'b']);

// ── Drawing ──
// Each shape: [group or '' for plain body, path]. Shapes marked 'c' sit on the
// centre line; the rest are drawn for the right side and mirrored for the left.
const HEAD = ['', 'c', 'M100 10c10 0 16 8 16 19s-6 21-16 21-16-10-16-21 6-19 16-19z'];
const HAND = ['', 'r', 'M149 214q11 0 11 12-1 14-8 16-7-2-7-14 0-12 4-14z'];
const FOOT = ['', 'r', 'M112 386q10-1 15 4 2 8-6 9h-10q-5-2-4-7 1-5 5-6z'];
const KNEE = ['', 'r', 'M117 294c5 0 8 4 8 8s-3 8-8 8-8-4-8-8 3-8 8-8z'];
const FOREARM = ['forearms', 'r', 'M150 150q10 6 12 24 0 22-5 38h-8q-5-20-5-40 1-14 6-22z'];
const DELT = ['shoulders', 'r', 'M133 63q19 0 24 17 3 14-3 26-6-10-14-16-9-8-11-18z'];
const FRONT = [
  HEAD,
  ['neck', 'r', 'M101 49h6l3 13-9 5z'],
  ['traps', 'r', 'M109 54q10 7 24 9-6 3-14 4-6-3-9-8z'],
  DELT,
  ['chest', 'r', 'M101 70h28q8 9 9 23-5 13-21 15-10 0-16-4z'],
  ['biceps', 'r', 'M142 97q12 6 14 22 0 18-6 27-9-6-10-22-1-16 2-27z'],
  FOREARM, HAND,
  // six-pack: three blocks and a lower one, each side of the centre line
  ['abs', 'r', 'M101.5 112h10q2 0 2 2v12q0 2-2 2h-10z'],
  ['abs', 'r', 'M101.5 131h10q2 0 2 2v12q0 2-2 2h-10z'],
  ['abs', 'r', 'M101.5 150h10q2 0 2 2v12q0 2-2 2h-10z'],
  ['abs', 'r', 'M101.5 169h11q2 0 1.5 2-1 13-12.5 20z'],
  ['obliques', 'r', 'M117 111q8-2 15-6 4 26 0 50-3 17-14 30h-2z'],
  ['obliques', 'r', 'M131 96l5 3-2 6-5-1zm1 10 4 2-1 6-4-1z'],
  ['hipFlexors', 'r', 'M106 196q10-6 21-14 3 9-2 18-8 6-17 9z'],
  ['adductors', 'r', 'M101.5 214q5-4 10-3-2 26-4 50-6-12-6-30z'],
  ['quads', 'r', 'M114 208q8-5 14 1 3 30-3 60-3 12-7 18-6-14-6-40 0-24 2-39z'],
  ['quads', 'r', 'M131 202q8 9 8 34 0 30-8 54l-5-1q5-26 5-52 0-20 0-35z'],
  ['quads', 'r', 'M108 266q8 4 10 20-2 8-9 6-4-8-3-17z'],
  KNEE,
  ['calves', 'r', 'M111 312q10-4 15 6 2 20-2 42l-4 22h-6q-4-22-5-44 0-20 2-26z'],
  FOOT,
];
const BACK = [
  HEAD,
  ['neck', 'r', 'M101 49h6l1 5h-7z'],
  ['traps', 'r', 'M101 51h6q6 9 27 13-14 8-21 22-6 14-12 36z'],
  DELT,
  ['upperBack', 'r', 'M114 90q7-14 21-20 6 12 4 28-12 4-24 11z'],
  ['lats', 'r', 'M116 113q12-6 24-11 3 26-6 48-10 16-25 26l-2-6q8-26 9-57z'],
  ['triceps', 'r', 'M142 97q14 4 16 24 0 18-6 26-4-9-5-18-2 10-5 16-4-12-4-26 1-15 4-22z'],
  FOREARM, HAND,
  ['lowerBack', 'r', 'M101.5 126q4-2 6 0 4 28 4 56l-10 2z'],
  ['glutes', 'r', 'M101.5 188q18-9 30 3 7 15-1 29-13 8-27 3-3-14-2-35z'],
  ['hamstrings', 'r', 'M103 228q8 1 14 4 2 30 0 58h-8q-6-28-6-62z'],
  ['hamstrings', 'r', 'M120 230q10-4 16 4 0 30-8 56l-7 1q2-30-1-61z'],
  KNEE,
  ['calves', 'r', 'M108 310q8-5 11 2 0 22-4 40h-5q-4-20-2-42z'],
  ['calves', 'r', 'M121 309q8-2 8 10 0 20-7 35h-4q2-22 3-45z'],
  ['calves', 'r', 'M110 356q6 4 12 0l-3 28h-6z'],
  FOOT,
];
const MIRROR = 'translate(200 0) scale(-1 1)';
// The plain body underneath, so the muscles read as one figure rather than loose pieces
const SILHOUETTE = [
  ['', 'c', 'M88 56h24q22 3 28 14l-3 34q-3 42-5 76 3 16 0 32H68q-3-16 0-32-2-34-5-76l-3-34q6-11 28-14z'],
  ['', 'r', 'M136 66q23 0 24 32l2 52q4 30-1 64h-16q-6-32-6-64l-5-46z'],
  ['', 'r', 'M100 200l34-6q8 42-1 104 3 42-8 86h-16q-6-42-4-76-6-52-5-108z'],
];

// fill: group → level 0–4 (worked) · sel: Set of chosen groups (build) · focus: one group outlined
// tap: action name for taps on a group (none = a picture only)
export function bodySvg({ fill = {}, sel = null, focus = null, tap = null, labels = true } = {}) {
  const shape = ([r, side, d], dx) => {
    const cls = r ? `bm-r bm-l${fill[r] || 0}${sel && sel.has(r) ? ' bm-sel' : ''}${focus === r ? ' bm-focus' : ''}` : 'bm-body';
    const attrs = r && tap ? ` data-a="${tap}" data-r="${r}" role="button" aria-label="${REGIONS[r]}"` : '';
    const one = (t) => `<path class="${cls}" d="${d}"${t ? ` transform="${t}"` : ''}${attrs}/>`;
    return side === 'c' ? one('') : one('') + one(MIRROR);
  };
  const fig = (list, x, label) => `<g transform="translate(${x} 0)">${SILHOUETTE.map((s) => shape(s)).join('')}${list.map((s) => shape(s)).join('')}${labels ? `<text x="100" y="416" class="bm-cap">${label}</text>` : ''}</g>`;
  return `<svg class="bm-svg" viewBox="0 0 420 ${labels ? 424 : 404}" role="img" aria-label="Body map, front and back">${fig(FRONT, 0, 'Front')}${fig(BACK, 220, 'Back')}</svg>`;
}

// ── Worked: sets per group in a time range ──
const RANGES = [['7', 'Week'], ['30', 'Month'], ['90', '3 months'], ['custom', 'Custom']];
const B = () => (ui.bm ||= { mode: 'worked', range: '7', from: null, to: null, sel: [], picks: [], group: null, focus: null });
export function rangeOf() {
  const b = B();
  const today = startOfDay(Date.now());
  if (b.range !== 'custom') { const n = +b.range; return { from: addDays(today, 1 - n), to: addDays(today, 1), days: n }; }
  const parse = (s, dflt) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ''); return m ? new Date(+m[1], m[2] - 1, +m[3]).getTime() : dflt; };
  let from = parse(b.from, addDays(today, -29)), to = parse(b.to, today);
  if (to < from) [from, to] = [to, from];
  return { from, to: addDays(to, 1), days: Math.round((addDays(to, 1) - from) / 864e5) };
}
// → { per: {group: {sets, ex: Map name→sets}}, off: Map muscle→sessions (not on the map), n: workouts }
export function worked(from, to, workouts = state.workouts) {
  const per = {}, off = new Map();
  let n = 0;
  for (const w of workouts) {
    if (!w.end || w.start < from || w.start >= to) continue;
    n++;
    for (const we of w.exercises) {
      const ex = exOf(we);
      const sets = we.sets.filter((s) => s.done && s.kind !== 'w').length;
      if (!sets) continue;
      const rs = STRENGTH.has(ex.cat) ? regionsOf(ex.muscle) : [];
      if (!rs.length) { const k = ex.cat === 'c' ? 'Cardio' : ex.cat === 'y' ? 'Stretching and yoga' : ex.muscle || 'Other'; off.set(k, (off.get(k) || 0) + 1); continue; }
      for (const r of rs) {
        const o = (per[r] ||= { sets: 0, ex: new Map() });
        o.sets += sets;
        o.ex.set(ex.name, (o.ex.get(ex.name) || 0) + sets);
      }
    }
  }
  return { per, off, n };
}
// Shade by sets a week, so a month and a week read the same way. 10+ a week is a solid amount for most people.
export const STEPS = [[3, '1–2'], [6, '3–5'], [10, '6–9'], [Infinity, '10+']];
export const level = (sets, days) => {
  if (!sets) return 0;
  const wk = (sets * 7) / Math.max(1, days);
  return 1 + STEPS.findIndex(([lim]) => wk < lim);
};
export const keyHtml = (title = 'Sets a week') => `<div class="bm-key"><span>${title}</span><div><i class="bm-l0"></i><small>0</small>${STEPS.map(([, l], i) => `<i class="bm-l${i + 1}"></i><small>${l}</small>`).join('')}</div></div>`;

function workedPanel() {
  const b = B();
  const { from, to, days } = rangeOf();
  const { per, off, n } = worked(from, to);
  const fill = {};
  for (const r in per) fill[r] = level(per[r].sets, days);
  const rows = Object.entries(per).sort((a, c) => c[1].sets - a[1].sets);
  const none = Object.keys(REGIONS).filter((r) => !per[r]);
  const max = rows.length ? rows[0][1].sets : 1;
  const f = b.focus && per[b.focus];
  return `
    <div class="pills bm-ranges">${RANGES.map(([k, l]) => `<button class="pill${b.range === k ? ' on' : ''}" data-a="bm-range" data-v="${k}" aria-pressed="${b.range === k}">${l}</button>`).join('')}</div>
    ${b.range === 'custom' ? `<div class="row bm-dates"><label class="fld"><span>From</span><input type="date" data-c="bm-from" value="${dayKey(from)}"></label><label class="fld"><span>To</span><input type="date" data-c="bm-to" value="${dayKey(to - 1)}"></label></div>` : ''}
    <section class="card bm-card">
      <div class="card-h"><h2>${fmtDate(from)} – ${fmtDate(to - 1)}</h2><span class="muted">${plural(n, 'workout')}</span></div>
      <div class="bm-wrap">${bodySvg({ fill, focus: b.focus, tap: 'bm-focus' })}</div>
      ${keyHtml()}
      <p class="bm-say" aria-live="polite">${b.focus ? (f ? `<b>${REGIONS[b.focus]}:</b> ${plural(f.sets, 'set')} · ${[...f.ex].sort((a, c) => c[1] - a[1]).slice(0, 3).map(([nm, s]) => `${esc(nm)} (${s})`).join(', ')}` : `<b>${REGIONS[b.focus]}:</b> nothing in this range`) : 'Tap a muscle to see what worked it.'}</p>
    </section>
    ${rows.length ? `<section class="card"><div class="card-h"><h2>By muscle</h2><span class="muted">Sets, warm-ups left out</span></div>
      <div class="bm-list">${rows.map(([r, o]) => `<button class="bm-row${b.focus === r ? ' on' : ''}" data-a="bm-focus" data-r="${r}"><span class="bm-sw bm-l${fill[r]}"></span><b>${REGIONS[r]}</b><span class="bm-bar"><i style="width:${Math.max(4, (o.sets / max) * 100)}%"></i></span><em>${o.sets}</em></button>`).join('')}</div>
      ${none.length ? `<p class="muted small">Not worked: ${none.map((r) => REGIONS[r]).join(', ')}.</p>` : ''}
    </section>` : `<p class="hint center">No strength sets in this range.</p>`}
    ${off.size ? `<p class="hint">Not on the map: ${[...off].map(([k, v]) => `${esc(k)} (${plural(v, 'exercise')})`).join(', ')}. The map counts strength sets only.</p>` : ''}`;
}

// ── Build a workout ──
const exRegions = (e) => (STRENGTH.has(e.cat) ? regionsOf(e.muscle) : []);
function candidates(sel) {
  const want = new Set(sel);
  return allExercises()
    .filter((e) => exRegions(e).some((r) => want.has(r)))
    .map((e) => ({ e, n: sessions(e.id).length }))
    .sort((a, c) => c.n - a.n || a.e.name.localeCompare(c.e.name));
}
// One exercise per main group: the one this person does most, else a sensible starter
function suggest(groupKey) {
  const out = [];
  for (const r of GROUPS[groupKey].pick) {
    const best = candidates([r]).find((x) => !out.includes(x.e.id) && exRegions(x.e)[0] === r && x.n) || candidates([r]).find((x) => !out.includes(x.e.id) && x.n);
    const id = best ? best.e.id : STARTER[r];
    if (id && getEx(id) && !out.includes(id)) out.push(id);
  }
  return out;
}
function buildPanel() {
  const b = B();
  const sel = new Set(b.sel);
  const list = b.sel.length ? candidates(b.sel) : [];
  const picked = b.picks.map((id) => getEx(id)).filter(Boolean);
  return `
    <div class="pills bm-groups">${Object.entries(GROUPS).map(([k, g]) => `<button class="pill${b.group === k ? ' on' : ''}" data-a="bm-group" data-g="${k}" aria-pressed="${b.group === k}">${g.name}</button>`).join('')}${b.sel.length ? '<button class="pill" data-a="bm-clear">Clear</button>' : ''}</div>
    <section class="card bm-card">
      <div class="bm-wrap">${bodySvg({ sel, tap: 'bm-pick' })}</div>
      <p class="bm-say">${b.sel.length ? `<b>Chosen:</b> ${b.sel.map((r) => REGIONS[r]).join(', ')}` : 'Tap the muscles you want to train, or choose Upper body, Lower body or Core above.'}</p>
    </section>
    ${b.sel.length ? `<div class="count">${plural(list.length, 'exercise')} for ${b.sel.length === 1 ? REGIONS[b.sel[0]] : 'these muscles'}, most used first. Tap to add or remove.</div>
      <div class="card list bm-ex">${list.map(({ e, n }) => {
        const i = b.picks.indexOf(e.id) + 1;
        return `<div class="ex-row${i ? ' sel' : ''}"><button class="ex-row-main" data-a="bm-tick" data-id="${esc(e.id)}" aria-pressed="${!!i}"><span class="pick-mark">${i || ''}</span>
          <span class="ex-row-t"><b>${esc(e.name)}</b><small>${esc(exRegions(e).map((r) => REGIONS[r]).join(', '))}${n ? ` · ${plural(n, 'session')}` : ''}</small></span>${badge(e.cat)}</button></div>`;
      }).join('') || '<p class="empty">No exercises for these muscles yet.</p>'}</div>` : ''}
    ${picked.length ? `<div class="bm-foot">
      <div class="bm-foot-t"><b>${plural(picked.length, 'exercise')}</b>${timeChip(picked.map((e) => ({ exId: e.id, sets: lastSets(e) })))}</div>
      <button class="btn primary" data-a="bm-start">${icons.play}Start</button><button class="btn" data-a="bm-save">Save</button>
    </div>` : ''}`;
}
// A routine or estimate needs sets: as many as last time, else three
const lastSets = (e) => { const s = sessions(e.id)[0]; const n = s ? s.sets.length : 3; return Array.from({ length: n }, () => (e.type === 'r' || e.type === 'wr' ? { r: 10 } : e.type === 't' ? { t: 45 } : {})); };
function titleFor() {
  const b = B();
  if (b.group) return GROUPS[b.group].name;
  const names = b.sel.map((r) => REGIONS[r]);
  return names.length && names.length <= 3 ? names.join(' + ') : '';
}

export function bodyPanel() {
  const b = B();
  return `<div class="seg small bm-mode" role="tablist">
      <button class="${b.mode === 'worked' ? 'on' : ''}" data-a="bm-mode" data-v="worked" role="tab" aria-selected="${b.mode === 'worked'}">What I've worked</button>
      <button class="${b.mode === 'build' ? 'on' : ''}" data-a="bm-mode" data-v="build" role="tab" aria-selected="${b.mode === 'build'}">Build a workout</button>
    </div>
    ${b.mode === 'worked' ? workedPanel() : buildPanel()}`;
}

// ── Taps ──
on('bm-mode', (el) => { B().mode = el.dataset.v; render(); });
on('bm-range', (el) => { const b = B(); b.range = el.dataset.v; if (b.range === 'custom' && !b.from) { const t = startOfDay(Date.now()); b.from = dayKey(addDays(t, -29)); b.to = dayKey(t); } render(); });
onChange('bm-from', (el) => { B().from = el.value; render(); });
onChange('bm-to', (el) => { B().to = el.value; render(); });
on('bm-focus', (el) => { const b = B(); b.focus = b.focus === el.dataset.r ? null : el.dataset.r; render(); });
on('bm-pick', (el) => {
  const b = B(), r = el.dataset.r;
  const i = b.sel.indexOf(r);
  if (i < 0) b.sel.push(r); else b.sel.splice(i, 1);
  b.group = null;
  // drop ticked exercises that no longer work anything chosen
  const want = new Set(b.sel);
  b.picks = b.picks.filter((id) => exRegions(getEx(id) || {}).some((x) => want.has(x)));
  render();
});
on('bm-group', (el) => {
  const b = B(), g = el.dataset.g;
  if (b.group === g) { b.group = null; b.sel = []; b.picks = []; render(); return; }
  b.group = g; b.sel = [...GROUPS[g].regions]; b.picks = suggest(g);
  render();
  toast(`${plural(b.picks.length, 'exercise')} picked for you. Change any of them below.`, 3200);
});
on('bm-clear', () => { const b = B(); b.sel = []; b.picks = []; b.group = null; render(); });
on('bm-tick', (el) => { const b = B(), id = el.dataset.id; const i = b.picks.indexOf(id); if (i < 0) b.picks.push(id); else b.picks.splice(i, 1); render(); });
on('bm-start', () => {
  const b = B();
  const w = startWorkout({ title: titleFor() });
  if (!w) return;
  for (const id of b.picks) addExercise(w, id);
  b.picks = []; b.sel = []; b.group = null;
  render();
});
on('bm-save', async () => {
  const b = B();
  const name = await promptBox({ title: 'Save as routine', label: 'Routine name', value: titleFor(), ok: 'Save routine' });
  if (!name) return;
  saveRoutine({ id: uid(), name, desc: '', created: Date.now(), exercises: b.picks.map((id) => { const e = getEx(id); return { exId: id, name: e.name, sets: lastSets(e) }; }) });
  toast('Saved to your routines');
  render();
});
// From elsewhere (Insights): open the map in a given mode
on('bm-open', (el) => { B().mode = el.dataset.v || 'worked'; ui.lib = 'body'; go('library'); });
