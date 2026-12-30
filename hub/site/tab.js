// The small red tab at the top right of every app. It rolls out a strip with two buttons, type or talk,
// and sends the note with the app's version and the screen it was sent from.
const me = document.querySelector('script[data-app]'), { app, version } = me.dataset;
const LONGEST = 180, icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const KEYS = icon('<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 9.5h.01M9 9.5h.01M12 9.5h.01M15 9.5h.01M18 9.5h.01M6 12.2h.01M9 12.2h.01M12 12.2h.01M15 12.2h.01M18 12.2h.01M8 15.2h8"/>');
const MIC = icon('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"/>');
const ROLL = icon('<path d="M10 6l6 6-6 6M19 5v14"/>');

const box = document.createElement('div'); box.id = 'hub-notes';
const root = box.attachShadow({ mode: 'open' });
root.innerHTML = `<style>
:host { all: initial; position: fixed; z-index: 2147483000; top: calc(env(safe-area-inset-top, 0px) + var(--hub-top, 0px)); right: 0; color-scheme: light; font: 16px/1.45 system-ui, sans-serif; color: #2a1a12; -webkit-tap-highlight-color: transparent }
* { box-sizing: border-box } [hidden] { display: none !important }
button { font: inherit; color: inherit; cursor: pointer; touch-action: manipulation }
button:focus-visible, textarea:focus-visible { outline: 3px solid #1f5fae; outline-offset: 2px }
svg { width: 26px; height: 26px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; display: block }
#tab { position: absolute; top: 0; right: 0; width: 20px; height: 34px; padding: 0; border: 0; background: none }
#tab::before { content: ""; position: absolute; top: 5px; right: 0; width: 6px; height: 22px; border-radius: 3px 0 0 3px; background: #b3221c; opacity: .6; transition: width .15s, opacity .15s }
#tab:hover::before, #tab:focus-visible::before { width: 11px; opacity: 1 }
#roll { position: absolute; top: 4px; right: 0; width: min(330px, 100vw - 12px); filter: drop-shadow(0 3px 8px rgb(0 0 0 / .32)); pointer-events: none }
#strip { margin-left: auto; width: 0; height: 56px; overflow: hidden; display: flex; justify-content: flex-end; background: linear-gradient(#fdf6e4, #f3e6c8); transition: width .3s cubic-bezier(.3, .7, .3, 1); pointer-events: auto; visibility: hidden }
.open #strip { width: 172px; visibility: visible }
#rod { position: absolute; top: -3px; right: 0; width: 11px; height: 62px; border-radius: 4px / 7px; background: linear-gradient(90deg, #7d1511, #d2473d 38%, #a61e19 62%, #6e120e); transition: right .3s cubic-bezier(.3, .7, .3, 1); visibility: hidden }
.open #rod { right: 171px; visibility: visible }
#strip button { flex: none; width: 56px; height: 56px; display: grid; place-items: center; padding: 0; border: 0; background: none }
#strip button:hover { background: rgb(120 70 20 / .12) } #strip button[aria-pressed=true] { color: #b3221c }
#strip #shut { width: 52px; color: #7a5f43; border-left: 1px solid rgb(120 70 20 / .22) }
#sheet { margin: 4px 6px 0 0; padding: 14px 16px 16px; background: linear-gradient(#fdf6e4, #f7ecd3); border-top: 4px solid #b3221c; border-radius: 0 0 8px 8px; pointer-events: auto; animation: down .22s ease-out }
@keyframes down { from { clip-path: inset(0 0 100% 0) } to { clip-path: inset(0) } }
label, .head { display: block; font-weight: 650; margin-bottom: 8px }
textarea { width: 100%; min-height: 112px; padding: 10px 12px; font: 16px/1.45 system-ui, sans-serif; color: inherit; background: #fffdf7; border: 1px solid #b59c74; border-radius: 6px; resize: vertical; display: block }
.row { display: flex; gap: 10px; margin-top: 12px; align-items: center }
.main { min-height: 48px; padding: 0 20px; border: 0; border-radius: 7px; background: #a61e19; color: #fff; font-weight: 650 } .main:disabled { opacity: .55 }
.plain { min-height: 48px; padding: 0 12px; border: 0; background: none; text-decoration: underline; text-underline-offset: 3px }
p { margin: 10px 0 0; font-size: 14px; color: #5f4a35 } #clock { font-variant-numeric: tabular-nums; margin-left: auto; font-weight: 650 }
#level { height: 10px; border-radius: 5px; background: #e4d3ae; overflow: hidden } #level i { display: block; height: 100%; width: 4%; background: #b3221c; border-radius: 5px }
#said { position: relative; margin: 4px 6px 0 0; padding: 12px 16px; background: #2a1a12; color: #fdf6e4; border-radius: 8px; font-size: 15px; pointer-events: auto }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important } }
@media print { :host { display: none } }
</style>
<button id="tab" type="button" aria-label="Send a note about this app" aria-expanded="false"></button>
<div id="roll"><i id="rod"></i><div id="strip"><button id="type" type="button" aria-label="Type a note" aria-pressed="false">${KEYS}</button><button id="talk" type="button" aria-label="Talk instead" aria-pressed="false">${MIC}</button><button id="shut" type="button" aria-label="Roll it back up">${ROLL}</button></div>
<form id="sheet" hidden></form><div id="said" role="status" hidden></div></div>`;
document.body.append(box);
const $ = id => root.getElementById(id), sheet = $('sheet');
let way = '', rec = null, typed = '', saidTimer;

