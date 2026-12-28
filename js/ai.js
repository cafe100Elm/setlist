// The AI helper: four small jobs done by Claude through the app's own server
// (firebase/functions), which holds the key. For people who are signed in and let in.
//   1. Quick log: "3 sets of 10 bench at 135" → sets in the workout
//   2. Next-weight tips: when to add weight or reps, from the person's history
//   3. Workout builder: today's workout from muscles not trained lately
//   4. Weekly recap: a short note on the week, and how it compares with friends
// The rules here:
//  - Nothing is sent until the person has read what is sent and said yes (settings.ai).
//  - Only what a job needs goes: exercise names, sets, dates as "days ago", totals. Never
//    names (friends go as "Friend 1"), notes, email or ids.
//  - Every answer is checked against this person's own exercises and sensible limits,
//    and nothing goes into the log until they tap a button.
import cfg from './firebase-config.js';
import { state, uid, getEx, exOf, allExercises, activeWorkout, saveWorkout, saveRoutine, kvGet, kvSet } from './store.js';
import { ui, on, onChange, onSubmit, openSheet, closeSheet, go, render, toast, confirmBox, setSetting, icons, primeAudio } from './core.js';
import { TYPES, norm } from './lib.js';
import { sessions, pace, wVol, wSets } from './stats.js';
import { esc, num, fmtDate, fmtSets, plural, clock, isIOS, isStandalone, startOfDay, startOfWeek, addDays, dayKey } from './util.js';
import { startWorkout, blank, typeKeys, newRecords, oddNumbers } from './workout.js';
import { coach, timeChip } from './coach.js';
import { REGIONS, regionsOf, worked } from './bodymap.js';
import { openPicker } from './exercises.js';
import { insightFriends, friendLog } from './social.js';
import { isMember, syncUser } from './sync.js';
import * as cloud from './cloud.js';

// Available to this person at all (the Settings switch shows), and switched on
// (state.sync.last = this phone has synced before, so it shows at once on opening, while sign-in is still finishing)
export const aiAvailable = () => !!cfg.aiUrl && !!state.sync.on && (!!state.sync.last || isMember());
export const aiOn = () => aiAvailable() && state.settings.ai !== false;

const DAY = 864e5;
const daysAgo = (ts) => Math.max(0, Math.round((startOfDay(Date.now()) - startOfDay(ts)) / DAY));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

// ── Asking ──
const SAY = {
  signed_out: 'Sign in again in Settings to use the AI helper.',
  not_member: 'The AI helper works once a friend has accepted you.',
  over_limit: "You've used all your AI requests for this month. They start again on the 1st.",
  budget_spent: 'The AI helper has reached its monthly limit for everyone. It starts again on the 1st.',
  off: 'The AI helper is switched off right now.',
  resting: 'The AI helper is unavailable right now. The rest of Setlist works as usual.',
  declined: "The AI helper couldn't answer that one. Try wording it differently.",
  no_answer: "That didn't come back with a usable answer. Try again.",
};
async function ask(task, data) {
  for (let i = 0; i < 24 && !syncUser() && navigator.onLine !== false; i++) await new Promise((r) => setTimeout(r, 250)); // just opened: sign-in may still be finishing
  if (navigator.onLine === false || !syncUser()) throw new Error('The AI helper needs a connection. Try again when you are back online.');
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 100000);
  let res, body;
  try {
    res = await fetch(cfg.aiUrl, { method: 'POST', signal: stop.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + await cloud.idToken() }, body: JSON.stringify({ task, data }) });
    body = await res.json();
  } catch (e) { throw new Error("Couldn't reach the AI helper. Check your connection and try again."); } finally { clearTimeout(timer); }
  if (!res.ok || !body.result) throw new Error(SAY[body.error] || 'The AI helper is busy. Try again in a minute.');
  return body.result;
}

// Read this once before anything is sent
async function allowed() {
  if (state.settings.ai) return true;
  const yes = await confirmBox({
    title: 'Use the AI helper?', ok: 'Turn it on', cancel: 'Not now',
    body: 'It sends the workout details a request needs (exercises, sets, weekly totals, and what you type) to Claude, an AI service made by Anthropic. The recap also uses totals from friends you follow, without their names. Your name, email and notes are not sent. AI can be wrong, so check what it suggests. You can turn it off in Settings.',
  });
  if (yes) setSetting('ai', true);
  return yes;
}

