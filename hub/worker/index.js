// One Worker for all the private apps: who may open them, shared saving, and the notes people send.
import APPS from '../apps.json';
import { json, no } from './reply.js';
import { ready } from './db.js';
import { person, isOwner, ownerCookie, tooMany, missed, same, newKey, cookie } from './who.js';
import { sync, addPhoto, getPhoto } from './saving.js';
import { addNote, inbox, noteAct, planAct, planNow, jobRead, jobReport, rounds, audio } from './notes.js';

const YEAR = 34560000; // the longest a browser keeps a cookie: 400 days
const SAFE = {
  'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
  'Strict-Transport-Security': 'max-age=31536000',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

const closed = (status, title, text) => new Response(`<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><link rel="stylesheet" href="/_hub/hub.css"><main class="shut"><h1>${title}</h1><p>${text}</p></main></html>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

async function page(req, env, url) {
  const [, app] = url.pathname.split('/');
  if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { 'Content-Type': 'text/plain' } });
  if (app === '_hub') return env.ASSETS.fetch(req);
  if (url.pathname === '/') {
    if (!await isOwner(req, env)) { const who = await person(req, env); if (who?.apps[0]) return Response.redirect(`${url.origin}/${who.apps[0]}/`, 302); }
    return env.ASSETS.fetch(new Request(`${url.origin}/_hub/inbox.html`, req));
  }
  if (!APPS[app]) return closed(404, 'Nothing here', 'Check the link you were sent.');
  if (url.pathname === `/${app}`) return Response.redirect(`${url.origin}/${app}/${url.search}`, 302);

  const k = url.searchParams.get('k'), who = await person(req, env, k), front = url.pathname === `/${app}/`;
  if (!who?.apps.includes(app)) return closed(who ? 403 : 401, 'This app is private', 'Open it with the link you were sent. If that link has stopped working, ask for a new one.');
  if (req.method !== 'GET' && req.method !== 'HEAD') return no(405, 'Not allowed.');
  if (!front && !url.pathname.endsWith('/manifest.webmanifest')) return env.ASSETS.fetch(req);

  // The home screen icon opens with the person's own link, because a home screen app may not share the browser's cookies.
  const file = await env.ASSETS.fetch(new Request(`${url.origin}/${app}/${front ? 'index.html' : 'manifest.webmanifest'}`));
  let text = await file.text(); const link = who.key ? `?k=${who.key}` : '';
  if (front) text = text.replace('href="manifest.webmanifest"', `href="manifest.webmanifest${link}"`);
  else { const m = JSON.parse(text); m.start_url = `/${app}/${link}`; m.scope = m.id = `/${app}/`; text = JSON.stringify(m); }
  const headers = { 'Content-Type': front ? 'text/html; charset=utf-8' : 'application/manifest+json', 'Cache-Control': 'private, no-cache' };
  if (front && who.key) headers['Set-Cookie'] = cookie('hub', who.key, YEAR);
  return new Response(text, { headers });
}

async function api(req, env, ctx, url) {
  const [, , area, what, id] = url.pathname.split('/'), post = req.method === 'POST';
  if (area === 'job') return post ? jobReport(req, env, what) : jobRead(req, env, what); // Claude's own way in, with a one-time key
  // Everything else comes from our own pages
  if (post && req.headers.get('Origin') !== url.origin) return no(403, 'Not allowed.');

  if (area === 'owner') {
    if (what === 'login' && post) {
      if (!env.OWNER_CODE || env.OWNER_CODE.length < 10) return no(503, 'Set OWNER_CODE to at least 10 characters in the Cloudflare settings first.');
      if (await tooMany(req, env)) return no(429, 'Too many tries. Wait 15 minutes.');
      const { code } = await req.json();
      if (!await same(String(code ?? ''), env.OWNER_CODE)) { await missed(req, env); return no(401, 'That is not the code.'); }
      return json({ ok: true }, 200, { 'Set-Cookie': cookie('hub_owner', await ownerCookie(env), YEAR) });
    }
    if (what === 'logout' && post) return json({ ok: true }, 200, { 'Set-Cookie': cookie('hub_owner', '', 0) });
    if (!await isOwner(req, env)) return no(401, 'Sign in first.');
    if (what === 'state' && !post) return json(await inbox(env, url));
    if (what === 'audio' && !post) return audio(env, id);
    if (!post) return no(404, 'Nothing here.');
    const body = await req.json();
    if (what === 'people') return people(env, id, body);
    if (what === 'note') return noteAct(env, ctx, id, body);
    if (what === 'plan') return planAct(env, url, id, body);
    if (what === 'plan-now') return planNow(env, url, body);
    return no(404, 'Nothing here.');
  }

  const who = APPS[area] && await person(req, env);
  if (!who) return no(401, 'This link has stopped working. Ask for a new one.');
  if (!who.apps.includes(area)) return no(403, 'This link does not open this app.');
  if (what === 'sync' && post) return sync(req, env, area, who);
  if (what === 'photo' && post) return addPhoto(req, env, area, id, who);
  if (what === 'photo') return getPhoto(env, area, id);
  if (what === 'notes' && post) return addNote(req, env, ctx, area, who);
  return no(404, 'Nothing here.');
}

async function people(env, id, { name, apps, act }) {
  name = String(name ?? '').trim().slice(0, 40);
  const list = JSON.stringify((Array.isArray(apps) ? apps : []).filter(a => APPS[a]));
  if (!id) {
    if (!name) return no(400, 'Type a name.');
    if (list === '[]') return no(400, 'Pick at least one app.');
    await env.DB.prepare('INSERT INTO people (id, name, key, apps, created) VALUES (?, ?, ?, ?, ?)').bind(newKey(8), name, newKey(21), list, Date.now()).run();
  } else if (act === 'cancel') await env.DB.prepare('UPDATE people SET off = 1 WHERE id = ?').bind(id).run();
  else if (act === 'renew') await env.DB.prepare('UPDATE people SET off = 0, key = ? WHERE id = ?').bind(newKey(21), id).run();
  else if (act === 'remove') await env.DB.prepare('DELETE FROM people WHERE id = ? AND off = 1').bind(id).run();
  else return no(400, 'That did not work.');
  person.forget();
  return json({ ok: true });
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url); let res;
    try {
      await ready(env);
      res = await (url.pathname.startsWith('/api/') ? api(req, env, ctx, url) : page(req, env, url));
    } catch (e) {
      console.error(e.stack || e);
      res = e instanceof SyntaxError ? no(400, 'That could not be read.') : no(500, 'Something went wrong. Try again.');
    }
    res = new Response(res.body, res);
    for (const [k, v] of Object.entries(SAFE)) res.headers.set(k, v);
    return res;
  },
  async scheduled(_, env, ctx) { await ready(env); ctx.waitUntil(rounds(env)); },
};
