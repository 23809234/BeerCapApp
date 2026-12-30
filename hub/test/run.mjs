// npm test: the whole thing in a real browser, against the Worker on this computer.
// Runs three parts side by side: saving, notes, and a walk through every page. Needs Playwright with Chromium. Set SHOTS to a folder to keep pictures.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { start, CODE } from './server.mjs';
const part = process.argv[2];
if (!part) {
  execFileSync('node', [fileURLToPath(new URL('../build.mjs', import.meta.url))], { stdio: 'inherit' });
  const codes = await Promise.all([['saving', 8790], ['notes', 8890], ['pages', 8990]].map(([n, port]) => new Promise(done => spawn('node', [fileURLToPath(import.meta.url), n], { stdio: 'inherit', env: { ...process.env, PORT: port } }).on('exit', done))));
  process.exit(codes.some(Boolean) ? 1 : 0);
}
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const s = await start(+process.env.PORT), browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const errors = [], shots = process.env.SHOTS, ok = t => console.log(`ok ${part}: ${t}`), tick = ms => new Promise(r => setTimeout(r, ms));
async function device(name, extra = {}) {
  const { defaultBrowserType, ...d } = devices[name], ctx = await browser.newContext({ ...d, permissions: ['microphone'], acceptDownloads: true, ...extra }), page = await ctx.newPage(); page.setDefaultTimeout(9000);
  page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && (/Content Security Policy/.test(m.text()) || !/Failed to load resource|ERR_INTERNET|ERR_FAILED|fonts\.g|the server responded/.test(m.text()))) errors.push(`${name}: ${m.text()}`); });
  return { ctx, page };
}
const shot = async (p, n) => { if (shots) await p.screenshot({ path: `${shots}/${n}.png` }); };
const until = async (what, f, ms = 12000) => { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error('never happened: ' + what); await tick(150); } };
const text = (p, sel) => p.locator(sel).first().textContent();
const online = p => until('saved online', async () => /^Saved online/.test(await text(p, '#saved-where')));
const card = (p, words) => p.locator('.card', { hasText: words }).first();