// ── The sheet all four share ──
let S = null; // { kind, sheet, ... } while one is open
function open(kind, title, extra = {}) {
  const me = { kind, title, ...extra };
  me.sheet = openSheet({ cls: 'tall ai', html: '', onClose: () => { stopMic(); if (S === me) S = null; } });
  S = me;
  return me;
}
const show = (me, html, foot = '') => {
  if (S !== me) return; // closed while waiting for an answer
  me.sheet.set(`<div class="sheet-top"><div class="sheet-head"><h3>${esc(me.title)}</h3><button class="btn sm" data-a="sheet-close">Close</button></div></div><div class="sheet-scroll">${html}</div>${foot ? `<div class="ai-foot">${foot}</div>` : ''}`);
};
const waiting = (me, text) => show(me, `<div class="ai-wait" role="status"><i></i><p>${esc(text)}</p></div>`);
const failed = (me, e, retry) => show(me, `<p class="sync-note" role="alert">${esc(e.message)}</p><button class="btn big" data-a="${retry}">Try again</button>`);
const FINE = '<p class="muted small">Written by AI from your log. It can be wrong, so go by how you feel.</p>';

// ── 1. Quick log ──
const Mic = window.SpeechRecognition || window.webkitSpeechRecognition;
// In an iPhone or iPad home-screen app the browser's listening feature is unreliable; the keyboard's own microphone works there
const canListen = !!Mic && !(isIOS() && isStandalone());
let mic = null;
function stopMic() { if (mic) { const m = mic; mic = null; m.onend = m.onresult = m.onerror = null; try { m.stop(); } catch (e) { /* already stopped */ } } }

on('ai-log', async () => {
  if (!(await allowed())) return;
  logForm(open('log', 'Quick log', { said: '' }));
});
function logForm(me, note = '') {
  show(me, `
    <form data-s="ai-say" class="stack"><label class="fld"><span>What did you do?</span>
      <textarea id="ai-said" name="said" rows="3" maxlength="600" enterkeyhint="done" placeholder="3 sets of 10 bench at 135">${esc(me.said)}</textarea></label>
      ${canListen ? `<button type="button" class="btn big" data-a="ai-mic" id="ai-mic" aria-pressed="false">${icons.mic}<span>Say it</span></button>` : '<p class="muted small">To say it instead, tap the box, then the microphone on your keyboard.</p>'}
      <p class="sync-note" id="ai-note" role="status"${note ? '' : ' hidden'}>${esc(note)}</p>
      <button class="btn primary big">Fill in my sets</button></form>
    <p class="muted small">Several at once is fine: "leg press 3 by 12 at 200, then 20 minutes on the bike". You check it before anything is added.</p>`);
  setTimeout(() => { const t = document.getElementById('ai-said'); if (t && S === me) t.focus(); }, 60);
}
const micNote = (text) => { const n = document.getElementById('ai-note'); if (n) { n.textContent = text; n.hidden = !text; } };
function micLook(active) {
  const b = document.getElementById('ai-mic');
  if (b) { b.classList.toggle('on', active); b.setAttribute('aria-pressed', active); b.querySelector('span').textContent = active ? 'Listening… tap to stop' : 'Say it'; }
}
on('ai-mic', () => {
  if (mic) { stopMic(); micLook(false); return; }
  const box = document.getElementById('ai-said');
  const before = box.value.trim() ? box.value.trim() + ' ' : '';
  const m = new Mic();
  m.lang = 'en-US'; m.interimResults = true; m.continuous = false;
  m.onresult = (e) => { box.value = (before + [...e.results].map((r) => r[0].transcript).join('')).slice(0, 600); };
  m.onerror = (e) => micNote(/not-allowed|service/.test(e.error) ? 'The microphone is blocked for Setlist. Type it, or use the microphone on your keyboard.' : "I didn't catch that. Try again, or type it.");
  m.onend = () => { mic = null; micLook(false); };
  micNote('');
  mic = m;
  try { m.start(); micLook(true); } catch (e) { mic = null; micNote("Couldn't start the microphone. Type it instead."); }
});

