// Shared saving for any app. Everything is kept on the device first, so it works without a signal,
// and goes online as soon as there is one. Same interface as the cap app's own js/store.js.
const HOLD = 400, OFTEN = 45 * 1000, MOST = 30;

const act = (rec, op) => { // the record after a change, or undefined when nothing is left
  const out = op.del ? {} : { ...rec };
  for (const [k, v] of Object.entries(op.set || {})) if (v === null) delete out[k]; else out[k] = v;
  return Object.keys(out).length ? out : undefined;
};
const join = (a, b) => (!a || b.del ? b : { ...a, set: { ...a.set, ...b.set } });
const toText = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(blob); });

export async function openShared(app, onRecords, onProblem) {
  const api = `/api/${app}/`, db = await open(`hub-${app}`).catch(() => null);
  const read = async name => { if (!db) return new Map(); const [k, v] = await Promise.all([run(name, 'readonly', s => s.getAllKeys()), run(name, 'readonly', s => s.getAll())]); return new Map(k.map((x, i) => [x, v[i]])); };
  const run = (names, mode, job) => new Promise((ok, no) => {
    const t = db.transaction(names, mode), r = job(t.objectStore([names].flat()[0]), t);
    t.oncomplete = () => ok(r?.result);
    t.onabort = t.onerror = () => no(new Error(t.error?.name === 'QuotaExceededError' ? 'This device is out of storage space.' : 'That did not save. Try again.'));
  });
  const write = (names, job) => (db ? run(names, 'readwrite', job) : Promise.resolve());

  // recs: what is online. out: changes made here that are not online yet. Shown: one on top of the other.
  const [recs, out, photos, facts] = await Promise.all(['recs', 'out', 'photos', 'facts'].map(read));
  let shown = new Map(), known = new Set(), cut = false, busy = null, again = false, soon, asked = false, state = '';
  const urls = new Map([...photos].map(([k, p]) => [k, URL.createObjectURL(p.blob)]));
  const tell = () => {
    shown = new Map(recs);
    for (const [id, op] of out) { const r = act(recs.get(id), op); r ? shown.set(id, r) : shown.delete(id); }
    known = new Set([...shown.values()].map(r => r.photo).filter(Boolean));
    onRecords(new Map(shown));
  };
  const say = () => {
    const n = out.size, text = cut ? 'This link has stopped working. Nothing new can be saved online.'
      : state === 'ok' && !n ? 'Saved online, for everyone who has this app.'
        : n ? `${n} ${n === 1 ? 'change is' : 'changes are'} kept on this device and will go online by ${n === 1 ? 'itself' : 'themselves'}.` : 'Showing what was last saved on this device.';
    const el = document.querySelector('#saved-where'); if (el) el.textContent = text;
  };

  const ask = async (path, body) => {
    const r = await fetch(api + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout?.(30000) });
    if (r.status === 401 || r.status === 403) { cut = true; onProblem('This link has stopped working. Ask for a new one. What is on this device stays here.'); }
    if (!r.ok) throw Object.assign(new Error('Not online.'), { status: r.status });
    return r.json();
  };
  async function once() {
    for (const [ref, p] of photos) if (!p.sent && known.has(ref)) { // pictures first, so nobody sees a change without its picture
      try { await ask('photo/' + ref, { type: p.blob.type, data: await toText(p.blob) }); } catch (e) { if (!(e.status >= 400 && e.status < 500) || cut) throw e; } // refused for good: do not try forever
      p.sent = true; await write('photos', s => s.put(p, ref));
    }
    const sent = [...out].slice(0, MOST), d = await ask('sync', { since: facts.get('n') || 0, ops: sent.map(([id, op]) => ({ id, ...op })) });
    const gone = sent.filter(([id, op]) => out.get(id) === op).map(([id]) => id); // changed again meanwhile: keep it for the next round
    if (d.all) recs.clear();
    for (const [id, r] of d.recs) r ? recs.set(id, r) : recs.delete(id);
    for (const id of gone) out.delete(id);
    facts.set('n', d.n);
    await write(['recs', 'out', 'facts'], (s, t) => {
      if (d.all) s.clear();
      for (const [id, r] of d.recs) r ? s.put(r, id) : s.delete(id);
      for (const id of gone) t.objectStore('out').delete(id);
      t.objectStore('facts').put(d.n, 'n');
    });
    if (d.recs.length || d.all) tell();
    if (d.refused.length) onProblem('One change could not be saved online.'); else onProblem('');
    if (sent.length === MOST) again = true;
  }
  async function fetchPhotos() {
    const want = [...known].filter(ref => !photos.has(ref)).values(); let got = 0;
    await Promise.all([1, 2, 3].map(async () => { for (const ref of want) try {
      const r = await fetch(api + 'photo/' + ref); if (!r.ok) continue;
      const p = { blob: await r.blob(), sent: true }; photos.set(ref, p); urls.set(ref, URL.createObjectURL(p.blob)); got++;
      await write('photos', s => s.put(p, ref));
    } catch { /* next time */ } }));
    if (got) tell();
  }
  function sync() {
    if (cut) return Promise.resolve();
    if (busy) { again = true; return busy; }
    return busy = (async () => {
      try { do { again = false; await once(); } while (again && !cut); state = 'ok'; say(); await fetchPhotos(); }
      catch { state = 'off'; } finally { busy = null; say(); }
    })();
  }
  const change = async (id, op) => {
    if (JSON.stringify(op).length > 18000) throw new Error('That is too much text to save.');
    if (!asked) { asked = true; navigator.storage?.persist?.().catch(() => {}); }
    const next = join(out.get(id), op);
    await write('out', s => s.put(next, id)); out.set(id, next); tell(); say();
    clearTimeout(soon); soon = setTimeout(sync, HOLD);
  };

  addEventListener('online', sync); addEventListener('focus', sync);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  setInterval(() => { if (!document.hidden) sync(); }, OFTEN);
  const first = facts.has('n') ? null : sync(); // the very first time, wait for what is already there
  const ready = Promise.race([first || Promise.resolve(), new Promise(ok => setTimeout(ok, 6000))]).then(() => { tell(); setTimeout(say); if (!first) sync(); });
  return {
    mode: 'local', photos: true, ready,
    put: (id, rec) => {
      const was = shown.get(id) || {}, set = {};
      for (const k in rec) if (JSON.stringify(rec[k]) !== JSON.stringify(was[k])) set[k] = rec[k];
      for (const k in was) if (!(k in rec)) set[k] = null;
      return Object.keys(set).length ? change(id, { set }) : Promise.resolve();
    },
    remove: id => change(id, { del: true }),
    putPhoto: async blob => {
      const ref = 'photo-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9), p = { blob, sent: false };
      await write('photos', s => s.put(p, ref)); photos.set(ref, p); urls.set(ref, URL.createObjectURL(blob));
      return ref;
    },
    dropPhoto: async ref => { await write('photos', s => s.delete(ref)); photos.delete(ref); }, // the online copy stays, in case it is wanted back
    photoUrl: ref => urls.get(ref) || (known.has(ref) ? api + 'photo/' + encodeURIComponent(ref) : ''),
    photoBlob: async ref => { if (photos.has(ref)) return photos.get(ref).blob; const r = await fetch(api + 'photo/' + encodeURIComponent(ref)); return r.ok ? r.blob() : null; },
  };
}

function open(name) {
  return new Promise((ok, no) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => { for (const s of ['recs', 'out', 'photos', 'facts']) r.result.createObjectStore(s); };
    r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => no(r.error);
  });
}
