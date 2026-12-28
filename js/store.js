// Saves changes on top of the built-in collection. Three modes, one interface:
//   hosted    published on claude.ai, saved to the page's shared database
//   local     any other host, saved in this browser (IndexedDB)
//   readonly  nothing can be saved in this view
// Each cap that was changed or added has one record: { ...only the changed fields }.

const LIMIT = 10000;

export async function openStore(onRecords, onProblem) {
  if (window.claude?.use) {
    const late = setTimeout(() => onProblem('Saved changes are taking a while to load. The built-in collection is shown for now.'), LIMIT);
    try {
      const db = await window.claude.use('db');
      if (db) return hosted(db, await window.claude.use('assets'), onRecords, onProblem, () => clearTimeout(late));
    } catch { /* falls through to read only */ }
    clearTimeout(late);
    return readonly();
  }
  try { return await local(onRecords); } catch { return readonly(); }
}

const readonly = () => ({
  mode: 'readonly', photos: false, ready: Promise.resolve(),
  put: refuse, remove: refuse, putPhoto: refuse, dropPhoto: async () => {}, photoUrl: () => '', photoBlob: async () => null,
});
async function refuse() { throw new Error('Changes cannot be saved in this view.'); }

function hosted(db, assets, onRecords, onProblem, settled) {
  const caps = db.collection('caps');
  let ready, fail;
  const first = new Promise((ok, no) => { ready = ok; fail = no; });
  first.catch(() => {});
  caps.onSnapshot(snap => {
    onRecords(new Map(snap.docs.map(d => [d.id, d.data()])));
    if (!snap.metadata.fromCache) { settled(); onProblem(''); ready(); }
  }, () => {
    settled();
    onProblem('Lost the connection to saved changes. Reload the page to try again.');
    fail(new Error('Not connected to saved changes. Reload the page and try again.'));
  });
  const queue = new Map(); // one write at a time per cap
  const inOrder = (id, job) => {
    const next = (queue.get(id) || Promise.resolve()).catch(() => {}).then(job);
    queue.set(id, next);
    return next;
  };
  const explain = e => {
    if (e?.code === 'invalid_argument') throw new Error('You can look at this collection but not change it.');
    if (e?.code === 'quota_exceeded') throw new Error('The collection is out of storage space.');
    throw new Error(e?.message || 'That did not save. Try again.');
  };
  return {
    mode: 'hosted', photos: !!assets,
    ready: first, // saved changes have really been read; nothing may be written before this
    put: (id, rec) => inOrder(id, () => caps.doc(id).set(rec)).catch(explain),
    remove: id => inOrder(id, () => caps.doc(id).delete()).catch(explain),
    putPhoto: async blob => {
      if (!assets) throw new Error('Only editors can add photos here.');
      return (await assets.upload(blob).catch(explain)).id;
    },
    dropPhoto: async ref => { try { await assets?.delete(ref); } catch { /* already gone */ } },
    photoUrl: ref => '/_blob/' + encodeURIComponent(ref),
    photoBlob: async ref => { const r = await fetch('/_blob/' + encodeURIComponent(ref)); return r.ok ? r.blob() : null; },
  };
}

async function local(onRecords) {
  const db = await new Promise((ok, no) => {
    const r = indexedDB.open('cap-wall', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('caps'); r.result.createObjectStore('photos'); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  const run = (name, mode, job) => new Promise((ok, no) => {
    const t = db.transaction(name, mode), r = job(t.objectStore(name));
    t.oncomplete = () => ok(r.result);
    t.onabort = t.onerror = () => no(new Error(t.error?.name === 'QuotaExceededError' ? 'This browser is out of storage space.' : 'That did not save. Try again.'));
  });
  const readAll = async name => {
    const keys = await run(name, 'readonly', s => s.getAllKeys()), values = await run(name, 'readonly', s => s.getAll());
    return new Map(keys.map((k, i) => [k, values[i]]));
  };
  const records = await readAll('caps'), photos = await readAll('photos');
  const urls = new Map([...photos].map(([k, b]) => [k, URL.createObjectURL(b)]));
  const tell = () => onRecords(new Map(records));
  const ready = new Promise(ok => setTimeout(() => { tell(); ok(); }));
  let asked = false; // ask the browser once not to clear these changes when space runs low
  const keep = () => { if (!asked) { asked = true; navigator.storage?.persist?.().catch(() => {}); } };
  return {
    mode: 'local', photos: true, ready,
    put: async (id, rec) => { keep(); await run('caps', 'readwrite', s => s.put(rec, id)); records.set(id, rec); tell(); },
    remove: async id => { await run('caps', 'readwrite', s => s.delete(id)); records.delete(id); tell(); },
    putPhoto: async blob => {
      const ref = 'photo-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      await run('photos', 'readwrite', s => s.put(blob, ref));
      photos.set(ref, blob); urls.set(ref, URL.createObjectURL(blob));
      return ref;
    },
    dropPhoto: async ref => { await run('photos', 'readwrite', s => s.delete(ref)); photos.delete(ref); },
    photoUrl: ref => urls.get(ref) || '',
    photoBlob: async ref => photos.get(ref) || null,
  };
}