const HOW = { wr: 'weight and reps', r: 'reps', t: 'seconds held', c: 'miles and minutes', wd: 'weight and distance', tm: 'minutes' };
const entry = (e) => `${e.name} | ${HOW[e.type] || HOW.wr}`;
onSubmit('ai-say', async (form) => {
  const me = S;
  const said = form.said.value.trim();
  if (!me || !said) { micNote('Type or say what you did first.'); return; }
  stopMic();
  me.said = said;
  waiting(me, 'Working out your sets…');
  const all = allExercises();
  const act = activeWorkout();
  const here = act ? act.exercises.map(exOf) : [];
  const often = all.map((e) => ({ e, n: sessions(e.id).length })).filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, 40).map((x) => x.e);
  const top = new Set(often.map((e) => e.id));
  try {
    const r = await ask('log', { said, inWorkout: here.map(entry), often: often.map(entry), library: all.filter((e) => !top.has(e.id)).slice(0, 400).map(entry) });
    const byName = new Map(all.concat(here).map((e) => [norm(e.name), e]));
    me.items = (Array.isArray(r.items) ? r.items : []).slice(0, 12).map((it) => {
      const ex = it.known ? byName.get(norm(String(it.exercise).split(' | ')[0])) : null;
      return { said: String(it.exercise || '').slice(0, 60), exId: ex ? ex.id : null, raw: Array.isArray(it.sets) ? it.sets : [] };
    }).filter((it) => it.raw.length);
    if (!me.items.length) { logForm(me, r.unclear || "I couldn't find any sets in that. Try \"3 sets of 10 bench at 135\"."); return; }
    me.unclear = r.unclear || '';
    logCheck(me);
  } catch (e) { logForm(me, e.message); }
});
// The answer's numbers → sets of the kind this exercise records
function toSets(ex, raw) {
  const keys = typeKeys(ex), fields = (TYPES[ex.type] || TYPES.wr).fields;
  const out = [];
  for (const g of raw) {
    const s = blank();
    if (keys.includes('w') && isNum(g.weight)) s.w = Math.round(Math.min(g.weight, 2000) * 4) / 4;
    if (keys.includes('r') && isNum(g.reps)) s.r = Math.round(Math.min(g.reps, 1000));
    if (keys.includes('d') && isNum(g.miles)) s.d = Math.round(Math.min(g.miles, 200) * 100) / 100;
    if (keys.includes('t')) { const sec = (isNum(g.minutes) ? g.minutes * 60 : 0) + (isNum(g.seconds) ? g.seconds : 0); if (sec) s.t = Math.round(Math.min(sec, 86400)); }
    if (keys.every((k) => s[k] == null)) continue; // nothing in it this exercise records
    // Everything it needs was said: a finished set. (Cardio: minutes or miles is enough.)
    s.done = fields.includes('m') || keys.every((k) => s[k] != null);
    for (let i = clamp(Math.round(g.count) || 1, 1, 20); i > 0 && out.length < 20; i--) out.push({ ...s });
  }
  return out;
}
function logCheck(me) {
  let ready = 0;
  const rows = me.items.map((it, i) => {
    const ex = it.exId && getEx(it.exId);
    const sets = ex ? toSets(ex, it.raw) : [];
    if (sets.length) ready++;
    const short = sets.some((s) => !s.done);
    return `<div class="ai-item"><div class="ai-item-t">
        <b>${esc(ex ? ex.name : it.said)}</b>
        ${ex ? `<span>${sets.length ? `${plural(sets.length, 'set')}: ${esc(sets.map((x) => (x.w == null && x.r && ex.type === 'wr' ? plural(x.r, 'rep') : fmtSets([x]))).join(' · '))}` : 'Those numbers don\'t fit how this exercise is logged.'}</span>` : '<span>Not in your library. Choose the exercise you meant.</span>'}
        ${short ? `<small>${sets.some((s) => s.w == null && typeKeys(ex).includes('w')) ? 'No weight given' : 'A number is missing'}, so these are left for you to tick.</small>` : ''}</div>
      <button class="btn sm" data-a="ai-swap" data-i="${i}">${ex ? 'Change' : 'Choose'}</button>
      <button class="icon-btn sm" data-a="ai-drop" data-i="${i}" aria-label="Leave out ${esc(ex ? ex.name : it.said)}">${icons.x}</button></div>`;
  }).join('');
  const act = activeWorkout();
  show(me, `<p class="muted">You said: "${esc(me.said)}"</p><div class="ai-list">${rows}</div>${me.unclear ? `<p class="sync-note">${esc(me.unclear)}</p>` : ''}
    <p class="muted small">${act ? `Goes into ${esc(act.title)}.` : 'This starts a new workout.'} You can change any number afterwards.</p>`,
  `<button class="btn" data-a="ai-again">Say it again</button><button class="btn primary grow" data-a="ai-add"${ready ? '' : ' disabled'}>${act ? 'Add to workout' : 'Start with these'}</button>`);
}
on('ai-again', () => { if (S && S.kind === 'log') logForm(S); });
on('ai-drop', (el) => { const me = S; me.items.splice(+el.dataset.i, 1); if (me.items.length) logCheck(me); else logForm(me); });
on('ai-swap', (el) => { const me = S, it = me.items[+el.dataset.i]; openPicker({ title: 'Which exercise?', onPick: (id) => { it.exId = id; logCheck(me); } }); });
on('ai-add', () => {
  const me = S;
  const w = activeWorkout() || startWorkout({});
  if (!w) return;
  let done = 0, first = -1;
  for (const it of me.items) {
    const ex = it.exId && getEx(it.exId);
    const sets = ex ? toSets(ex, it.raw) : [];
    if (!sets.length) continue;
    let ei = w.exercises.findIndex((e) => e.exId === ex.id);
    if (ei < 0) { w.exercises.push({ exId: ex.id, name: ex.name, sets: [] }); ei = w.exercises.length - 1; }
    if (first < 0) first = ei;
    const we = w.exercises[ei];
    // Fill the sets still waiting (not warm-ups, nor one being timed) before adding more
    const free = we.sets.filter((s) => !s.done && s.kind !== 'w' && !s.run && !s.acc);
    for (const s of sets) {
      const spot = free.shift();
      if (spot) { for (const k of typeKeys(ex)) spot[k] = s[k]; spot.done = s.done; delete spot.sure; } else we.sets.push(s);
      if (s.done) done++;
    }
  }
  saveWorkout(w);
  primeAudio();
  closeSheet(me.sheet);
  ui.openId = w.id; ui.reorder = null;
  go('log');
  const card = document.getElementById('ex-' + first);
  if (card) card.scrollIntoView({ block: 'center' });
  const odd = oddNumbers(w)[0];
  toast(odd ? `${odd.name}: ${odd.text}? ${odd.why[0].toUpperCase() + odd.why.slice(1)}. Tap the number to fix it.` : done ? `${plural(done, 'set')} logged` : 'Added. Tap ✓ on each set', odd ? 5000 : 2600);
});

