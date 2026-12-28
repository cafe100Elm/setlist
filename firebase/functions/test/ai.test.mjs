// Checks the AI helper's gatekeeping on the pretend cloud: who may ask, what may be sent, and that the
// monthly limits hold even with many requests at once. No real project, no real Claude key.
// Run from firebase/functions: npm test   (needs Java, see CLAUDE.md, and .secret.local with ANTHROPIC_API_KEY=pretend)
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
const P = 'demo-setlist', URL_ = `http://127.0.0.1:5001/${P}/us-east1/ai`;
initializeApp({ projectId: P });
const db = getFirestore();
const month = new Date().toISOString().slice(0, 7);
const who = async (sub, verified = true) => {
  const r = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ postBody: 'providerId=google.com&id_token=' + encodeURIComponent(JSON.stringify({ sub, email: sub + '@example.com', email_verified: verified })), requestUri: 'http://localhost', returnSecureToken: true }) });
  const j = await r.json(); return { uid: j.localId, tok: j.idToken };
};
const ask = async (u, body, extra = {}) => { const r = await fetch(URL_, { method: 'POST', headers: { 'content-type': 'application/json', ...(u ? { authorization: 'Bearer ' + u.tok } : {}), ...extra }, body: JSON.stringify(body) }); return { s: r.status, h: r.headers, ...(await r.json().catch(() => ({}))) }; };
const log = { task: 'log', data: { said: '3 sets of 10 bench at 135', inWorkout: [], often: ['Bench Press | weight and reps'], library: [] } };
let n = 0; const ok = (name, c) => { assert.ok(c, name); n++; };

const listed = await who('ai-listed'), vouched = await who('ai-vouched'), stranger = await who('ai-stranger'), unv = await who('ai-unverified', false);
const oldAccess = (await db.doc('config/access').get()).data();
await db.doc('config/access').set({ emails: ['ai-listed@example.com', 'ai-unverified@example.com'] });
await db.doc('members/' + vouched.uid).set({ by: 'x', at: 1 });
await db.doc('config/ai').delete(); await db.doc('aiBudget/' + month).delete();
for (const u of [listed, vouched, stranger]) await db.doc(`aiUse/${month}_${u.uid}`).delete();

ok('signed out is refused', (await ask(null, log)).s === 401);
ok('a made-up token is refused', (await ask({ tok: 'nope' }, log)).s === 401);
ok('unverified email is refused', (await ask(unv, log)).s === 401);
ok('a stranger is refused', (await ask(stranger, log)).s === 403);
let r = await ask(listed, log);
ok('someone on the list gets an answer', r.s === 200 && r.result.items[0].exercise === 'Bench Press' && r.used === 1);
ok('someone accepted gets an answer', (await ask(vouched, log)).s === 200);
for (const [name, b] of Object.entries({ 'unknown job': { task: 'chat', data: {} }, 'inherited name': { task: 'constructor', data: {} }, 'no data': { task: 'tips' }, 'list as data': { task: 'tips', data: [] }, 'empty text': { task: 'log', data: { said: ' ' } }, 'long text': { task: 'log', data: { said: 'x'.repeat(601) } }, 'too much data': { task: 'recap', data: { x: 'x'.repeat(13000) } } })) ok(name + ' is refused', (await ask(listed, b)).s === 400);
ok('bad requests are not counted', (await db.doc(`aiUse/${month}_${listed.uid}`).get()).data().count === 1);
const pot = (await db.doc('aiBudget/' + month).get()).data();
ok('real cost is recorded', Math.abs(pot.dollars - 2 * 0.00045) < 1e-9 && pot.count === 2);
ok('only totals are kept', !JSON.stringify((await db.collection('aiUse').get()).docs.map((d) => d.data())).includes('bench'));

await db.doc('config/ai').set({ perPerson: 5 });
let rs = await Promise.all(Array.from({ length: 12 }, () => ask(listed, log)));
ok('personal limit holds for requests at once', rs.some((x) => x.s === 200) && rs.filter((x) => x.s === 200).length <= 4 && (await db.doc(`aiUse/${month}_${listed.uid}`).get()).data().count <= 5);
for (let i = 0; i < 6; i++) r = await ask(listed, log);
ok('the personal limit says so', r.s === 429 && r.error === 'over_limit');
await db.doc('config/ai').set({ perPerson: 1000, monthlyDollars: 0.008 });
rs = await Promise.all(Array.from({ length: 40 }, () => ask(vouched, log)));
const spent = (await db.doc('aiBudget/' + month).get()).data().dollars;
ok('monthly stop holds for requests at once', rs.some((x) => x.s === 200) && spent <= 0.008);
await db.doc('aiBudget/' + month).set({ dollars: 0.0079 }, { merge: true });
ok('the monthly stop says so', (await ask(vouched, log)).error === 'budget_spent');
await db.doc('config/ai').set({ off: true });
ok('can be switched off', (await ask(vouched, log)).error === 'off');
r = await ask(vouched, log, { origin: 'https://cafe100elm.github.io' }); ok('the app may call it', r.h.get('access-control-allow-origin') === 'https://cafe100elm.github.io');
// (The emulator answers every website, whatever ORIGINS says, so that refusal can only be checked on the live server.)

await db.doc('config/ai').delete(); await db.doc('aiBudget/' + month).delete();
if (oldAccess) await db.doc('config/access').set(oldAccess);
console.log(n + ' checks passed'); process.exit(0);
