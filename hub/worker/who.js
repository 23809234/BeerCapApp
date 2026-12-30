// Who is asking. Each person has one long random key, carried by their link and then by a cookie.
import APPS from '../apps.json';

const KEEP = 60 * 1000; // a cancelled link stops within a minute
const known = new Map();

export const cookie = (name, value, age) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const cookies = req => Object.fromEntries((req.headers.get('Cookie') || '').split(/;\s*/).map(c => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; }));
export const newKey = bytes => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const sign = async (secret, text) => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
};
// Compares without giving away how much of a guess was right
export async function same(a, b) {
  const [x, y] = await Promise.all([sign('compare', a), sign('compare', b)]);
  return crypto.subtle.timingSafeEqual(x, y);
}
// Changing OWNER_CODE signs the owner out everywhere
export const ownerCookie = async env => [...await sign(env.OWNER_CODE, 'owner')].map(b => b.toString(16).padStart(2, '0')).join('');
export async function isOwner(req, env) {
  const has = cookies(req).hub_owner;
  return !!(has && env.OWNER_CODE?.length >= 10) && same(has, await ownerCookie(env));
}

async function holder(key, env) {
  if (!key || !/^[\w-]{20,60}$/.test(key)) return null;
  const now = Date.now(); let hit = known.get(key);
  if (!hit || hit.until < now) {
    const row = await env.DB.prepare('SELECT id, name, key, apps, seen FROM people WHERE key = ? AND off = 0').bind(key).first();
    hit = { until: now + KEEP, who: row && { id: row.id, name: row.name, key: row.key, apps: JSON.parse(row.apps).filter(a => APPS[a]) } };
    if (known.size > 500) known.clear();
    known.set(key, hit);
    if (row && !(row.seen > now - 3600e3)) await env.DB.prepare('UPDATE people SET seen = ? WHERE id = ?').bind(now, row.id).run();
  }
  return hit.who;
}
// { id, name, apps, key } or null. A link in the address counts first, then the owner's sign-in, then the link this browser opened before.
// The owner may open every app.
export async function person(req, env, linked) {
  return await holder(linked, env) || (await isOwner(req, env) ? { id: 'owner', name: 'You', apps: Object.keys(APPS), key: '' } : null) || holder(cookies(req).hub, env);
}
person.forget = () => known.clear();

const WINDOW = 15 * 60 * 1000, from = req => req.headers.get('CF-Connecting-IP') || '';
export async function tooMany(req, env) {
  const r = await env.DB.prepare('SELECT count(*) AS n, sum(ip = ?) AS mine FROM tries WHERE at > ?').bind(from(req), Date.now() - WINDOW).first();
  return r.n >= 100 || r.mine >= 8;
}
export const missed = (req, env) => env.DB.batch([
  env.DB.prepare('INSERT INTO tries (at, ip) VALUES (?, ?)').bind(Date.now(), from(req)),
  env.DB.prepare('DELETE FROM tries WHERE at < ?').bind(Date.now() - WINDOW),
]);
