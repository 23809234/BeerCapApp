// Notes from the red tab: kept, written out if spoken, then handed to Claude for a plan. Nothing is built until the owner says so.
import APPS from '../apps.json';
import { json, no } from './reply.js';
import { newKey, same } from './who.js';

const QUIET = 3 * 60 * 1000;      // wait until someone has stopped sending notes, then plan them together
const LOST = 2 * 60 * 60 * 1000;  // a run that has not reported by then has failed
const PART = 1.5e6, LONGEST = 8e6;
const DAY = 24 * 3600e3, MOST_NOTES = 40, MOST_PLANS = 12; // per day, so a leaked link cannot run up the bill
const text = (v, n) => String(v ?? '').trim().slice(0, n);
const connected = env => !!(env.CLAUDE_URL && env.CLAUDE_TOKEN);

/* ---------- in from the app ---------- */

export async function addNote(req, env, ctx, app, who) {
  const b = await req.json(), voice = b.kind === 'voice', id = text(b.id, 40);
  if (!/^[\w-]{8,40}$/.test(id)) return no(400, 'That note could not be read.');
  if (voice ? typeof b.sound !== 'string' || !/^audio\/[\w.+-]+/.test(b.type) || !/^[\w+/]+=*$/.test(b.sound.slice(0, 200)) : !text(b.text, 5000)) return no(400, 'That note is empty.');
  if (voice && b.sound.length > LONGEST) return no(413, 'That recording is too long.');
  if ((await env.DB.prepare('SELECT count(*) AS n FROM notes WHERE who = ? AND at > ?').bind(who.id, Date.now() - DAY).first()).n >= MOST_NOTES) return no(429, 'That is a lot of notes for one day. Try again tomorrow.');
  const jobs = [env.DB.prepare('INSERT OR IGNORE INTO notes (id, app, who, name, kind, text, state, screen, version, device, secs, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, app, who.id, who.name, voice ? 'voice' : 'text', voice ? '' : text(b.text, 5000), voice ? 'sound' : 'new', text(b.screen, 200), text(b.version, 60), text(b.device, 200), voice ? Math.round(+b.secs || 0) : null, Date.now())];
  if (voice) for (let i = 0; i * PART < b.sound.length; i++) jobs.push(env.DB.prepare('INSERT OR IGNORE INTO sounds (note, part, type, data) VALUES (?, ?, ?, ?)').bind(id, i, text(b.type, 60), b.sound.slice(i * PART, (i + 1) * PART)));
  await env.DB.batch(jobs);
  if (voice) ctx.waitUntil(hear(env, id));
  return json({ ok: true });
}

const sound = async (env, id) => { const { results: r } = await env.DB.prepare('SELECT type, data FROM sounds WHERE note = ? ORDER BY part').bind(id).all(); return r.length ? { type: r[0].type, data: r.map(p => p.data).join('') } : null; };
export async function audio(env, id) { const s = await sound(env, id || ''); return s ? json(s) : no(404, 'No recording.'); }

// Speech to text. The recording is kept, so nothing is lost if this goes wrong.
async function hear(env, id) {
  const n = await env.DB.prepare("UPDATE notes SET tries = tries + 1 WHERE id = ? AND state = 'sound' RETURNING app, tries").bind(id).first(), s = n && await sound(env, id);
  if (!s) return;
  let words = '';
  const ways = [
    async () => (await env.AI.run('@cf/openai/whisper-large-v3-turbo', { audio: s.data, vad_filter: true, initial_prompt: `Feedback about an app called ${APPS[n.app]?.name}.` })).text,
    async () => (await env.AI.run('@cf/deepgram/nova-3', { audio: { body: new Response(Uint8Array.from(atob(s.data), c => c.charCodeAt(0))).body, contentType: s.type.split(';')[0] }, smart_format: true })).results.channels[0].alternatives[0].transcript,
  ];
  for (const way of ways) { try { words = text(await way(), 5000); if (words) break; } catch (e) { console.error('hearing', id, e.message); } }
  if (words) await env.DB.prepare("UPDATE notes SET text = ?, state = 'new', at = max(at, ?) WHERE id = ? AND state = 'sound'").bind(words, Date.now(), id).run();
  else if (n.tries >= 3) await env.DB.prepare("UPDATE notes SET state = 'unheard' WHERE id = ? AND state = 'sound'").bind(id).run();
}

/* ---------- the owner's inbox ---------- */

export async function inbox(env, url) {
  const all = async (sql, ...v) => (await env.DB.prepare(sql).bind(...v).all()).results;
  await env.DB.prepare("INSERT INTO facts (k, v) VALUES ('origin', ?1) ON CONFLICT (k) DO UPDATE SET v = ?1 WHERE v != ?1").bind(url.origin).run(); // so the timer knows our own address
  const [people, notes, plans, jobs] = [
    await all('SELECT id, name, key, apps, seen, off FROM people ORDER BY off, created'),
    await all('SELECT id, app, name, kind, text, state, plan, screen, version, device, secs, at FROM notes ORDER BY at DESC LIMIT 300'),
    await all('SELECT * FROM plans ORDER BY changed DESC LIMIT 100'),
    await all("SELECT id, kind, app, plan, notes, state, said, url, at FROM jobs WHERE state != 'done' ORDER BY at DESC LIMIT 50"),
  ];
  return {
    now: Date.now(), claude: connected(env), apps: Object.entries(APPS).map(([id, a]) => ({ id, name: a.name, icon: `/${id}/${a.icon}` })),
    people: people.map(({ key, apps, off, ...p }) => ({ ...p, off: !!off, apps: JSON.parse(apps), links: off ? [] : JSON.parse(apps).filter(a => APPS[a]).map(a => ({ app: a, url: `${url.origin}/${a}/?k=${key}` })) })),
    notes, plans: plans.map(p => ({ ...p, steps: JSON.parse(p.steps || '[]'), commits: JSON.parse(p.commits || '[]') })), jobs: jobs.map(j => ({ ...j, notes: JSON.parse(j.notes || '[]') })),
  };
}

export async function noteAct(env, ctx, id, { act, text: words }) {
  if (act === 'words' && text(words, 5000)) await env.DB.prepare("UPDATE notes SET text = ?, state = 'new' WHERE id = ? AND state IN ('new', 'unheard', 'sound', 'stuck')").bind(text(words, 5000), id).run();
  else if (act === 'hear') { await env.DB.prepare("UPDATE notes SET state = 'sound', tries = 0 WHERE id = ? AND state = 'unheard'").bind(id).run(); ctx.waitUntil(hear(env, id)); }
  else if (act === 'dismiss') await env.DB.prepare("UPDATE notes SET state = 'dismissed' WHERE id = ? AND state IN ('new', 'unheard', 'sound', 'stuck')").bind(id).run();
  else if (act === 'back') await env.DB.prepare("UPDATE notes SET state = 'new' WHERE id = ? AND state = 'dismissed'").bind(id).run();
  else return no(400, 'That did not work.');
  return json({ ok: true });
}

export async function planNow(env, url, { app }) {
  if (!APPS[app]) return no(400, 'No such app.');
  if (!connected(env)) return no(409, 'Claude is not connected yet.');
  return await planFor(env, url.origin, app, 0) ? json({ ok: true }) : no(409, 'There is nothing new to plan, or a plan is already on its way.');
}

export async function planAct(env, url, id, { act, remark }) {
  const p = await env.DB.prepare('SELECT * FROM plans WHERE id = ?').bind(id || '').first();
  if (!p) return no(404, 'That plan is gone.');
  const from = { build: ['planned', 'failed'], undo: ['live'], no: ['planned', 'failed'], back: ['declined'] }[act];
  if (!from) return no(400, 'That did not work.');
  if ((act === 'build' || act === 'undo') && !connected(env)) return no(409, 'Claude is not connected yet.');
  const next = { build: 'building', undo: 'undoing', no: 'declined', back: 'planned' }[act];
  // Only the first of two taps gets through
  const won = await env.DB.prepare(`UPDATE plans SET state = ?, changed = ? WHERE id = ? AND state IN (${from.map(() => '?')}) RETURNING id`).bind(next, Date.now(), id, ...from).first();
  if (!won) return no(409, 'That already changed. Look again.');
  if (act === 'build' || act === 'undo') { await job(env, url.origin, { kind: act, app: p.app, plan: id, remark: text(remark, 1000) }); await env.DB.prepare('UPDATE plans SET result = ? WHERE id = ?').bind('', id).run(); }
  return json({ ok: true });
}

/* ---------- Claude ---------- */

// One run for all the new notes of an app, unless a plan for that app is already being written.
async function planFor(env, origin, app, quiet) {
  const { results: r } = await env.DB.prepare("SELECT id, at FROM notes WHERE app = ? AND state IN ('new', ?) ORDER BY at LIMIT 40").bind(app, quiet ? 'new' : 'stuck').all();
  if (!r.length || r.at(-1).at > Date.now() - quiet) return false;
  if (quiet && (await env.DB.prepare("SELECT count(*) AS n FROM jobs WHERE app = ? AND kind = 'plan' AND at > ?").bind(app, Date.now() - DAY).first()).n >= MOST_PLANS) return false;
  if (await env.DB.prepare("SELECT 1 FROM jobs WHERE app = ? AND kind = 'plan' AND state IN ('waiting', 'running')").bind(app).first()) return false;
  const ids = r.map(n => n.id);
  await env.DB.prepare(`UPDATE notes SET state = 'planning' WHERE state IN ('new', 'stuck') AND id IN (${ids.map(() => '?')})`).bind(...ids).run();
  await job(env, origin, { kind: 'plan', app, notes: ids });
  return true;
}

async function job(env, origin, { kind, app, plan = null, notes = [], remark = '' }) {
  const id = newKey(9), key = newKey(24);
  await env.DB.prepare("INSERT INTO jobs (id, key, kind, app, plan, notes, remark, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting', ?)").bind(id, key, kind, app, plan, JSON.stringify(notes), remark, Date.now()).run();
  await start(env, origin, { id, key });
}

async function start(env, origin, { id, key }) {
  await env.DB.prepare("UPDATE jobs SET tries = tries + 1 WHERE id = ?").bind(id).run();
  let said = '';
  try {
    const r = await fetch(env.CLAUDE_URL, {
      method: 'POST', headers: { Authorization: `Bearer ${env.CLAUDE_TOKEN}`, 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01', 'anthropic-beta': 'experimental-cc-routine-2026-04-01' },
      body: JSON.stringify({ text: JSON.stringify({ ...await brief(env, id), report_to: `${origin}/api/job/${id}`, key }) }),
    });
    if (r.ok) { const d = await r.json().catch(() => ({})); return env.DB.prepare("UPDATE jobs SET state = 'running', url = ?, said = '' WHERE id = ? AND state = 'waiting'").bind(/^https:\/\/claude\.ai\//.test(d.claude_code_session_url) ? d.claude_code_session_url : null, id).run(); }
    said = `Claude did not start (${r.status}).`;
  } catch (e) { said = 'Claude could not be reached.'; console.error('start', id, e.message); }
  await env.DB.prepare('UPDATE jobs SET said = ? WHERE id = ?').bind(said, id).run();
}

async function brief(env, id) {
  const j = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(id).first(); if (!j) return null;
  const p = j.plan && await env.DB.prepare('SELECT * FROM plans WHERE id = ?').bind(j.plan).first();
  const { results: n } = await (p ? env.DB.prepare('SELECT * FROM notes WHERE plan = ? ORDER BY at').bind(p.id) : env.DB.prepare('SELECT * FROM notes WHERE id IN (SELECT value FROM json_each(?)) ORDER BY at').bind(j.notes)).all();
  return {
    job: j.id, kind: j.kind, app: { id: j.app, name: APPS[j.app]?.name, folder: APPS[j.app]?.folder }, remark_from_owner: j.remark || undefined,
    plan: p ? { title: p.title, summary: p.summary, steps: JSON.parse(p.steps || '[]'), commits: JSON.parse(p.commits || '[]') } : undefined,
    notes: n.map(x => ({ id: x.id, spoken: x.kind === 'voice', text: x.text, screen: x.screen, version: x.version, device: x.device })),
  };
}

async function allowed(req, env, id) {
  const key = (req.headers.get('Authorization') || '').replace(/^Bearer /, ''), j = await env.DB.prepare("SELECT * FROM jobs WHERE id = ? AND state IN ('waiting', 'running')").bind(id || '').first();
  return j && key && await same(key, j.key) ? j : null;
}
export async function jobRead(req, env, id) { return await allowed(req, env, id) ? json(await brief(env, id)) : no(401, 'This job is closed.'); }

export async function jobReport(req, env, id) {
  const j = await allowed(req, env, id); if (!j) return no(401, 'This job is closed.');
  const b = await req.json(), now = Date.now(), said = text(b.said, 1500), db = env.DB;
  const finish = db.prepare("UPDATE jobs SET state = 'done', key = '', said = ? WHERE id = ?").bind(said, id);
  if (j.kind === 'plan') {
    if (b.failed) { await db.batch([finish, stuck(db, j)]); return json({ ok: true }); }
    const mine = new Set(JSON.parse(j.notes)), plans = (Array.isArray(b.plans) ? b.plans : []).slice(0, 10).map(p => ({ id: newKey(9), title: text(p?.title, 120), summary: text(p?.summary, 1500), caution: text(p?.caution, 500), steps: (Array.isArray(p?.steps) ? p.steps : []).slice(0, 12).map(s => text(s, 400)).filter(Boolean), notes: (Array.isArray(p?.notes) ? p.notes : []).filter(n => mine.delete(n)) })).filter(p => p.title && p.summary);
    if (!plans.length) return no(400, 'Send { plans: [{ title, summary, steps, caution, notes }] }.');
    plans[0].notes.push(...mine); // no note may get lost
    await db.batch([finish, ...plans.flatMap(p => [
      db.prepare("INSERT INTO plans (id, app, title, summary, steps, caution, state, result, commits, at, changed) VALUES (?, ?, ?, ?, ?, ?, 'planned', '', '[]', ?, ?)").bind(p.id, j.app, p.title, p.summary, JSON.stringify(p.steps), p.caution, now, now),
      db.prepare("UPDATE notes SET state = 'planned', plan = ? WHERE id IN (SELECT value FROM json_each(?))").bind(p.id, JSON.stringify(p.notes)),
    ])]);
    return json({ ok: true, plans: plans.length });
  }
  if (!b.done && !b.failed) return no(400, 'Send { done: true, commits: [], said } or { failed: true, said }.');
  const commits = (Array.isArray(b.commits) ? b.commits : []).filter(c => /^[0-9a-f]{7,40}$/.test(c)).slice(0, 50);
  if (b.done && j.kind === 'build' && !commits.length) return no(400, 'A finished build needs its commits, so it can be undone.');
  const state = j.kind === 'build' ? (b.done ? 'live' : 'failed') : (b.done ? 'undone' : 'live');
  await db.batch([finish, db.prepare('UPDATE plans SET state = ?, result = ?, commits = CASE WHEN ? THEN ? ELSE commits END, changed = ? WHERE id = ?').bind(state, said, state === 'live' && b.done ? 1 : 0, JSON.stringify(commits), now, j.plan)]);
  return json({ ok: true });
}

// Notes whose run failed wait for the owner, so a bad one is not tried over and over
const stuck = (db, j) => db.prepare("UPDATE notes SET state = 'stuck' WHERE state = 'planning' AND id IN (SELECT value FROM json_each(?))").bind(j.notes);
const giveUp = (env, j) => env.DB.batch([
  env.DB.prepare("UPDATE jobs SET state = 'done', key = '', said = 'No answer.' WHERE id = ?").bind(j.id),
  j.kind === 'plan' ? stuck(env.DB, j) : env.DB.prepare('UPDATE plans SET state = ?, result = ?, changed = ? WHERE id = ?').bind(j.kind === 'build' ? 'failed' : 'live', 'Claude did not report back. Check the run before you try again.', Date.now(), j.plan),
]);

// Every five minutes: pick up whatever is waiting, and give up on runs that never reported.
export async function rounds(env) {
  const all = async (sql, ...v) => (await env.DB.prepare(sql).bind(...v).all()).results;
  for (const n of await all("SELECT id FROM notes WHERE state = 'sound' AND at < ? LIMIT 3", Date.now() - 60e3)) await hear(env, n.id);
  if (!connected(env)) return;
  const origin = (await env.DB.prepare("SELECT v FROM facts WHERE k = 'origin'").first())?.v; if (!origin) return;
  for (const j of await all("SELECT id, key FROM jobs WHERE state = 'waiting' AND tries < 5 AND at < ? LIMIT 3", Date.now() - 60e3)) await start(env, origin, j);
  for (const j of await all("SELECT * FROM jobs WHERE (state = 'running' AND at < ?) OR (state = 'waiting' AND tries >= 5) LIMIT 5", Date.now() - LOST)) await giveUp(env, j);
  for (const app of Object.keys(APPS)) await planFor(env, origin, app, QUIET);
}
