// The world map: countries (or US states) shaded by how many caps come from there, with layers to switch on and off.
import { slug } from './collection.js';

const US = 'United States of America';
// Names people type that differ from the name on the map
const ALIAS = { 'united states': US, usa: US, us: US, america: US, england: 'United Kingdom', scotland: 'United Kingdom', wales: 'United Kingdom', 'northern ireland': 'United Kingdom', uk: 'United Kingdom', 'great britain': 'United Kingdom', britain: 'United Kingdom', 'czech republic': 'Czechia', holland: 'Netherlands', 'the netherlands': 'Netherlands', 'dominican republic': 'Dominican Rep.', 'bosnia and herzegovina': 'Bosnia and Herz.', 'north macedonia': 'Macedonia', 'ivory coast': "Côte d'Ivoire", 'cook islands': 'Cook Is.', 'faroe islands': 'Faeroe Is.', 'cayman islands': 'Cayman Is.', 'solomon islands': 'Solomon Is.', 'republic of korea': 'South Korea', korea: 'South Korea', turkiye: 'Turkey', 'papua': 'Papua New Guinea' };
export const STEPS = [1, 2, 5, 10, 50];
const step = n => STEPS.filter(s => n >= s).length; // 0 is none
const stepName = i => (i === STEPS.length - 1 ? `${STEPS[i]} or more` : STEPS[i + 1] - 1 === STEPS[i] ? `${STEPS[i]}` : `${STEPS[i]} to ${STEPS[i + 1] - 1}`);
const VIEWS = { world: [0, -12, 2000, 931], us: [255, 184, 325, 176], europe: [878, 118, 180, 132] };
const LAYERS = { shade: 'Shade by count', counts: 'Cap counts', states: 'US states', pins: 'Breweries' };
const START = { shade: true, counts: true, states: false, pins: false, kind: '' };