const wide = on => { $('roll').classList.toggle('open', on); $('tab').hidden = on; $('tab').setAttribute('aria-expanded', on); $('strip').inert = !on; };
wide(false);
const say = text => { $('said').textContent = text; $('said').hidden = false; clearTimeout(saidTimer); saidTimer = setTimeout(() => { $('said').hidden = true; }, 6000); };
function show(next) {
  way = next; $('type').setAttribute('aria-pressed', next === 'type'); $('talk').setAttribute('aria-pressed', next === 'talk'); sheet.hidden = !next;
}
function close(focus) { if (rec) return stop(false).then(() => close(focus)); show(''); wide(false); if (focus) $('tab').focus(); }

$('tab').onclick = () => { wide(true); $('said').hidden = true; $('type').focus({ preventScroll: true }); };
$('shut').onclick = () => close(true);
root.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') close(true); }); // the app's own shortcuts stay out of it
document.addEventListener('pointerdown', e => { if (!e.composedPath().includes(box) && !$('strip').inert && !rec && !typed.trim()) close(); });

/* ---------- type ---------- */
$('type').onclick = async () => {
  if (rec) await stop(false);
  show('type');
  sheet.innerHTML = '<label for="words">What should change, or what is not working?</label><textarea id="words" maxlength="5000"></textarea><div class="row"><button class="main">Send</button></div><p>It goes to the person who made this app, along with the screen you are on.</p>';
  const w = $('words'); w.value = typed; w.oninput = () => { typed = w.value; }; w.focus();
};
sheet.onsubmit = async e => {
  e.preventDefault();
  if (way === 'talk') return finish();
  if (!typed.trim()) return $('words').focus();
  await send({ kind: 'text', text: typed.trim() }); typed = '';
};

