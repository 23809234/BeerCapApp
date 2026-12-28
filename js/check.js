// "Do I have this one?" Point the camera at a cap, or pick a photo, and see the closest caps in the collection.
// Everything happens on this device: the photo is not uploaded or kept.
import { describe, search, SIDE, SHOT } from './match.js';
import { cropper } from './cropper.js';

const LIKELY = 0.7, MAYBE = 0.55; // from tests on second photos of 57 of these caps, see README
// How far the camera picture is enlarged. Phones cannot focus closer than about 12 cm, where a cap is still small.
const CLOSER = 3.2;
const known = new Map();          // cap id: { src, d }

const small = (img, size) => {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, size, size);
  return g.getImageData(0, 0, size, size).data;
};
let learning;
// Describes every cap picture once, a few at a time so the camera stays smooth.
export function learn(caps, src, progress) {
  const go = async () => {
    const todo = caps.filter(c => src(c) && known.get(c.id)?.src !== src(c)); let done = caps.length - todo.length;
    for (const id of known.keys()) if (!caps.some(c => c.id === id)) known.delete(id);
    const one = async c => {
      const url = src(c), img = new Image(); img.src = url;
      try { await img.decode(); known.set(c.id, { src: url, d: describe(small(img, SIDE), SIDE, (SIDE - 1) / 2, (SIDE - 1) / 2, SIDE / 2) }); } catch { /* no picture, cannot be matched */ }
      if (++done % 10 === 0) { progress?.(done, caps.length); await new Promise(r => setTimeout(r)); }
    };
    const lanes = todo.values(); await Promise.all(Array.from({ length: 6 }, async () => { for (const c of lanes) await one(c); }));
    progress?.(caps.length, caps.length);
  };
  return (learning = (learning || Promise.resolve()).then(go));
}