let world;
export const loadMap = async () => (world ??= await fetch('data/world.json').then(r => { if (!r.ok) throw new Error('The map did not load. Check the connection and try again.'); return r.json(); }));
export function mapView({ main, col, h, crown, plural, remember, kinds, seeAll }) {
  const names = new Map(world.countries.map(c => [slug(c.name), c.name]));
  const mapName = from => ALIAS[from.toLowerCase().trim()] || names.get(slug(from));
  const on = { ...START, ...remember('layers') };
  let areas, picked = null, view = [...VIEWS.world], now = [...VIEWS.world], frame;

  main.innerHTML = `<section class="band"><div class="wide"><h1>Where they come from</h1><p class="lead" id="map-lead"></p></div></section>
  <section class="list" id="main-start"><div class="wide">
    <form id="layers" aria-label="Map layers">${Object.entries(LAYERS).map(([k, t]) => `<label class="chip"><input type="checkbox" name="${k}" id="layer-${k}" ${on[k] ? 'checked' : ''}><span>${t}</span></label>`).join('')}
      <label class="pick"><span class="hush">Kind of cap</span><select id="layer-kind" name="kind"><option value="">All kinds</option>${kinds.map(k => `<option${on.kind === k ? ' selected' : ''}>${k}</option>`).join('')}</select></label></form>
    <div class="map"><svg id="world" role="group" aria-label="World map of the caps"><g id="land"></g><g id="pins"></g><g id="nums" aria-hidden="true"></g></svg>
      <div class="zooms"><button type="button" data-to="world">World</button><button type="button" data-to="us">US</button><button type="button" data-to="europe">Europe</button><button type="button" data-by="0.6" aria-label="Zoom in">+</button><button type="button" data-by="1.67" aria-label="Zoom out">&minus;</button></div>
      <p id="tip" hidden></p></div>
    <ul id="key" aria-label="Number of caps"></ul>
    <div id="picked" role="status"></div>
    <h2 id="table-title"></h2><ul id="table"></ul><p class="fine" id="map-note"></p>
    <p class="fine">Map shapes: Natural Earth. City locations: GeoNames (CC BY 4.0).</p>
  </div></section>`;
  document.title = 'Map · Bottle cap wall';
  const $ = s => main.querySelector(s), svg = $('#world');

  // Everything is grouped again on each change; there are only a few hundred caps.
  function group() {
    const caps = col.caps.filter(c => !on.kind || c.kind === on.kind), lands = new Map(), states = new Map(), spots = new Map(), lost = [];
    const put = (m, k, c) => { const a = m.get(k) || { name: k, caps: [], n: 0, parts: new Map() }; a.caps.push(c); a.n += size(c); m.set(k, a); return a; };
    for (const c of caps) {
      const land = c.from && mapName(c.from);
      if (!land) { lost.push(c); continue; }
      const a = put(lands, land, c); a.parts.set(c.from, (a.parts.get(c.from) || 0) + size(c));
      if (land === US && c.mk?.region && world.states.some(s => s.name === c.mk.region)) put(states, c.mk.region, c);
      const at = world.pins[c.maker];
      if (at) { const s = put(spots, at.join(), c); s.at = at; s.name = [c.mk.city, c.mk.region || c.mk.country].filter(Boolean).join(', '); }
    }
    areas = { caps, lands, states, spots, lost };
  }
  const size = c => Math.max(1, c.at?.length || 1), nice = name => (name === US ? 'United States' : name);
  const makersOf = a => new Set(a.caps.map(c => c.mk?.id).filter(Boolean)).size;

  function paint() {
    group();
    const { lands, states, spots, lost } = areas, best = [...lands.values()].sort((a, b) => b.n - a.n);
    const area = (s, m, kind) => { const a = m.get(s.name), n = a?.n || 0; return `<path d="${s.d}" data-${kind}="${h(s.name)}" class="${n ? 's' + (on.shade ? step(n) : 3) : 's0'}"${n ? ` tabindex="0" role="button" aria-label="${h(nice(s.name))}, ${plural(n, 'cap')}"` : ''}/>`; };
    $('#land').innerHTML = world.countries.filter(s => !(on.states && s.name === US)).map(s => area(s, lands, 'land')).join('') + (on.states ? world.states.map(s => area(s, states, 'state')).join('') : '');
    $('#pins').innerHTML = on.pins ? [...spots].map(([k, s]) => `<circle cx="${s.at[0]}" cy="${s.at[1]}" data-spot="${k}" data-n="${s.n}" tabindex="0" role="button" aria-label="${h(s.name)}, ${plural(s.n, 'cap')}"/>`).join('') : '';
    const num = (s, m) => (m.has(s.name) ? `<text x="${s.at[0]}" y="${s.at[1]}" data-w="${Math.min(s.box[2], s.box[3] * 1.6)}">${m.get(s.name).n}</text>` : '');
    $('#nums').innerHTML = on.counts ? world.countries.filter(s => !(on.states && s.name === US)).map(s => num(s, lands)).join('') + (on.states ? world.states.map(s => num(s, states)).join('') : '') : '';
    $('#key').innerHTML = (on.shade ? STEPS.map((_, i) => `<li><i class="s${i + 1}"></i>${stepName(i)}</li>`).join('') : '<li><i class="s3"></i>Has caps</li>') + '<li><i class="s0"></i>None yet</li>' + (on.pins ? '<li><i class="dotpin"></i>Brewery or bottler</li>' : '');
    $('#map-lead').textContent = best.length ? `Caps from ${plural(best.length, 'country', 'countries')} on the map. ${best[0].name === US ? 'The United States' : best[0].name} leads with ${best[0].n}${best[1] ? `, then ${best[1].name} with ${best[1].n}` : ''}.` : 'No caps of that kind have a country yet.';
    $('#table-title').textContent = on.states ? 'By country and state' : 'By country';
    const row = (a, k) => `<li><button type="button" data-${k}="${h(a.name)}"><span>${h(nice(a.name))}</span><b>${a.n}</b></button></li>`;
    $('#table').innerHTML = best.map(a => row(a, 'land')).join('') + (on.states ? [...states.values()].sort((a, b) => b.n - a.n).map(a => row(a, 'state')).join('') : '');
    const nameless = lost.filter(c => c.sure === 'no' && !c.from).length, other = [...new Set(lost.filter(c => c.from).map(c => c.from))], plain = lost.length - nameless - lost.filter(c => c.from).length;
    const noState = on.states ? (lands.get(US)?.n || 0) - [...states.values()].reduce((n, a) => n + a.n, 0) : 0;
    $('#map-note').textContent = [nameless && `${plural(nameless, 'unknown cap')} ${nameless === 1 ? 'is' : 'are'} not on the map.`, plain && `${plural(plain, 'more cap')} ${plain === 1 ? 'has' : 'have'} no country set.`, other.length && `Not found on the map: ${other.join(', ')}.`, noState && `${plural(noState, 'US cap')} ${noState === 1 ? 'has' : 'have'} no state.`].filter(Boolean).join(' ');
    if (picked) pick(picked.kind, picked.key, false);
    scale();
  }

  const find = (kind, key) => ({ land: areas.lands, state: areas.states, spot: areas.spots })[kind].get(key);
  function pick(kind, key, go = true) {
    const a = find(kind, key), box = $('#picked'), shape = (kind === 'land' ? world.countries : world.states).find(s => s.name === key);
    svg.querySelectorAll('.on').forEach(x => x.classList.remove('on'));
    picked = { kind, key };
    svg.querySelector(`[data-${kind}="${CSS.escape(key)}"]`)?.classList.add('on');
    if (!a) { box.innerHTML = kind === 'spot' ? '' : `<h2>${h(nice(key))}</h2><p>No caps from here yet.</p>`; if (kind === 'spot') picked = null; return; }
    const makers = [...new Map(a.caps.filter(c => c.mk).map(c => [c.mk.id, c.mk])).values()], parts = a.parts.size > 1 ? ` (${[...a.parts].map(([k, n]) => `${k} ${n}`).join(', ')})` : '';
    const few = a.parts.size > 1 ? 99 : 6, home = kind === 'land' ? [...a.parts.keys()][0] : a.caps[0].from;
    box.innerHTML = `<h2>${h(nice(a.name))}</h2><p>${plural(a.n, 'cap')}${parts} from ${makers.length > 6 ? plural(makers.length, 'maker') : makers.map(m => `<a href="#maker-${h(m.id)}">${h(m.name)}</a>`).join(', ') || 'an unknown maker'}.</p>
      <ul class="grid row">${a.caps.slice(0, few).map(c => `<li><a href="#cap-${h(c.id)}">${crown(c)}<b>${h(c.name)}</b></a></li>`).join('')}</ul>${a.caps.length > few ? `<button type="button" class="btn" id="see-all">See all ${a.caps.length}</button>` : ''}`;
    if ($('#see-all')) $('#see-all').onclick = () => seeAll({ from: home, kind: on.kind, q: kind === 'land' ? '' : a.name.split(',')[0] });
    if (go && shape) { const [x, y, w, hh] = shape.box, pad = Math.max(w, hh, 24) * 0.45; to([x - pad, y - pad, w + 2 * pad, hh + 2 * pad]); }
  }

  /* moving around: view is what to fit, now is what is on screen */
  const frameBox = () => svg.getBoundingClientRect();
  const fit = ([x, y, w, hh]) => { const b = frameBox(), r = b.height / b.width || 0.45, W = Math.max(w, hh / r); return [x + w / 2 - W / 2, y + hh / 2 - W * r / 2, W, W * r]; };
  const full = () => fit(VIEWS.world)[2];
  function show(v) {
    const b = frameBox(), r = b.height / b.width || 0.45, w = Math.min(full(), Math.max(45, v[2])), cx = Math.min(1980, Math.max(20, v[0] + v[2] / 2)), cy = Math.min(890, Math.max(20, v[1] + v[3] / 2));
    now = w >= full() - 1 ? fit(VIEWS.world) : [cx - w / 2, cy - w * r / 2, w, w * r];
    svg.setAttribute('viewBox', now.map(n => n.toFixed(2)).join(' '));
    svg.classList.toggle('near', now[2] < full() - 1);
    scale();
  }
  function scale() { // pins and numbers stay the same size on screen
    const wide = frameBox().width || 1, k = now[2] / wide, dot = Math.min(1, Math.max(.62, wide / 900));
    svg.querySelectorAll('circle').forEach(c => c.setAttribute('r', (k * dot * Math.min(15, 6 + 1.3 * Math.sqrt(c.dataset.n))).toFixed(2)));
    svg.querySelectorAll('text').forEach(t => { t.style.display = t.dataset.w / k < 9 + 7 * t.textContent.length ? 'none' : ''; t.style.fontSize = `${14 * k}px`; t.style.strokeWidth = `${3.5 * k}px`; });
  }
  function to(box) {
    const from = [...now], goal = fit(box), t0 = performance.now();
    cancelAnimationFrame(frame);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return show(goal);
    const tick = t => { const p = Math.min(1, (t - t0) / 380), e = 1 - (1 - p) ** 3; show(from.map((v, i) => v + (goal[i] - v) * e)); if (p < 1 && svg.isConnected) frame = requestAnimationFrame(tick); };
    frame = requestAnimationFrame(tick);
  }
  const by = (k, px = 0.5, py = 0.5) => { cancelAnimationFrame(frame); const [x, y, w, hh] = now, W = Math.min(full(), Math.max(45, w * k)), H = W * hh / w; show([x + (w - W) * px, y + (hh - H) * py, W, H]); };
  const fingers = new Map(); let moved = false, gap = 0;
  svg.addEventListener('pointerdown', e => { fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size === 1) moved = false; gap = 0; });
  svg.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse' && !fingers.size) return tip(e);
    if (!fingers.has(e.pointerId)) return;
    const old = fingers.get(e.pointerId), b = frameBox(), k = now[2] / b.width;
    if (!moved && fingers.size === 1 && Math.hypot(e.clientX - old[0], e.clientY - old[1]) < 6) return;
    if (!moved) { moved = true; svg.setPointerCapture(e.pointerId); }
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 2) {
      const [p, q] = [...fingers.values()], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (gap) by(gap / d, ((p[0] + q[0]) / 2 - b.left) / b.width, ((p[1] + q[1]) / 2 - b.top) / b.height);
      gap = d;
    } else if (fingers.size === 1 && now[2] < full() - 1) show([now[0] - (e.clientX - old[0]) * k, now[1] - (e.clientY - old[1]) * k, now[2], now[3]]);
  });
  for (const t of ['pointerup', 'pointercancel']) svg.addEventListener(t, e => { fingers.delete(e.pointerId); gap = 0; });
  svg.addEventListener('pointerleave', () => { $('#tip').hidden = true; });
  svg.addEventListener('wheel', e => { if (!e.ctrlKey && now[2] > full() - 1) return; e.preventDefault(); const b = frameBox(); by(Math.exp(Math.max(-40, Math.min(40, e.deltaY)) * (e.ctrlKey ? .012 : .005)), (e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height); }, { passive: false });
  const target = e => { const x = e.target.closest('[data-land],[data-state],[data-spot]'); if (!x) return null; const [[kind, key]] = Object.entries(x.dataset).filter(([k]) => k !== 'n'); return { kind, key }; };
  function tip(e) {
    const t = target(e), el = $('#tip');
    if (!t) { el.hidden = true; return; }
    const a = find(t.kind, t.key), b = $('.map').getBoundingClientRect();
    el.textContent = `${nice(a?.name || t.key)}: ${a ? plural(a.n, 'cap') : 'none yet'}`; el.hidden = false;
    const x = e.clientX - b.left; el.style.top = `${Math.max(4, e.clientY - b.top - 44)}px`; el.style.left = `${Math.min(b.width - el.offsetWidth - 4, Math.max(4, x - el.offsetWidth / 2))}px`;
  }
  svg.addEventListener('click', e => { const t = !moved && target(e); if (t) pick(t.kind, t.key, t.kind !== 'spot'); });
  svg.addEventListener('keydown', e => { const t = target(e); if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(t.kind, t.key); } });
  $('#table').addEventListener('click', e => { const t = target(e); if (t) { pick(t.kind, t.key); $('.map').scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); } });
  $('.zooms').addEventListener('click', e => { const b = e.target.closest('button'); if (b?.dataset.to) to(VIEWS[b.dataset.to]); if (b?.dataset.by) by(+b.dataset.by); });
  $('#layers').addEventListener('change', e => {
    const t = e.target; on[t.name] = t.type === 'checkbox' ? t.checked : t.value; remember('layers', on);
    if (t.name === 'states' && picked && (picked.kind === 'state' || picked.key === US)) { picked = null; $('#picked').innerHTML = ''; }
    if (t.name === 'pins' && !t.checked && picked?.kind === 'spot') { picked = null; $('#picked').innerHTML = ''; }
    paint(); if (t.name === 'states' && t.checked) to(VIEWS.us);
  });
  $('#layers').addEventListener('submit', e => e.preventDefault());
  const watch = new ResizeObserver(() => show(now[2] >= full() - 1 || !now[3] ? fit(VIEWS.world) : now)); watch.observe(svg);
  paint(); show(fit(VIEWS.world));
  return { refresh: paint, leave() { watch.disconnect(); cancelAnimationFrame(frame); } };
}
