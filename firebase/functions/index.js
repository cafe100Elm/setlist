// Setlist's AI helper. The app sends the facts for one of four fixed jobs (tasks.js); this checks
// that the person is signed in and has been let in, that they and everyone together are under the
// monthly limits, asks Claude with the owner's key (which never leaves this server), and returns the answer.
//
//   POST {task, data} with "Authorization: Bearer <Firebase ID token>" → { result, used, limit }
//
// What people send is never stored or logged; only counts and cost are kept, for the limits:
//   aiUse/{month}_{uid}   aiBudget/{month}      (closed to the app by firestore.rules)
// Optional document config/ai { off, perPerson, monthlyDollars } changes the limits without a deploy.
import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { logger } from 'firebase-functions';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import Anthropic from '@anthropic-ai/sdk';
import { TASKS, cleanRequest, finish } from './tasks.js';
import { pretend } from './pretend.js';

initializeApp();
const db = getFirestore();
const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');

const MODEL = 'claude-haiku-5-5';
const PRICE = { input: 0.10, output: 0.50, cacheWrite: 0.125, cacheRead: 0.01 }; // Haiku 5.5, $ per million tokens
const DEFAULTS = { off: false, perPerson: 200, monthlyDollars: 5 };
const ORIGINS = ['https://cafe100elm.github.io', 'http://localhost:8817', 'http://localhost:8819', 'http://127.0.0.1:8819'];
const emulated = process.env.FUNCTIONS_EMULATOR === 'true';

const monthKey = () => new Date().toISOString().slice(0, 7); // UTC
const cost = (u) => ((u.input_tokens ?? 0) * PRICE.input + (u.output_tokens ?? 0) * PRICE.output
  + (u.cache_creation_input_tokens ?? 0) * PRICE.cacheWrite + (u.cache_read_input_tokens ?? 0) * PRICE.cacheRead) / 1e6;

async function caller(req) {
  const m = (req.get('authorization') || '').match(/^Bearer (.+)$/);
  if (!m) return null;
  try {
    const t = await getAuth().verifyIdToken(m[1]);
    return t.email_verified ? { uid: t.uid, email: t.email } : null;
  } catch { return null; }
}
// The same test as member() in firestore.rules: on the owner's list, or accepted by a member.
async function isMember(who) {
  const [access, vouched] = await Promise.all([db.doc('config/access').get(), db.doc(`members/${who.uid}`).get()]);
  return vouched.exists || (access.data()?.emails ?? []).includes(who.email);
}

// Sets the most this request could cost aside before asking, so many requests at once can't slip past the
// monthly stop. settle() then swaps that for the real cost.
async function reserve(who, most) {
  const month = monthKey();
  const useRef = db.doc(`aiUse/${month}_${who.uid}`), potRef = db.doc(`aiBudget/${month}`);
  return db.runTransaction(async (tx) => {
    const [cfg, use, pot] = await tx.getAll(db.doc('config/ai'), useRef, potRef);
    const lim = { ...DEFAULTS, ...(cfg.data() ?? {}) };
    const used = use.data()?.count ?? 0;
    if (lim.off) return { error: 'off' };
    if (used >= lim.perPerson) return { error: 'over_limit' };
    if ((pot.data()?.dollars ?? 0) + most > lim.monthlyDollars) return { error: 'budget_spent' };
    tx.set(useRef, { uid: who.uid, month, count: used + 1, last: FieldValue.serverTimestamp() }, { merge: true });
    tx.set(potRef, { month, count: FieldValue.increment(1), dollars: FieldValue.increment(most) }, { merge: true });
    return { used: used + 1, limit: lim.perPerson, useRef, potRef };
  });
}
async function settle(held, most, dollars, counts) {
  const jobs = [held.potRef.update({ dollars: FieldValue.increment(dollars - most) })];
  if (!counts) jobs.push(held.useRef.update({ count: FieldValue.increment(-1) })); // a failed try isn't held against them
  // If the tally can't be saved, the higher set-aside amount simply stays counted. The answer still goes back.
  await Promise.all(jobs).catch((err) => logger.warn('Could not settle the cost', { message: err?.message }));
}

let anthropic;
async function askClaude({ name, text }) {
  if (emulated && !ANTHROPIC_API_KEY.value().startsWith('sk-ant-')) return pretend(name, JSON.parse(text)); // testing without a key
  const t = TASKS[name];
  anthropic ??= new Anthropic({ apiKey: ANTHROPIC_API_KEY.value(), maxRetries: 1, timeout: 45_000 });
  return anthropic.messages.create({
    model: MODEL,
    max_tokens: t.maxTokens,
    system: t.system,
    messages: [{ role: 'user', content: text }],
    output_config: { effort: t.effort ?? 'low', format: { type: 'json_schema', schema: t.schema } },
  });
}

// Worst case for one request: about 2.5 characters a token going in (instructions and answer shape too), a full-length answer out
const worstCase = ({ name, text }) => {
  const t = TASKS[name];
  return (((text.length + t.system.length + JSON.stringify(t.schema).length) / 2.5) * PRICE.input + t.maxTokens * PRICE.output) / 1e6;
};

export const ai = onRequest(
  { region: 'us-east1', secrets: [ANTHROPIC_API_KEY], memory: '256MiB', timeoutSeconds: 110, maxInstances: 3, cors: ORIGINS },
  async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const fail = (status, error) => res.status(status).json({ error });
    try {
      if (req.method !== 'POST') return fail(405, 'bad_request');
      const who = await caller(req);
      if (!who) return fail(401, 'signed_out');
      if (!(await isMember(who))) return fail(403, 'not_member');
      const ask = cleanRequest(req.body);
      if (!ask) return fail(400, 'bad_request');

      const most = worstCase(ask);
      const held = await reserve(who, most);
      if (held.error) return fail(429, held.error);

      let reply;
      try { reply = await askClaude(ask); } catch (err) {
        // A timeout may still have been billed, so its set-aside cost stays counted. Any other failure cost nothing.
        const timedOut = err instanceof Anthropic.APIConnectionTimeoutError;
        await settle(held, most, timedOut ? most : 0, false);
        const keyTrouble = err instanceof Anthropic.APIError && ([401, 402, 403].includes(err.status) || (err.status === 400 && /credit|billing|spend/i.test(err.message)));
        logger.error('Claude did not answer', { task: ask.name, status: err?.status, type: err?.type, message: err?.message });
        return fail(503, keyTrouble ? 'resting' : 'busy');
      }
      const dollars = cost(reply.usage);
      let result = null;
      if (reply.stop_reason === 'end_turn') {
        try { result = finish(ask.name, JSON.parse(reply.content.filter((b) => b.type === 'text').at(-1).text)); } catch { /* handled below */ }
      }
      await settle(held, most, dollars, !!result);
      // Never what anyone sent or got back
      logger.info('ai', { task: ask.name, stop: reply.stop_reason, tokensIn: reply.usage.input_tokens, tokensOut: reply.usage.output_tokens, dollars });
      if (!result) return fail(502, reply.stop_reason === 'refusal' ? 'declined' : 'no_answer');
      res.json({ result, used: held.used, limit: held.limit });
    } catch (err) {
      logger.error('AI helper error', { message: err?.message });
      if (!res.headersSent) fail(500, 'busy');
    }
  },
);