// ── 2. Next-weight tips ──
const ACT = { add_weight: 'Add weight', add_reps: 'Add reps', hold: 'Stay here', ease_off: 'Ease off' };
const hard = (sets) => sets.filter((s) => s.kind !== 'w');
// Earlier sessions with working sets, newest first (not the workout in progress)
const past = (ex) => { const act = activeWorkout(); return sessions(ex.id).filter((s) => (!act || s.w.id !== act.id) && hard(s.sets).length); };
const tippable = (ex) => ex && (ex.type === 'wr' || ex.type === 'r' || (ex.type === 't' && ex.cat !== 'y')) && past(ex).length > 0;
function tipList() {
  const act = activeWorkout();
  const now = act ? [...new Set(act.exercises.map((e) => e.exId))].map(getEx).filter(tippable) : [];
  if (now.length) return { list: now.slice(0, 12), live: true };
  // otherwise what they have been doing lately, most often first
  const n = new Map();
  for (const w of state.workouts) if (w.end && Date.now() - w.start < 42 * DAY) for (const e of w.exercises) n.set(e.exId, (n.get(e.exId) || 0) + 1);
  return { list: [...n].sort((a, b) => b[1] - a[1]).map(([id]) => getEx(id)).filter(tippable).slice(0, 10), live: false };
}
on('ai-tips', async () => { if (await allowed()) runTips(open('tips', 'What to add next')); });
on('ai-tips-go', () => { if (S) runTips(S); });
async function runTips(me) {
  const { list, live } = tipList();
  if (!list.length) { show(me, '<p class="muted">Tips need some history. Finish a workout or two with weights, then look here again.</p>'); return; }
  waiting(me, `Looking back over ${plural(list.length, 'exercise')}…`);
  const act = activeWorkout();
  const tops = list.map((ex) => Math.max(0, ...(past(ex)[0] ? hard(past(ex)[0].sets).map((s) => s.w || 0) : [])));
  try {
    const r = await ask('tips', { exercises: list.map((ex, i) => {
      const c = coach(ex, act);
      const used = [...new Set(sessions(ex.id).flatMap((s) => s.sets.map((x) => x.w)).filter(Boolean))].sort((a, b) => a - b).filter((w) => w >= tops[i] * 0.8 && w <= tops[i] * 1.2 + 10).slice(0, 12);
      return { i, name: ex.name, muscle: ex.muscle, records: HOW[ex.type], topWeight: tops[i] || null, usedWeights: used, rule: c ? `${c.text}. ${c.note}` : null, history: past(ex).slice(0, 6).map((s) => ({ daysAgo: daysAgo(s.at), sets: fmtSets(hard(s.sets)) })) };
    }) });
    const seen = new Set();
    me.tips = (Array.isArray(r.tips) ? r.tips : []).filter((t) => list[t.i] && ACT[t.action] && !seen.has(t.i) && seen.add(t.i)).map((t) => {
      const ex = list[t.i], top = tops[t.i];
      // Only show a target that makes sense: near their last weight, and in the direction the tip says
      const wOk = ex.type === 'wr' && top && isNum(t.weight) && t.weight >= top * 0.5 && t.weight <= Math.max(top * 1.15, top + 10)
        && (t.action === 'add_weight' ? t.weight > top : t.action === 'ease_off' ? t.weight <= top : t.weight === top);
      const reps = isNum(t.reps) && t.reps <= 50 ? Math.round(t.reps) : null;
      const last = past(ex)[0] ? hard(past(ex)[0].sets) : [];
      const even = last.every((s) => s.w === last[0].w); // the same weight on every set, so one target fits them all
      return { ex, action: t.action, w: wOk ? t.weight : null, r: ex.type === 'wr' && !wOk ? null : ex.type === 't' ? null : reps, why: String(t.why || ''), even };
    });
    if (!me.tips.length) throw new Error(SAY.no_answer);
    me.live = live; me.summary = String(r.summary || '');
    tipsShow(me);
  } catch (e) { failed(me, e, 'ai-tips-go'); }
}
function tipsShow(me) {
  const act = activeWorkout();
  show(me, `<p>${esc(me.summary)}</p><div class="ai-list">${me.tips.map((t, i) => {
    const target = t.w && t.r ? `${num(t.w)} lb × ${t.r}` : t.w ? `${num(t.w)} lb` : t.r ? `${plural(t.r, 'rep')}` : '';
    const last = past(t.ex)[0];
    const canUse = me.live && act && target && t.even && act.exercises.some((e) => e.exId === t.ex.id && e.sets.some((s) => !s.done && s.kind !== 'w'));
    return `<div class="ai-item"><div class="ai-item-t"><small class="ai-act">${ACT[t.action]}</small><b>${esc(t.ex.name)}</b>
      ${target ? `<span>${t.even ? 'Next' : 'Heaviest set'}: ${target}</span>` : ''}<small>${esc(t.why)}</small>${last ? `<small>Last: ${esc(fmtSets(last.sets))}</small>` : ''}</div>
      ${t.used ? '<span class="saved">✓ Set</span>' : canUse ? `<button class="btn sm" data-a="ai-use" data-i="${i}" aria-label="Use this for ${esc(t.ex.name)}">Use</button>` : ''}</div>`;
  }).join('')}</div>${FINE}`);
}
on('ai-use', (el) => {
  const me = S, t = me.tips[+el.dataset.i], w = activeWorkout();
  if (!w) return;
  for (const e of w.exercises) if (e.exId === t.ex.id) for (const s of e.sets) if (!s.done && s.kind !== 'w') { if (t.w) s.w = t.w; if (t.r) s.r = t.r; delete s.sure; }
  saveWorkout(w);
  t.used = true;
  tipsShow(me);
  render();
});

