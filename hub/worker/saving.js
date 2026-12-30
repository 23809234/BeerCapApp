// Shared saving. A device sends only the fields it changed, so two people editing the same thing do not undo each other.
import { json, no } from './reply.js';

const ID = /^[_a-z0-9-]{1,90}$/, MOST = 30, BIG = 20000;

// { since, ops: [{ id, del, set }] } gives back { n, all, recs: [[id, rec or null]] }
export async function sync(req, env, app, who) {
  const { since = 0, ops = [] } = await req.json(), now = Date.now(), refused = [], jobs = [];
  if (!Array.isArray(ops) || ops.length > MOST) return no(400, 'Too many changes at once.');
  for (const op of ops) {
    const plain = op?.set && typeof op.set === 'object' && !Array.isArray(op.set), text = plain ? JSON.stringify(op.set) : null;
    if (!ID.test(op?.id) || (!plain && !op.del) || (text && text.length > BIG)) { refused.push(op?.id); continue; }
    // A null in "set" takes that field away. A record with nothing left counts as removed.
    jobs.push(env.DB.prepare(`INSERT INTO recs (app, id, rec, n, who, at)
      VALUES (?1, ?2, nullif(json_patch('{}', coalesce(?3, '{}')), '{}'), (SELECT n FROM counts WHERE app = ?1), ?4, ?5)
      ON CONFLICT (app, id) DO UPDATE SET n = excluded.n, who = excluded.who, at = excluded.at,
        rec = nullif(json_patch(CASE WHEN ?6 THEN '{}' ELSE coalesce(recs.rec, '{}') END, coalesce(?3, '{}')), '{}')`)
      .bind(app, op.id, text, who.id, now, op.del ? 1 : 0));
  }
  const bump = env.DB.prepare('INSERT INTO counts (app, n) VALUES (?, 1) ON CONFLICT (app) DO UPDATE SET n = n + 1').bind(app);
  const count = env.DB.prepare('SELECT n FROM counts WHERE app = ?').bind(app);
  // A device that has seen more than there is belongs to an older database: it gets everything again
  const news = env.DB.prepare('SELECT id, rec FROM recs WHERE app = ?1 AND n > CASE WHEN ?2 > coalesce((SELECT n FROM counts WHERE app = ?1), 0) THEN 0 ELSE ?2 END').bind(app, +since || 0);
  const done = await env.DB.batch([...(jobs.length ? [bump, ...jobs] : []), count, news]);
  const n = done.at(-2).results[0]?.n || 0;
  return json({ n, all: since > n, refused, recs: done.at(-1).results.map(r => [r.id, r.rec && JSON.parse(r.rec)]) });
}

export async function addPhoto(req, env, app, id, who) {
  const { type, data } = await req.json();
  if (!ID.test(id || '') || !/^image\/(webp|jpeg|png)$/.test(type) || typeof data !== 'string' || !/^[\w+/]+=*$/.test(data.slice(0, 200))) return no(400, 'That is not a picture.');
  if (data.length > 1.9e6) return no(413, 'That picture is too large.');
  if ((await env.DB.prepare('SELECT count(*) AS n FROM photos WHERE who = ? AND at > ?').bind(who.id, Date.now() - 24 * 3600e3).first()).n >= 500) return no(503, 'That is a lot of pictures for one day.'); // the device tries again tomorrow
  await env.DB.prepare('INSERT OR IGNORE INTO photos (app, id, type, data, who, at) VALUES (?, ?, ?, ?, ?, ?)').bind(app, id, type, data, who.id, Date.now()).run();
  return json({ ok: true });
}
export async function getPhoto(env, app, id) {
  const p = await env.DB.prepare('SELECT type, data FROM photos WHERE app = ? AND id = ?').bind(app, id || '').first();
  if (!p) return no(404, 'No such picture.');
  return new Response(Uint8Array.from(atob(p.data), c => c.charCodeAt(0)), { headers: { 'Content-Type': p.type, 'Cache-Control': 'private, max-age=31536000, immutable' } });
}