/* ---------- talk ---------- */
$('talk').onclick = async () => {
  if (rec || way === 'talk') return;
  show('talk'); sheet.innerHTML = '<span class="head">Starting the microphone.</span>';
  let stream;
  try {
    if (!window.MediaRecorder) throw 0;
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  } catch {
    if (way !== 'talk') return;
    await $('type').onclick();
    return sheet.querySelector('p').textContent = 'The microphone is not available here. Type your note, or use the microphone key on the keyboard.';
  }
  if (way !== 'talk') return stream.getTracks().forEach(t => t.stop()); // rolled up while the question was open
  const type = ['audio/webm;codecs=opus', 'audio/mp4', ''].find(t => !t || MediaRecorder.isTypeSupported(t)), parts = [];
  const r = new MediaRecorder(stream, { ...(type && { mimeType: type }), audioBitsPerSecond: 48000 }), began = Date.now();
  rec = { r, stream, parts, began, meter: null }; r.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  r.onerror = () => stop(false).then(() => { show(''); say('The recording stopped. Try again, or type it.'); });
  r.start(1000);
  sheet.innerHTML = '<div class="row" style="margin:0 0 10px"><span class="head" style="margin:0">Listening. Say what should change.</span><span id="clock">0:00</span></div><div id="level"><i></i></div><div class="row"><button class="main">Stop and send</button><button class="plain" type="button" id="drop">Throw away</button></div><p>The recording goes to the person who made this app, along with the screen you are on.</p>';
  $('drop').onclick = () => stop(false).then(() => { show(''); $('talk').focus(); });
  sheet.querySelector('.main').focus({ preventScroll: true });
  let heard = null;
  try { const ctx = new AudioContext(), a = ctx.createAnalyser(); a.fftSize = 512; ctx.createMediaStreamSource(stream).connect(a); const d = new Float32Array(512); heard = () => { a.getFloatTimeDomainData(d); return Math.sqrt(d.reduce((n, x) => n + x * x, 0) / 512); }; rec.ctx = ctx; } catch { /* no level bar */ }
  rec.meter = setInterval(() => {
    const s = Math.floor((Date.now() - began) / 1000); if ($('clock')) $('clock').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    const bar = sheet.querySelector('#level i'); if (bar && heard) bar.style.width = `${Math.min(100, 4 + heard() * 500)}%`;
    if (s >= LONGEST) finish();
  }, 120);
};
async function stop(keep) {
  const now = rec; if (!now) return null; rec = null; clearInterval(now.meter);
  await new Promise(ok => { if (now.r.state === 'inactive') return ok(); now.r.onstop = ok; now.r.stop(); });
  now.stream.getTracks().forEach(t => t.stop()); now.ctx?.close().catch(() => {});
  return keep ? { blob: new Blob(now.parts, { type: now.r.mimeType || now.parts[0]?.type || 'audio/mp4' }), secs: (Date.now() - now.began) / 1000 } : null;
}
async function finish() {
  const got = await stop(true); if (!got) return;
  if (got.secs < 1 || !got.blob.size) { show(''); return say('That was too short. Try again.'); }
  await send({ kind: 'voice', secs: got.secs, type: got.blob.type, sound: await toText(got.blob) });
}
const toText = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.lastIndexOf(',') + 1)); r.onerror = no; r.readAsDataURL(blob); });
// Locking the screen or switching apps cuts the microphone. What was said so far is sent.
document.addEventListener('visibilitychange', () => { if (document.hidden && rec) finish(); else if (!document.hidden) flush(); });

/* ---------- send, now or once there is a signal ---------- */
const store = new Promise((ok, no) => { const r = indexedDB.open(`hub-notes-${app}`, 1); r.onupgradeneeded = () => r.result.createObjectStore('out', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = no; });
store.catch(() => {});
const kept = async (mode, job) => { const t = (await store).transaction('out', mode), r = job(t.objectStore('out')); return new Promise((ok, no) => { t.oncomplete = () => ok(r.result); t.onerror = t.onabort = no; }); };
const post = async n => { const r = await fetch(`/api/${app}/notes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(n) }); if (!r.ok) throw Object.assign(new Error((await r.json().catch(() => ({}))).error), { status: r.status }); };
const device = () => { const u = navigator.userAgent, touch = navigator.maxTouchPoints > 1; const what = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) || (/Macintosh/.test(u) && touch) ? 'iPad' : /Android/.test(u) ? 'Android' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : 'Other'; return `${what}, ${innerWidth} by ${innerHeight}${matchMedia('(display-mode: standalone)').matches || navigator.standalone ? ', home screen' : ''}`; };
async function send(note) {
  const n = { id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12), ...note, version, device: device(), screen: `${document.title} (${location.hash || 'start'})` };
  for (const b of sheet.querySelectorAll('button')) b.disabled = true;
  let safe = true; try { await kept('readwrite', s => s.put(n)); } catch { safe = false; }
  let text;
  try { await post(n); if (safe) await kept('readwrite', s => s.delete(n.id)).catch(() => {}); text = 'Sent. Thank you.'; }
  catch (e) {
    if (e.status >= 400 && e.status < 500) { if (safe) await kept('readwrite', s => s.delete(n.id)).catch(() => {}); text = e.message || 'That did not send.'; }
    else text = safe ? 'Kept. It will be sent when there is a connection.' : 'That did not send. Try again when there is a connection.';
  }
  show(''); wide(false); say(text);
}
let flushing = false;
async function flush() {
  if (flushing || !navigator.onLine) return; flushing = true;
  try { for (const n of await kept('readonly', s => s.getAll())) { try { await post(n); } catch (e) { if (!(e.status >= 400 && e.status < 500)) break; } await kept('readwrite', s => s.delete(n.id)); } } catch { /* next time */ } finally { flushing = false; }
}
addEventListener('online', flush); flush();
if (new URLSearchParams(location.search).has('k')) history.replaceState(history.state, '', location.pathname + location.hash); // the key stays out of sight