try {
  /* the owner signs in and makes a link */
  const owner = await device('iPhone 13'), o = owner.page;
  await o.goto(s.url); await o.fill('#code', 'wrong code here'); await o.click('#login button'); await o.waitForSelector('text=That is not the code.');
  await o.fill('#code', CODE); await o.click('#login button'); await o.waitForSelector('#add'); await shot(o, 'inbox-empty');
  await o.fill('#who', 'Pat'); await o.click('#add button'); await o.waitForSelector('text=Send the link');
  const state = () => o.evaluate(() => fetch('/api/owner/state').then(r => r.json()));
  const link = (await state()).people[0].links[0].url; ok('owner signs in, wrong code refused, link made');

  /* the link opens the app on two devices, a stranger gets nowhere */
  const a = await device('iPad (gen 7) landscape'), b = await device('Pixel 7'), A = a.page, B = b.page, stranger = await device('iPhone 13');
  assert.equal((await stranger.page.goto(s.url + '/caps/')).status(), 401); assert.equal((await stranger.page.goto(link + 'x')).status(), 401);
  assert.equal((await stranger.page.request.get(s.url + '/caps/data/caps.json')).status(), 401); await shot(stranger.page, 'stranger');
  for (const p of [A, B]) { await p.goto(link); await p.waitForSelector('#results li'); await online(p); assert.ok(!p.url().includes('k='), 'key still in the address'); }
  const mf = await A.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json()); assert.equal(s.url + mf.start_url, link); ok('link opens it, home screen icon keeps the link, strangers are refused');

  if (part === 'saving') {
  /* a change on one device shows on the other */
  const edit = async (p, id, v) => { await p.goto(s.url + '/caps/#cap-' + id); await p.fill('#notes', v); await p.click('#mine button[type=submit]'); await until('the note is saved', () => p.evaluate(x => document.querySelector('#notes')?.value === x && document.activeElement?.id !== 'notes', v)); };
  await edit(A, 'coke', 'Found at the lake'); await online(A);
  const see = async (p, id, v) => until(`${v} on the other device`, async () => { await p.evaluate(() => dispatchEvent(new Event('focus'))); await p.evaluate(i => { location.hash = 'cap-' + i; }, id); await tick(120); return p.evaluate(x => { const m = document.querySelector('#main'); return m.textContent.includes(x) || [...m.querySelectorAll('textarea,input')].some(i => i.value === x); }, v); });
  await see(B, 'coke', 'Found at the lake'); ok('a change on one device shows on the other');

  /* both offline, different fields of one cap: both survive */
  await A.evaluate(() => navigator.serviceWorker.ready); await A.reload(); await A.waitForSelector('#main h1'); await a.ctx.setOffline(true);
  await edit(A, 'coke', 'Found at the river'); assert.match(await text(A, '#saved-where'), /1 change is kept on this device/);
  await B.goto(s.url + '/caps/#cap-coke'); await B.click('[data-do=fav]'); await B.waitForSelector('[data-do=fav][aria-pressed=true]'); await online(B);
  const fav = (await B.evaluate(() => fetch('/api/caps/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"since":0,"ops":[]}' }).then(r => r.json()))).recs.find(r => r[0] === 'coke')[1];
  await a.ctx.setOffline(false); await online(A);
  const both = (await B.evaluate(() => fetch('/api/caps/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"since":0,"ops":[]}' }).then(r => r.json()))).recs.find(r => r[0] === 'coke')[1];
  assert.equal(both.mine, 'Found at the river'); for (const k in fav) if (k !== 'mine') assert.deepEqual(both[k], fav[k]); assert.ok(fav.fav, 'favorite was not saved'); await see(B, 'coke', 'Found at the river'); ok('offline change goes online later, and does not undo the other person');

  /* a new cap with a photo, then remove and undo */
  await A.goto(s.url + '/caps/#add'); await A.waitForSelector('#edit'); await A.setInputFiles('#f-file', new URL('../../img/caps/coke.webp', import.meta.url).pathname); await tick(500);
  await A.fill('#edit [name=name]', 'Lake Test Lager'); await A.click('#save-cap'); await A.waitForFunction(() => location.hash.startsWith('#cap-lake-test-lager')); await online(A);
  await see(B, 'lake-test-lager', 'Lake Test Lager'); await until('the photo on the other device', () => B.evaluate(() => { const i = document.querySelector('#main .crown img'); return i && i.src.startsWith('blob:') && i.naturalWidth > 0; }));
  ok('an added cap and its photo show on the other device');
  const sync = ops => A.evaluate(o => fetch('/api/caps/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ since: 0, ops: o }) }).then(r => r.json()), ops);
  let d = await sync([{ id: 'x-1', set: { a: 1, b: "it's" } }, { id: 'x-2', set: { a: 1 } }, { id: 'BAD ID', set: { a: 1 } }]); assert.deepEqual(d.refused, ['BAD ID']); assert.deepEqual(d.recs.find(r => r[0] === 'x-1')[1], { a: 1, b: "it's" });
  d = await sync([{ id: 'x-1', set: { a: null } }, { id: 'x-2', set: { a: null } }]); assert.deepEqual(d.recs.find(r => r[0] === 'x-1')[1], { b: "it's" }); assert.equal(d.recs.find(r => r[0] === 'x-2')[1], null);
  d = await sync([{ id: 'x-1', del: true, set: { c: 3 } }]); assert.deepEqual(d.recs.find(r => r[0] === 'x-1')[1], { c: 3 }); d = await sync([{ id: 'x-1', del: true }]); assert.equal(d.recs.find(r => r[0] === 'x-1')[1], null); ok('fields can be taken away, records removed and made again');

  /* a backup from the old site goes in and reaches the other device */
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  await A.goto(s.url + '/caps/#backup'); await A.waitForSelector('#restore', { state: 'attached' });
  const records = Object.fromEntries(Array.from({ length: 70 }, (_, i) => ['restored-' + i, { name: 'Restored ' + i, created: i + 1 }])); records['restored-3'].photo = 'photo-old'; records._collection = { name: 'The big collection' };
  await A.setInputFiles('#restore', { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'cap-wall', version: 1, records, photos: { 'photo-old': 'data:image/png;base64,' + png } })) });
  await see(B, 'restored-69', 'Restored 69'); await online(A); await B.goto(s.url + '/caps/#caps'); await until('the name', async () => (await text(B, '#main h1')) === 'The big collection'); ok('a backup of 70 caps from the old site reaches the other device');

  }
  if (part === 'notes') {
  /* the red tab: type */
  const tab = p => p.locator('#hub-notes'); await A.goto(s.url + '/caps/#cap-coke'); await A.waitForSelector('#main h1'); await shot(A, 'tab-closed'); await tab(A).locator('#tab').click(); await tick(350); await shot(A, 'tab-open');
  await tab(A).locator('#shut').click(); assert.ok(await tab(A).locator('#tab').isVisible()); await tab(A).locator('#tab').click(); await tab(A).locator('#type').click(); await tab(A).locator('#words').fill('Please add a button to sort caps by year.\n<b>Thanks</b>'); await tick(300); await shot(A, 'tab-type');
  await tab(A).locator('.main').click(); await tab(A).locator('#said:has-text("Sent. Thank you.")').waitFor(); ok('typed note sent');
  /* offline: kept and sent later */
  await a.ctx.setOffline(true); await tab(A).locator('#tab').click(); await tab(A).locator('#type').click(); await tab(A).locator('#words').fill('Second note, sent without a signal.'); await tab(A).locator('.main').click(); await tab(A).locator('#said:has-text("Kept.")').waitFor();
  await a.ctx.setOffline(false); await until('the kept note', async () => (await state()).notes.length === 2); ok('a note without a signal is sent later, once');
  /* talk */
  await B.goto(s.url + '/caps/#map'); await B.waitForSelector('#main h1'); await fetch(s.url + '/test-fail/2');
  await tab(B).locator('#tab').click(); await tab(B).locator('#talk').click(); await tab(B).locator('#clock').waitFor(); await tick(2300); await shot(B, 'tab-talk'); await tab(B).locator('.main').click(); await tab(B).locator('#said:has-text("Sent")').waitFor();
  const voice = async () => (await state()).notes.find(n => n.kind === 'voice'); assert.ok(await voice()); assert.equal((await voice()).state, 'sound');
  await o.evaluate(id => fetch('/api/owner/note/' + id, { method: 'POST', body: '{"act":"dismiss"}' }), (await voice()).id); await o.evaluate(id => fetch('/api/owner/note/' + id, { method: 'POST', body: '{"act":"back"}' }), (await voice()).id);
  await o.evaluate(async id => { const s = await (await fetch('/api/owner/audio/' + id)).json(); if (!s.data || !/^audio\//.test(s.type)) throw new Error('no recording'); }, (await voice()).id);
  await tab(B).locator('#tab').click(); await tab(B).locator('#talk').click(); await tab(B).locator('#clock').waitFor(); await tick(1500); await tab(B).locator('.main').click(); await until('the spoken words', async () => (await state()).notes.some(n => n.text === 'Make the letters on the map bigger, please.')); ok('spoken note is recorded, kept and written out');
  await tab(B).locator('#tab').click(); await tab(B).locator('#talk').click(); await tab(B).locator('#clock').waitFor(); await tab(B).locator('#drop').click(); const count = (await state()).notes.length; await tick(400); assert.equal((await state()).notes.length, count); ok('a recording can be thrown away');

  /* the timer waits for quiet, then the owner asks for the plan now */
  for (const n of (await state()).notes) if (!n.text) await o.evaluate(id => fetch('/api/owner/note/' + id, { method: 'POST', body: '{"act":"dismiss"}' }), n.id);
  await s.timer(); await tick(300); assert.equal(s.runs.length, 0, 'planned too soon');
  await o.reload(); await o.waitForSelector('[data-now]'); assert.equal(await o.locator('blockquote b').count(), 0, 'a note became markup'); await shot(o, 'inbox-new'); await o.click('[data-now]'); await o.waitForSelector('text=A plan is being written');
  let run = await until('a run', () => s.runs.at(-1)); assert.equal(run.kind, 'plan'); assert.equal(run.headers.authorization, 'Bearer test-token'); assert.equal(run.notes.length, 3); assert.ok(!JSON.stringify(run).includes('Pat'), 'a name went to Claude'); ok('one run for all new notes');
  const report = (r, body, key = r.key) => fetch(r.report_to, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await report(run, { plans: [] }, 'wrong')).status, 401); assert.equal((await report(run, { plans: [] })).status, 400);
  const by = w => run.notes.find(n => n.text.includes(w)).id;
  assert.equal((await report(run, { plans: [{ title: 'Sort caps by year', summary: 'Adds a year field and a sort button.', steps: ['Add a year to each cap', 'Add the button'], caution: 'Most caps have no year yet.', notes: [by('sort caps')] }, { title: 'Bigger letters on the map', summary: 'Makes the country names easier to read.', steps: ['Raise the letter size'], notes: [by('bigger')] }] })).status, 200);
  assert.equal((await report(run, { plans: [] })).status, 401, 'the key works only once');
  await o.reload(); await o.waitForSelector('[data-act=build]'); await shot(o, 'inbox-plans'); assert.equal(await o.locator('[data-act=build]').count(), 2); ok('plans arrive, every note is attached to one');

  /* build, fail, build again, undo */
  let c = card(o, 'Bigger letters on the map'); await c.locator('summary', { hasText: 'Add something' }).click(); await c.locator('[data-remark]').fill('Only on phones.'); await c.locator('[data-act=build]').click(); await o.waitForSelector('text=Being built');
  run = await until('the build run', () => s.runs.length === 2 && s.runs[1]); assert.equal(run.kind, 'build'); assert.equal(run.remark_from_owner, 'Only on phones.'); assert.equal(run.plan.title, 'Bigger letters on the map');
  assert.equal((await report(run, { done: true, said: 'x' })).status, 400, 'a build without commits cannot be undone'); await report(run, { failed: true, said: 'A test failed.' });
  await o.reload(); await card(o, 'A test failed.').locator('[data-act=build]').click(); run = await until('the second build', () => s.runs.length === 3 && s.runs[2]); await report(run, { done: true, commits: ['abcdef1'], said: 'The letters are bigger on phones.' });
  await o.reload(); await o.locator('main > details summary', { hasText: '1 plan' }).click(); await shot(o, 'inbox-done'); c = card(o, 'Bigger letters on the map'); await c.locator('[data-act=undo]').click(); assert.equal(s.runs.length, 3, 'undo needs a second tap'); await c.locator('[data-act=undo]').click();
  run = await until('the undo run', () => s.runs.length === 4 && s.runs[3]); assert.equal(run.kind, 'undo'); assert.deepEqual(run.plan.commits, ['abcdef1']); await report(run, { done: true, said: 'Back to how it was.' }); assert.equal((await state()).plans.find(p => /Bigger/.test(p.title)).state, 'undone'); ok('build, failed build, second try and undo');
  const two = await o.evaluate(async id => (await Promise.all([1, 2].map(() => fetch('/api/owner/plan/' + id, { method: 'POST', body: '{"act":"build"}' })))).map(r => r.status).sort(), (await state()).plans.find(p => /Sort/.test(p.title)).id); assert.deepEqual(two, [200, 409]); await until('one run', () => s.runs.length === 5); await tick(300); assert.equal(s.runs.length, 5); ok('tapping twice builds once');

  /* cancelling the link */
  await o.reload(); await o.waitForSelector('[data-who=cancel]'); await shot(o, 'inbox-people'); await o.click('[data-who=cancel]'); await o.click('[data-who=cancel]'); await o.waitForSelector('text=Link cancelled.');
  assert.equal((await b.ctx.request.get(s.url + '/caps/')).status(), 401); await A.evaluate(() => dispatchEvent(new Event('focus'))); await until('the notice', async () => /stopped working/.test(await text(A, '#problem'))); ok('a cancelled link stops at once');
  const cross = await fetch(s.url + '/api/owner/people', { method: 'POST', headers: { Origin: 'https://elsewhere.example', Cookie: (await owner.ctx.cookies()).map(c => `${c.name}=${c.value}`).join('; ') }, body: '{}' }); assert.equal(cross.status, 403);
  let last; for (let i = 0; i < 9; i++) last = (await fetch(s.url + '/api/owner/login', { method: 'POST', headers: { Origin: s.url }, body: '{"code":"guess"}' })).status; assert.equal(last, 429); ok('other sites and guessing are refused');
  }
  if (part === 'pages') {
  /* every page, on a phone and a tablet: no errors, nothing wider than the screen, every picture loads */
  const get = f => A.evaluate(x => fetch(`data/${x}.json`).then(r => r.json()), f), [caps, makers, boards] = [await get('caps'), await get('makers'), await get('boards')];
  const all = ['caps', 'makers', 'map', 'unknown', 'backup', 'add', 'check', ...boards.flatMap(x => ['board-' + x.id, 'full-' + x.id]), ...caps.map(x => 'cap-' + x.id), ...makers.map(x => 'maker-' + x.id), ...caps.slice(0, 12).map(x => 'edit-' + x.id)];
  const walk = async (p, list) => p.evaluate(async list => { const bad = [];
    for (const at of list) { location.hash = at; await new Promise(r => setTimeout(r, 12)); const m = document.querySelector('#main');
      if (!m.querySelector('h1') || /^Not here|did not load/.test(m.querySelector('h1').textContent)) bad.push(at + ' is missing');
      if (document.documentElement.scrollWidth > innerWidth) bad.push(at + ' is too wide'); } return bad; }, list);
  const bad = (await Promise.all([walk(A, all), walk(B, all)])).flat(); assert.deepEqual(bad, []); ok(`${all.length} pages on a phone and a tablet`);
  const gone = await A.evaluate(async l => (await Promise.all(l.map(async u => ((await fetch(u, { method: 'HEAD' })).ok ? '' : u)))).filter(Boolean), [...caps.map(x => `img/caps/${x.id}.webp`), ...boards.map(x => x.img)]); assert.deepEqual(gone, []); ok('every picture is there');
  /* checking a cap against the collection */
  await B.goto(s.url + '/caps/#check'); await B.waitForSelector('#c-file', { state: 'attached' }); await B.setInputFiles('#c-file', fileURLToPath(new URL('../../img/caps/shiner-frost.webp', import.meta.url)));
  await until('the match', () => B.evaluate(() => { const v = document.querySelector('#verdict'); return v?.dataset.level === 'likely' && v.dataset.top === 'shiner-frost'; }), 40000); ok('the camera check knows a cap it has');
  }
  assert.deepEqual(errors, []); console.log(`ALL GOOD: ${part}`);
} catch (e) { console.log('FAILED', part, e.stack?.slice(0, 1500), errors.slice(0, 5), s.log().split('\n').filter(l => /ERROR|rror:/.test(l)).slice(-6).join('\n')); process.exitCode = 1; }
finally { await browser.close(); s.stop(); setTimeout(() => process.exit(), 500); }