// ── 3. Workout builder ──
const TIMES = [20, 30, 45, 60];
on('ai-build', async () => {
  if (activeWorkout()) { toast('Finish your workout in progress first'); return; }
  if (!(await allowed())) return;
  const b = state.settings.budget;
  buildForm(open('build', "Build today's workout", { min: b || 45, wish: '' }));
});
function buildForm(me) {
  const times = [...new Set([...TIMES, me.min])].sort((a, b) => a - b);
  show(me, `<p class="muted">Picks exercises for the muscles you haven't trained lately.</p>
    <form data-s="ai-build" class="stack"><div class="fld"><span>Time you have</span><div class="pills" role="group" aria-label="Time you have">${times.map((t) => `<button type="button" class="pill${t === me.min ? ' on' : ''}" data-a="ai-min" data-v="${t}" aria-pressed="${t === me.min}">${t} min</button>`).join('')}</div></div>
    <label class="fld"><span>Anything to know? <i>(optional)</i></span><input name="wish" id="ai-wish" maxlength="200" value="${esc(me.wish)}" placeholder="Machines only, or go easy on shoulders" autocomplete="off" enterkeyhint="go"></label>
    <button class="btn primary big">Build it</button></form>`);
}
on('ai-min', (el) => { const me = S; me.wish = document.getElementById('ai-wish').value; me.min = +el.dataset.v; buildForm(me); });
onSubmit('ai-build', (form) => { S.wish = form.wish.value.trim(); S.avoid = null; runBuild(S); });
on('ai-build-go', () => { if (S) runBuild(S); });
on('ai-other', () => { S.avoid = S.picks.map((p) => p.ex.name); runBuild(S); });
on('ai-back', () => { if (S) buildForm(S); });
async function runBuild(me) {
  waiting(me, "Checking what you haven't trained lately…");
  const now = Date.now();
  const last = {};
  for (const w of state.workouts) if (w.end) for (const we of w.exercises) if (we.sets.some((s) => s.done)) { const ex = exOf(we); if ('mfb'.includes(ex.cat)) for (const r of regionsOf(ex.muscle)) last[r] = Math.max(last[r] || 0, w.start); }
  const { per } = worked(now - 14 * DAY, now + DAY);
  // Exercises to choose from: strength only, the ones they do most first, then the rest of the library
  const choices = allExercises().filter((e) => 'mfb'.includes(e.cat) && ['wr', 'r', 't'].includes(e.type) && regionsOf(e.muscle).length)
    .map((e) => ({ e, ss: sessions(e.id) })).sort((a, b) => b.ss.length - a.ss.length).slice(0, 160);
  try {
    const r = await ask('build', {
      minutes: me.min, maxSets: clamp(Math.floor((me.min * 60) / pace().sec), 4, 30), wish: me.wish || null, ...(me.avoid ? { avoid: me.avoid } : {}),
      muscles: Object.entries(REGIONS).map(([k, name]) => ({ name, daysSince: last[k] ? daysAgo(last[k]) : null, sets14: per[k] ? per[k].sets : 0 })),
      recent: state.workouts.filter((w) => w.end).slice(0, 5).map((w) => ({ daysAgo: daysAgo(w.start), exercises: w.exercises.map((e) => exOf(e).name).slice(0, 12) })),
      // number | name | muscles | equipment | times done, last time | hold
      choices: choices.map(({ e, ss }, i) => `${i} | ${e.name} | ${regionsOf(e.muscle).map((x) => REGIONS[x]).join(', ')} | ${e.equip || 'none'} | ${ss.length ? `${ss.length} times, last ${daysAgo(ss[0].at)} days ago` : '0 times'}${e.type === 't' ? ' | hold' : ''}`),
    });
    const seen = new Set();
    me.picks = (Array.isArray(r.exercises) ? r.exercises : []).filter((p) => choices[p.i] && !seen.has(p.i) && seen.add(p.i)).slice(0, 12).map((p) => {
      const ex = choices[p.i].e;
      const target = ex.type === 't' ? { t: clamp(Math.round(p.seconds) || 45, 10, 300) } : { r: clamp(Math.round(p.reps) || 10, 1, 30) };
      return { ex, sets: Array.from({ length: clamp(Math.round(p.sets) || 3, 1, 6) }, () => ({ ...target })) };
    });
    if (!me.picks.length) throw new Error(SAY.no_answer);
    me.name = String(r.title || 'Workout').slice(0, 40); me.why = String(r.why || '');
    buildShow(me);
  } catch (e) { failed(me, e, 'ai-build-go'); }
}
const asRoutine = (me) => ({ name: me.name, exercises: me.picks.map((p) => ({ exId: p.ex.id, name: p.ex.name, sets: p.sets.map((s) => ({ ...s })) })) });
function buildShow(me) {
  show(me, `<div class="ai-head"><h2>${esc(me.name)}</h2>${timeChip(asRoutine(me).exercises)}</div><p>${esc(me.why)}</p>
    <div class="ai-list">${me.picks.map((p, i) => {
    const s = p.sets[0];
    return `<div class="ai-item"><div class="ai-item-t"><b>${esc(p.ex.name)}</b><span>${plural(p.sets.length, 'set')} ${s.t ? `of ${clock(s.t)}` : `of ${s.r}`}</span><small>${esc(regionsOf(p.ex.muscle).map((x) => REGIONS[x]).join(', '))}${sessions(p.ex.id).length ? '' : ' · new to you'}</small></div>
      <button class="icon-btn sm" data-a="ai-cut" data-i="${i}" aria-label="Take out ${esc(p.ex.name)}">${icons.x}</button></div>`;
  }).join('')}</div>
    <div class="row"><button class="btn grow" data-a="ai-other">Try another</button><button class="btn grow" data-a="ai-back">Change time</button></div>${FINE}`,
  `<button class="btn" data-a="ai-keep">Save routine</button><button class="btn primary grow" data-a="ai-start">${icons.play}Start</button>`);
}
on('ai-cut', (el) => { const me = S; me.picks.splice(+el.dataset.i, 1); if (me.picks.length) buildShow(me); else buildForm(me); });
on('ai-start', () => { const me = S, r = asRoutine(me); closeSheet(me.sheet); startWorkout({ title: r.name, from: r }); });
on('ai-keep', () => { const me = S; saveRoutine({ id: uid(), desc: '', created: Date.now(), ...asRoutine(me) }); closeSheet(me.sheet); render(); toast('Saved to your routines'); });