export function checkView({ main, caps, src, h, crown, byline, offline, addPhoto }) {
  main.innerHTML = `<section class="band slim"><div class="wide"><h1>Do I have this one?</h1><p class="lead">Point the camera at a cap and it finds the closest ones in the collection.</p></div></section>
  <section class="after" id="main-start"><div class="wide check">
    <div class="shoot">
      <div class="finder" id="finder"><video id="cam" playsinline muted autoplay></video><canvas id="still" hidden></canvas><i class="ring" aria-hidden="true"></i><p id="cam-note" role="status">Starting the camera.</p></div>
      <div class="cut" hidden><canvas tabindex="0" aria-label="Photo. Drag or use the arrow keys to center the cap."></canvas><label><span>Zoom</span><input type="range" id="c-zoom" min="1" max="12" step="0.02" value="1"></label><p>Drag and zoom until the cap fills the circle. The result updates as you go.</p></div>
      <p class="acts"><button type="button" class="btn big-btn" id="snap" disabled>Check this cap</button><label class="ghost file"><input type="file" id="c-file" accept="image/*">Use a photo</label></p>
      <p class="fine" id="ready"></p>
    </div>
    <div id="verdict" role="status"><h2>How to get a good match</h2><ul class="tips"><li>Look straight down at the cap and fill the ring with it.</li><li>Turn away from bright lights. Glare hides the lettering.</li><li>It does not matter which way up the cap is.</li></ul></div>
  </div></section>`;
  document.title = 'Check a cap · Bottle cap wall';
  const $ = s => main.querySelector(s), video = $('#cam'), still = $('#still'), snap = $('#snap'), note = $('#cam-note');
  const crop = cropper($('.cut'), () => { clearTimeout(later); later = setTimeout(() => run(crop.shot(SHOT), () => crop.blob()), 350); });
  let stream = null, later, gone = false, mode = 'camera', turn = 0;
  const hosted = !!window.claude?.use; let asked = !hosted; // on claude.ai the camera may only be asked for after a tap

  const status = (n, all) => { if (!gone) $('#ready').textContent = n < all ? `Getting the caps ready, ${n} of ${all}.` : ''; };
  let ready;
  const refresh = () => { ready = learn(caps(), src, status).then(async () => { const t = await offline(); if (!gone) $('#ready').textContent = t; }); };
  refresh();

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia) return noCamera('This browser has no camera view. Use a photo instead.');
    note.hidden = false; note.textContent = 'Starting the camera.';
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (gone || document.hidden || mode !== 'camera') { s.getTracks().forEach(t => t.stop()); return; }
      stream = s; video.srcObject = s; await video.play();
      video.style.transform = `scale(${CLOSER})`;
      note.hidden = true; snap.disabled = false;
    } catch (e) {
      if (!gone) noCamera(e.name !== 'NotAllowedError' ? 'The camera did not start. Use a photo instead.' : hosted ? 'The camera is not available here. Use a photo instead.' : 'The camera is blocked. Allow it for this site in the settings, or use a photo.');
    }
  }
  function noCamera(text) { note.hidden = false; note.textContent = text; snap.hidden = true; $('.file').classList.replace('ghost', 'btn'); }
  function stop() { stream?.getTracks().forEach(t => t.stop()); stream = null; video.srcObject = null; }

  // the square around the ring, straight from the camera picture
  function grab(size) {
    const w = video.videoWidth, hh = video.videoHeight, side = Math.min(w, hh) / CLOSER;
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
    g.drawImage(video, (w - side) / 2, (hh - side) / 2, side, side, 0, 0, size, size);
    return c;
  }
  const circleOf = big => new Promise(ok => { // just the cap, for the page and for adding it
    const s = big.width * 0.8, c = document.createElement('canvas'); c.width = c.height = 640;
    c.getContext('2d').drawImage(big, (big.width - s) / 2, (big.width - s) / 2, s, s, 0, 0, 640, 640); c.toBlob(ok, 'image/jpeg', 0.9);
  });

  let url;
  async function run(shot, photo) {
    if (!shot) return;
    const me = ++turn, out = $('#verdict');
    snap.disabled = true; out.innerHTML = '<h2>Looking.</h2>';
    await ready; await new Promise(r => setTimeout(r, 30));
    if (me !== turn || gone) return;
    const list = caps().filter(c => known.has(c.id)), px = shot.getContext('2d').getImageData(0, 0, SHOT, SHOT).data;
    const score = search(px, list.map(c => known.get(c.id).d)), order = [...score.keys()].sort((a, b) => score[b] - score[a]).slice(0, 7).map(i => ({ c: list[i], s: score[i] }));
    const blob = await photo(); if (me !== turn || gone) return;
    URL.revokeObjectURL(url); url = URL.createObjectURL(blob);
    const [top, ...rest] = order, level = !top || top.s < MAYBE ? 'none' : top.s < LIKELY ? 'maybe' : 'likely';
    const twins = level === 'likely' ? rest.filter(x => x.s > LIKELY - 0.02) : [];
    out.dataset.level = level; out.dataset.top = top?.c.id || ''; out.dataset.score = top?.s.toFixed(3) || '';
    out.innerHTML = `<h2>${{ likely: 'Looks like you have it', maybe: 'Not sure, compare these', none: 'No close match, it may be new' }[level]}</h2>
      <p>${{ likely: twins.length ? 'There are look-alikes too. Check the color and small lettering.' : 'Check the color and small lettering before you decide.', maybe: 'Some caps are close. Hold it steadier, or away from the light, and try again.', none: 'These are the nearest, in case the photo was unclear.' }[level]}</p>
      ${top ? `<div class="versus"><figure><span class="crown" style="--e:#6d675e"><svg aria-hidden="true"><use href="#crown"/></svg><img src="${url}" alt="The cap you photographed"></span><figcaption>Your photo</figcaption></figure>
      <figure><a href="#cap-${h(top.c.id)}">${crown(top.c, true)}<figcaption><b>${h(top.c.name)}</b><small>${h(byline(top.c))}</small></figcaption></a></figure></div>
      <h3>${level === 'likely' ? 'Other close ones' : 'Also close'}</h3><ul class="grid row">${rest.map(({ c }) => `<li><a href="#cap-${h(c.id)}">${crown(c, true)}<b>${h(c.name)}</b></a></li>`).join('')}</ul>` : ''}
      ${addPhoto ? `<p class="acts"><button type="button" class="${level === 'none' ? 'btn' : 'ghost'}" id="add-this">Add it as a new cap</button></p>` : ''}`;
    if ($('#add-this')) $('#add-this').onclick = () => addPhoto(blob);
    snap.disabled = false;
    if (matchMedia('(max-width: 759px)').matches) out.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  snap.onclick = () => {
    if (!asked) { asked = true; snap.disabled = true; snap.textContent = 'Check this cap'; start(); return; }
    if (mode === 'still') { mode = 'camera'; still.hidden = true; snap.textContent = 'Check this cap'; if (!stream) { snap.disabled = true; start(); } $('#finder').scrollIntoView({ block: 'center' }); return; }
    if (!video.videoWidth) return;
    const big = grab(800); // frozen, so he can see what was checked
    still.width = still.height = 800; still.getContext('2d').drawImage(big, 0, 0); still.hidden = false;
    mode = 'still'; snap.textContent = 'Check another';
    run(grab(SHOT), () => circleOf(big));
  };
  $('#c-file').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { $('.cut').hidden = false; await crop.load(f); mode = 'photo'; stop(); $('#finder').hidden = true; snap.hidden = true; }
    catch (x) { $('.cut').hidden = true; $('#verdict').innerHTML = `<h2>That did not open</h2><p>${h(x.message)}</p>`; }
  };
  const sleep = () => { if (document.hidden) stop(); else if (asked && !snap.hidden && mode === 'camera' && !stream && !gone) start(); };
  document.addEventListener('visibilitychange', sleep);
  if (asked) start(); else { note.textContent = 'The camera is off.'; snap.textContent = 'Start the camera'; snap.disabled = false; }
  return { refresh, leave() { gone = true; clearTimeout(later); stop(); document.removeEventListener('visibilitychange', sleep); if (url) setTimeout(() => URL.revokeObjectURL(url), 5000); } };
}
