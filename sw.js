// Keeps a copy of the app on the device so it opens without a signal.
// Online, the newest files always win. The copy is used only when the network fails or takes too long.
const COPY = 'cap-wall', WAIT = 4000;
const SHELL = ['./', 'css/app.css', 'js/app.js', 'js/collection.js', 'js/store.js', 'js/cropper.js', 'js/map.js', 'js/match.js', 'js/check.js', 'js/full.js', 'data/caps.json', 'data/makers.json', 'data/boards.json', 'data/world.json', 'manifest.webmanifest', 'img/icon.svg', 'img/icon-180.png'];

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(COPY).then(c => c.addAll(SHELL))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// 'no-cache' asks the server whether the file changed instead of trusting the browser's own cache.
const fresh = req => fetch(req, { cache: 'no-cache' });
const keep = async (req, res) => { if (res.ok) await (await caches.open(COPY)).put(req, res.clone()); return res; };
async function newest(req) {
  const key = req.mode === 'navigate' ? './' : req, net = fresh(req).then(r => keep(key, r));
  net.catch(() => {});
  const late = new Promise((_, no) => setTimeout(() => no(new Error('slow')), WAIT));
  try { return await Promise.race([net, late]); }
  catch { return (await caches.match(key)) || net; }
}
async function picture(req, e, get = fresh) { // shown from the copy at once, refreshed for next time
  const old = await caches.match(req), net = get(req).then(r => keep(req, r));
  if (!old) return net;
  e.waitUntil(net.catch(() => {}));
  return old;
}
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) return e.respondWith(picture(req, e, fetch));
  if (url.origin !== location.origin) return;
  e.respondWith(/\/img\/(caps|boards)\//.test(url.pathname) ? picture(req, e) : newest(req));
});