// ── 4. Weekly recap ──
// Totals for the workouts between two times. detail: false when a friend shares summaries only.
function sum(list, from, to, detail = true) {
  const o = { workouts: 0, sets: 0, volume: 0, cardioMinutes: 0, yogaMinutes: 0 };
  for (const w of list) {
    if (!w.end || w.start < from || w.start >= to) continue;
    o.workouts++; o.sets += wSets(w); o.volume += wVol(w);
    for (const we of w.exercises) { const c = exOf(we).cat, k = c === 'c' ? 'cardioMinutes' : c === 'y' ? 'yogaMinutes' : null; if (k) for (const s of we.sets) if (s.done) o[k] += (s.t || 0) / 60; }
  }
  for (const k of ['volume', 'cardioMinutes', 'yogaMinutes']) o[k] = Math.round(o[k]);
  if (!detail) o.cardioMinutes = o.yogaMinutes = null;
  return o;
}
on('ai-recap', async () => {
  if (!(await allowed())) return;
  // On a Monday or Tuesday there is little to say about the new week yet
  runRecap(open('recap', 'Weekly recap', { back: (new Date().getDay() + 6) % 7 < 2 ? 1 : 0 }));
});
on('ai-week', (el) => { S.back = +el.dataset.v; runRecap(S); });
on('ai-recap-go', () => { if (S) runRecap(S); });
async function runRecap(me) {
  const now = Date.now(), from = addDays(startOfWeek(now), -7 * me.back), to = addDays(from, 7), prev = addDays(from, -7);
  const mine = sum(state.workouts, from, to);
  const friends = insightFriends().map((f) => { const l = friendLog(f.uid); return { real: f.name, ...sum(l.workouts, from, to, !l.summary) }; }).sort((a, b) => b.volume - a.volume).slice(0, 5);
  const usual = sum(state.workouts, addDays(from, -28), from);
  for (const k in usual) usual[k] = Math.round((usual[k] / 4) * 10) / 10;
  const records = state.workouts.filter((w) => w.end && w.start >= from && w.start < to).flatMap(newRecords).slice(0, 8).map((x) => ({ exercise: x.name, weight: x.w, reps: x.r, before: x.before }));
  const data = {
    week: mine, unfinished: me.back === 0, dayOfWeek: me.back ? 7 : ((new Date().getDay() + 6) % 7) + 1,
    ...(me.back ? { lastWeek: sum(state.workouts, prev, from) } : { lastWeekSamePoint: sum(state.workouts, prev, addDays(now, -7)) }),
    usualWeek: usual, newRecords: records, friends: friends.map(({ real, ...f }, i) => ({ name: `Friend ${i + 1}`, ...f })),
  };
  const cell = (v) => (v == null ? '<td class="muted">not shared</td>' : `<td>${num(v, 0)}</td>`);
  const line = (name, o, cls = '') => `<tr${cls}><th scope="row">${esc(name)}</th>${['workouts', 'volume', 'cardioMinutes', 'yogaMinutes'].map((k) => cell(o[k])).join('')}</tr>`;
  const table = `<div class="pills" role="group" aria-label="Which week">${[[0, 'This week'], [1, 'Last week']].map(([v, l]) => `<button class="pill${me.back === v ? ' on' : ''}" data-a="ai-week" data-v="${v}" aria-pressed="${me.back === v}">${l}</button>`).join('')}</div>
    <p class="muted">${fmtDate(from)} – ${fmtDate(addDays(to, -1))}</p>
    <div class="ai-table"><table><thead><tr><th></th><th>Workouts</th><th>Lb lifted</th><th>Cardio min</th><th>Yoga min</th></tr></thead><tbody>${line('You', mine, ' class="me"')}${friends.map((f) => line(f.real, f)).join('')}</tbody></table></div>`;
  const draw = (r) => {
    const names = (t) => esc(String(t || '').replace(/Friend (\d)(?!\d)/g, (m, n) => (friends[n - 1] ? friends[n - 1].real : m)));
    show(me, `${table}<div class="ai-note"><h2>${names(r.headline)}</h2><p>${names(r.note)}</p><p><b>Next:</b> ${names(r.next)}</p></div>
      ${friends.length ? '' : '<p class="muted small">Follow a friend and the recap compares your weeks.</p>'}${FINE}`);
  };
  if (!mine.workouts && !friends.some((f) => f.workouts)) { show(me, `${table}<p class="muted">No finished workouts in this week yet.</p>`); return; }
  // Same numbers as last time: show the same note again instead of asking twice
  const run = me.run = (me.run || 0) + 1; // switching weeks quickly: only the latest answer is drawn
  const key = 'ai-recap-' + me.back, sig = dayKey(from) + JSON.stringify(data);
  const old = await kvGet(key);
  if (me.run !== run) return;
  if (old && old.sig === sig) { draw(old.r); return; }
  show(me, `${table}<div class="ai-wait" role="status"><i></i><p>Writing your recap…</p></div>`);
  try {
    const r = await ask('recap', data);
    kvSet(key, { sig, r });
    if (me.run === run) draw(r);
  } catch (e) { if (me.run === run) show(me, `${table}<p class="sync-note" role="alert">${esc(e.message)}</p><button class="btn big" data-a="ai-recap-go">Try again</button>`); }
}

