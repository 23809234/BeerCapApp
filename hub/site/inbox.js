const $ = (s, el = document) => el.querySelector(s), main = $('#main');
const h = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const call = async (path, body) => {
  const r = await fetch('/api/owner/' + path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || 'That did not work. Try again.'), { status: r.status });
  return d;
};
let toastTimer, now = null, last = '';
const toast = t => { $('#toast').textContent = t; $('#toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 5000); };
const when = t => { const m = Math.round((now.now - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
const app = id => now.apps.find(a => a.id === id)?.name || id;

const quote = n => `<blockquote><p>${n.text ? h(n.text) : n.state === 'sound' ? '<i>Writing down what was said.</i>' : '<i>The words could not be made out. Listen to it, then type them in.</i>'}</p>
  <p class="soft">${h(n.name)}, ${h(when(n.at))}, looking at ${h(n.screen.replace(/ · .*/, ''))}. ${h(n.device.replace(/,.*?(, home screen)?$/, '$1'))}, version ${h(n.version)}.</p>
  ${n.kind === 'voice' ? `<div><button type="button" class="plain" data-play="${h(n.id)}">Listen${n.secs ? ` (${n.secs} s)` : ''}</button></div>` : ''}</blockquote>`;
const fix = n => `<details><summary>Fix the words</summary><form data-words="${h(n.id)}"><textarea name="text" aria-label="What was said" maxlength="5000">${h(n.text)}</textarea><button>Save</button></form></details>`;
const run = j => (j ? `<p class="soft">${j.state === 'waiting' ? h(j.said || 'Starting Claude.') : 'Claude is on it.'}${/^https:\/\/claude\.ai\//.test(j.url) ? ` <a href="${h(j.url)}" target="_blank" rel="noopener">Watch</a>` : ''}</p>` : '');

function plan(p) {
  const notes = now.notes.filter(n => n.plan === p.id), open = p.state === 'planned' || p.state === 'failed', job = now.jobs.find(j => j.plan === p.id);
  return `<article class="card${open ? ' now' : ''}" data-plan="${h(p.id)}"><p class="soft">${h(app(p.app))}${{ failed: '. The last try did not work', live: '. Live', undone: '. Undone', declined: '. Not now', building: '. Being built', undoing: '. Being undone' }[p.state] || ''}</p>
  <h3>${h(p.title)}</h3><p>${h(p.summary)}</p>
  ${p.steps.length ? `<ol>${p.steps.map(s => `<li>${h(s)}</li>`).join('')}</ol>` : ''}${p.caution ? `<p class="warn">${h(p.caution)}</p>` : ''}${p.result ? `<p>${h(p.result)}</p>` : ''}
  <details${open ? ' open' : ''}><summary>What they said</summary>${notes.map(quote).join('')}</details>
  ${run(job)}
  ${open ? `<details><summary>Add something for Claude</summary><textarea data-remark maxlength="1000" aria-label="Add something for Claude"></textarea></details><div class="row"><button type="button" class="main" data-act="build"${now.claude ? '' : ' disabled'}>Build it</button><button type="button" data-act="no">Not now</button></div>` : ''}
  ${p.state === 'live' ? '<div class="row"><button type="button" data-act="undo">Undo</button></div>' : p.state === 'declined' ? '<div class="row"><button type="button" data-act="back">Bring it back</button></div>' : ''}</article>`;
}
function fresh(n) {
  return `<article class="card" data-note="${h(n.id)}"><p class="soft">${h(app(n.app))}${n.state === 'stuck' ? '. Claude could not plan this one' : ''}</p>${quote(n)}${n.kind === 'voice' ? fix(n) : ''}
  <div class="row">${n.state === 'unheard' ? '<button type="button" data-note-act="hear">Try the recording again</button>' : ''}<button type="button" data-note-act="dismiss">Dismiss</button></div></article>`;
}
const person = p => `<div class="person" data-person="${h(p.id)}"><h3>${h(p.name)}</h3><p class="soft">${p.off ? 'Link cancelled.' : p.seen ? `Last opened ${h(when(p.seen))}.` : 'Has not opened it yet.'}</p>
  ${p.links.map(l => `<div class="row"><b>${h(app(l.app))}</b><button type="button" data-link="${h(l.url)}" data-name="${h(app(l.app))}">Send the link</button></div>`).join('')}
  <div class="row">${p.off ? '<button type="button" class="plain" data-who="renew">Give a new link</button><button type="button" class="plain" data-who="remove">Remove</button>' : '<button type="button" class="plain" data-who="cancel">Cancel the link</button><button type="button" class="plain" data-who="renew">Replace the link</button>'}</div></div>`;

function draw() {
  const by = (...s) => now.plans.filter(p => s.includes(p.state)), wait = by('planned', 'failed'), moving = by('building', 'undoing'), done = by('live', 'undone', 'declined');
  const news = now.notes.filter(n => ['new', 'sound', 'unheard', 'stuck'].includes(n.state)), planning = now.notes.filter(n => n.state === 'planning'), gone = now.notes.filter(n => n.state === 'dismissed');
  const ready = [...new Set(news.filter(n => n.state === 'new' || n.state === 'stuck').map(n => n.app))];
  main.innerHTML = `
  <h2>Waiting for you</h2>${wait.map(plan).join('') || '<p class="soft">Nothing right now.</p>'}
  ${moving.length || planning.length ? `<h2>On its way</h2>${moving.map(plan).join('')}${planning.length ? `<div class="card"><h3>A plan is being written</h3>${planning.map(quote).join('')}${now.jobs.filter(j => j.kind === 'plan').map(run).join('')}</div>` : ''}` : ''}
  <h2>New notes</h2>${news.map(fresh).join('') || '<p class="soft">No new notes.</p>'}
  ${ready.length ? (now.claude ? `<div class="row">${ready.map(a => `<button type="button" data-now="${h(a)}">Plan ${ready.length > 1 ? `for ${h(app(a))} ` : ''}now</button>`).join('')}<span class="soft">Otherwise the plan is written a few minutes after the last note.</span></div>` : '<div class="row"><button type="button" data-copy>Copy the notes for Claude</button><span class="soft">Claude is not connected yet, so plans are not written by themselves.</span></div>') : ''}
  ${done.length ? `<h2>Done</h2><details><summary>${done.length} ${done.length === 1 ? 'plan' : 'plans'}</summary>${done.map(plan).join('')}</details>` : ''}
  ${gone.length ? `<details><summary>${gone.length} dismissed</summary>${gone.map(n => `<div class="card" data-note="${h(n.id)}">${quote(n)}<button type="button" data-note-act="back">Bring it back</button></div>`).join('')}</details>` : ''}
  <h2>People</h2><div class="card">${now.people.map(person).join('') || '<p class="soft">Nobody yet. Add yourself first to try it on your phone.</p>'}</div>
  <form class="card" id="add"><label for="who">Add a person</label><input type="text" id="who" name="name" maxlength="40" placeholder="Name" autocomplete="off">
    <div class="row">${now.apps.map((a, i) => `<label class="tick"><input type="checkbox" name="app" value="${h(a.id)}"${i || now.apps.length > 1 ? '' : ' checked'}>${h(a.name)}</label>`).join('')}</div><button class="main">Make a link</button></form>
  <h2>Apps</h2><div class="row">${now.apps.map(a => `<a class="btn" href="/${h(a.id)}/">Open ${h(a.name)}</a>`).join('')}</div>`;
  $('#leave').hidden = false;
}
function login(text = '') {
  $('#leave').hidden = true;
  main.innerHTML = `<h2>Sign in</h2><form id="login" class="card"><label for="code">Your owner code</label><input type="password" id="code" name="code" autocomplete="current-password" required><button class="main">Sign in</button><p class="soft" role="alert">${h(text)}</p></form>`;
}
// Refreshing never wipes something half typed or a recording that is playing
const busy = () => main.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName) || [...main.querySelectorAll('textarea[data-remark], #who')].some(t => t.value) || !!$('audio', main);
async function load(force) {
  try {
    const d = await call('state'), { now: _, ...rest } = d, text = JSON.stringify(rest);
    if (!force && (text === last || busy())) return;
    const open = new Set([...main.querySelectorAll('details[open] > summary')].map(s => s.textContent)), y = scrollY;
    now = d; last = text; draw();
    for (const s of main.querySelectorAll('.wide > details > summary, main > details > summary')) if (open.has(s.textContent)) s.parentNode.open = true;
    scrollTo(0, y);
  } catch (e) { if (e.status === 401) { if (!$('#login')) login(); } else if (force) toast(e.message); }
}
const act = async (button, job, text) => { button.disabled = true; try { await job(); if (text) toast(text); await load(true); } catch (e) { button.disabled = false; toast(e.message); if (e.status === 409) load(true); } };
const sure = new WeakSet(); // the second tap means it
const twice = (b, text) => { if (sure.has(b)) return true; sure.add(b); const was = b.textContent; b.textContent = text; setTimeout(() => { sure.delete(b); b.textContent = was; }, 4000); return false; };

main.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  const planId = b.closest('[data-plan]')?.dataset.plan, noteId = b.closest('[data-note]')?.dataset.note, who = b.closest('[data-person]')?.dataset.person;
  if (d.play) {
    b.disabled = true;
    try { const s = await call('audio/' + d.play), a = new Audio(URL.createObjectURL(new Blob([Uint8Array.from(atob(s.data), c => c.charCodeAt(0))], { type: s.type }))); a.controls = true; b.replaceWith(a); a.play().catch(() => {}); } catch (x) { b.disabled = false; toast(x.message); }
  } else if (d.act) {
    if (d.act === 'undo' && !twice(b, 'Tap again to undo it')) return;
    const remark = b.closest('[data-plan]').querySelector('[data-remark]')?.value;
    act(b, () => call('plan/' + planId, { act: d.act, remark }), { build: 'On it. It goes live once the tests pass.', undo: 'On it. The old version comes back in a few minutes.' }[d.act]);
  } else if (d.noteAct) act(b, () => call('note/' + noteId, { act: d.noteAct }));
  else if (d.now) act(b, () => call('plan-now', { app: d.now }), 'Claude is writing the plan.');
  else if ('copy' in d) {
    const list = now.notes.filter(n => n.state === 'new').map(n => `App: ${app(n.app)}\nScreen: ${n.screen}\nVersion: ${n.version}\nNote: ${n.text}`).join('\n\n');
    navigator.clipboard.writeText(list).then(() => toast('Copied. Paste it to Claude.'), () => toast('Copying is not allowed here.'));
  } else if (d.link) {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) navigator.share({ title: d.name, url: d.link }).catch(() => {});
    else navigator.clipboard.writeText(d.link).then(() => toast('Link copied.'), () => toast(d.link));
  } else if (d.who) {
    if (d.who !== 'remove' && !(d.who === 'renew' && b.previousElementSibling === null) && !twice(b, 'The old link stops working. Tap again')) return;
    act(b, () => call('people/' + who, { act: d.who }));
  }
});
document.addEventListener('submit', e => {
  e.preventDefault(); const f = e.target, b = $('button', f), data = new FormData(f);
  if (f.id === 'login') { b.disabled = true; call('login', { code: data.get('code') }).then(() => load(true), x => { login(x.message); $('#code').focus(); }); }
  if (f.id === 'add') act(b, () => call('people', { name: data.get('name'), apps: data.getAll('app') }), 'Added. Send them the link.');
  if (f.dataset.words) act(b, () => call('note/' + f.dataset.words, { act: 'words', text: data.get('text') }), 'Saved.');
});
$('#leave').onclick = () => call('logout', {}).then(() => { last = ''; login(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
setInterval(() => { if (!document.hidden && now) load(); }, 15000);
load(true);