// ── Ways in ──
export function aiCard() {
  if (!aiOn()) return '';
  const act = activeWorkout();
  const tile = (a, name, sub) => `<button class="tile" data-a="${a}"><b>${name}</b><small>${sub}</small></button>`;
  return `<section class="card"><div class="card-h"><h2>AI helper</h2></div><div class="tiles">
    ${tile('ai-log', 'Quick log', 'Type or say your sets')}
    ${act ? '' : tile('ai-build', 'Build a workout', "For muscles you haven't hit lately")}
    ${tile('ai-tips', 'What to add next', act ? 'For this workout' : 'When to go up in weight or reps')}
    ${tile('ai-recap', 'Weekly recap', insightFriends().length ? 'Your week, and how friends compare' : 'Your week in a few lines')}
  </div></section>`;
}
export const aiLogButtons = () => (aiOn() ? `<div class="row"><button class="btn grow" data-a="ai-log">${icons.mic}Quick log</button><button class="btn grow" data-a="ai-tips">AI tips</button></div>` : '');
export const aiSetting = () => (aiAvailable() ? `<section id="sec-ai"><h4>AI helper</h4>
  <label class="toggle"><span><b>Use the AI helper</b><small>Quick log, tips, workout builder and weekly recap</small></span><input type="checkbox" data-c="ai-tog"${state.settings.ai !== false ? ' checked' : ''}><i></i></label>
  <p class="muted small">Each request sends the workout details it needs to Claude, an AI service made by Anthropic. The recap also uses totals from friends you follow, without their names. Your name, email and notes are not sent. Friends who follow you can include your shared totals in their own recap the same way.</p></section>` : '');
onChange('ai-tog', (el) => { setSetting('ai', el.checked); render(); });
