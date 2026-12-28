import { Collection, KINDS, COLORS, CLOSURES, CONDITIONS, SURE, SETTINGS, slug, place } from './collection.js';
import { openStore } from './store.js';
import { cropper } from './cropper.js';
import { loadMap, mapView } from './map.js';
import { checkView } from './check.js';
import { fullView, canTilt } from './full.js';

const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const h = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const remember = (k, v) => { try { return v === undefined ? JSON.parse(sessionStorage.getItem(k)) : sessionStorage.setItem(k, JSON.stringify(v)); } catch { return null; } };
const main = $('#main');

// 21 teeth, like a real crown cap
$('#crown-path').setAttribute('d', Array.from({ length: 252 }, (_, i) => {
  const a = i / 252 * 2 * Math.PI, r = 48.8 + 1.1 * Math.cos(21 * a);
  return `${i ? 'L' : 'M'}${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`;
}).join('') + 'Z');

const NONE = { q: '', kind: '', color: '', from: '', board: '', show: '', sort: '' };
let col, store = null, storeReady, board = remember('board') || 'big-names', filters = { ...NONE, ...remember('filters') };
const AWAY = 20 * 60 * 1000;
let placing = null, homeScroll = 0, view = '', draft = null, crop = null, shown = [];
let live = null, handed = null; // the open map or camera view, and a photo handed on from the camera

/* ---------- pieces ---------- */

const src = c => (c.photo ? store?.photoUrl(c.photo) : c.custom ? '' : `img/caps/${c.id}.webp`);
const crown = (c, eager) => `<span class="crown" style="--e:${h(c.edge || COLORS[c.color] || '#888')}"><svg aria-hidden="true"><use href="#crown"/></svg>${src(c) ? `<img src="${h(src(c))}" alt="" width="320" height="320" ${eager ? '' : 'loading="lazy"'} decoding="async">` : '<i></i>'}</span>`;
const byline = c => c.mk?.name || (c.sure === 'no' ? 'Not identified' : 'Maker unknown');
const tile = c => `<li><a href="#cap-${h(c.id)}">${crown(c)}<b>${h(c.name)}</b><small>${h(byline(c))}${c.sure === 'guess' ? ', best guess' : ''}</small>${c.fav || c.spares > 0 ? `<small class="mark">${[c.fav && 'Favorite', c.spares > 0 && plural(c.spares, 'spare')].filter(Boolean).join(', ')}</small>` : ''}</a></li>`;
const grid = (caps, cls = '') => `<ul class="grid ${cls}">${caps.map(tile).join('')}</ul>`;
const field = c => (col.board(c.spots[0]?.[0]) || { color: '#4a3324' }).color;
const options = (list, now) => list.map(([v, t]) => `<option value="${h(v)}"${String(now ?? '') === String(v) ? ' selected' : ''}>${h(t)}</option>`).join('');

function boardHTML(b, mark) {
  const spot = (c, s, pic) => `<a class="spot${mark === c.id ? ' here' : ''}" tabindex="-1" href="#cap-${h(c.id)}" data-cap="${h(c.id)}" aria-label="${h(c.name)}" style="left:${s[1]}%;top:${s[2]}%;width:${s[3] * 2}%">${pic ? crown(c, true) : ''}</a>`;
  const caps = col.onBoard(b.id).map(c => c.spots.filter(s => s[0] === b.id).map(s => spot(c, s, c.hole && !(c.at || []).includes(s))).join('')).join('');
  const holes = b.holes.map((s, n) => col.inHole(b.id, n) ? '' : `<a class="hole" tabindex="${placing ? 0 : -1}" href="#add-${b.id}-${n}" data-hole="${b.id}-${n}" aria-label="Open hole ${n + 1}" style="left:${s[0]}%;top:${s[1]}%;width:${s[2] * 2}%"></a>`).join('');
  return `<div class="board" style="aspect-ratio:${b.w}/${b.h};--ratio:${(b.w / b.h).toFixed(3)}"><img src="${b.img}" width="${b.w}" height="${b.h}" alt="Wooden map board holding ${plural(col.onBoard(b.id).length, 'cap')}">${caps}${holes}</div>`;
}

let toastTimer;
function toast(text, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${h(text)}</span>${undo ? '<button type="button">Undo</button>' : ''}`;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, undo ? 9000 : 5000);
  if (undo) $('button', t).onclick = () => { t.hidden = true; undo(); };
}
const attempt = async (job, done) => {
  try { await (await storeReady).ready; await job(); if (done) toast(done); return true; }
  catch (e) { toast(e.message || 'That did not save. Try again.'); return false; }
};
// A record holds only what differs from the built-in cap.
async function save(id, changes) {
  const seed = col.seedById.get(id) || {}, rec = { ...col.records.get(id), ...changes };
  for (const k in rec) if (rec[k] === undefined || rec[k] === null || (rec[k] === '' && !seed[k]) || (k in seed && rec[k] === seed[k])) delete rec[k];
  await (Object.keys(rec).length ? store.put(id, rec) : store.remove(id));
}

/* ---------- caps and boards ---------- */

function home() {
  const b = col.board(board) || col.boards[0], countries = new Set(col.caps.map(c => c.from).filter(Boolean));
  main.innerHTML = `
  <section class="band hero" style="--field:${b.color}"><div class="wide">
    <div class="intro">
      <h1>${h(col.name)}</h1>
      <p class="lead">${plural(col.total, 'cap')} from ${plural(col.makersInUse().length, 'maker')} in ${plural(countries.size, 'country', 'countries')}.</p>
      <div class="tabs" role="group" aria-label="Boards">${col.boards.map(x => `<button type="button" data-board="${x.id}" aria-pressed="${x === b}"><b>${h(x.name)}</b> <span>${col.onBoard(x.id).length}</span></button>`).join('')}</div>
      <p class="about">${h(b.about)}</p>
    </div>
    <div class="stage">
      ${placing ? `<p class="placing"><span>Pick an open hole for <b>${h(col.byId.get(placing)?.name)}</b>.</span> <button type="button" class="btn" data-do="stop-placing">Cancel</button></p>` : ''}
      <div class="viewport${placing ? ' picking' : ''}">${boardHTML(b)}</div>
      <div class="under"><p id="peek">${b.holes.length ? `Pick a cap to open its page, or an open hole to add one.` : 'Pick a cap to open its page.'}</p>${canTilt() ? `<a class="ghost" id="open-full" href="#full-${b.id}">Full screen</a>` : '<button type="button" class="ghost" id="zoom" data-do="zoom" aria-pressed="false">Zoom in</button>'}</div>
    </div>
  </div></section>
  <section class="list" id="main-start"><div class="wide">
    <form id="filters" role="search">
      <label class="search"><span>Search</span><input id="q" type="search" value="${h(filters.q)}" placeholder="Name, maker, place or lettering" autocomplete="off"></label>
      <button type="button" class="ghost" id="more" data-do="more" aria-expanded="false" aria-controls="narrow">Filters</button>
      <div id="narrow">
        <label><span>Kind</span><select id="kind"></select></label>
        <label><span>Made in</span><select id="from"></select></label>
        <label><span>Board</span><select id="board"></select></label>
        <label><span>Show</span><select id="show"></select></label>
        <label><span>Sort by</span><select id="sort"></select></label>
        <fieldset><legend>Color</legend>${Object.entries(COLORS).map(([k, v]) => `<button type="button" class="dot" data-color="${k}" aria-label="${k}" title="${k}" aria-pressed="false" style="--c:${v}"></button>`).join('')}</fieldset>
      </div>
    </form>
    <p id="count" role="status"></p>
    <div id="results"></div>
  </div></section>`;
  main.dataset.field = b.color;
  results();
}

function results() {
  const count = (key, val) => col.caps.reduce((n, c) => n + (c[key] === val), 0);
  const countries = [...new Set(col.caps.map(c => c.from).filter(Boolean))].sort();
  $('#kind').innerHTML = options([['', 'Everything'], ...KINDS.map(k => [k, `${k} (${count('kind', k)})`])], filters.kind);
  $('#from').innerHTML = options([['', 'Anywhere'], ...countries.map(c => [c, `${c} (${count('from', c)})`])], filters.from);
  $('#board').innerHTML = options([['', 'Any board'], ...col.boards.map(b => [b.id, b.name]), ['none', 'Not on a board']], filters.board);
  $('#show').innerHTML = options([['', 'All caps'], ['fav', 'Favorites'], ['spare', 'Spares to trade'], ['yes', 'Confirmed'], ['guess', 'Best guesses'], ['no', 'Not identified'], ['photo', 'Needs a new photo'], ['mine', 'Added by us']], filters.show);
  $('#sort').innerHTML = options([['', 'Wall order'], ['name', 'Name'], ['maker', 'Maker'], ['new', 'Newest first']], filters.sort);
  $$('.dot').forEach(d => d.setAttribute('aria-pressed', d.dataset.color === filters.color));
  shown = col.filter(filters);
  const on = Object.keys(NONE).filter(k => k !== 'sort' && filters[k]).length, hidden = on - (filters.q ? 1 : 0);
  $('#more').textContent = hidden ? `Filters (${hidden})` : 'Filters';
  $('#count').innerHTML = `${on ? `${plural(shown.length, 'cap')} of ${col.caps.length}` : `${plural(shown.length, 'different cap')}`}${on ? ' <button type="button" class="link" data-do="clear">Clear filters</button>' : ''}`;
  $('#results').innerHTML = shown.length ? grid(shown) : `<p class="empty">No caps match. Try fewer words, or clear the filters.</p>`;
  remember('filters', filters);
}

/* ---------- one board on the whole screen ---------- */

const views = {}; // where each board was left, so Back returns to the same spot
function full(id, was) {
  const b = col.board(id), touch = matchMedia('(hover:none)').matches, hole = 'or an open hole to add one';
  const hint = placing ? `<span>Pick an open hole for <b>${h(col.byId.get(placing)?.name)}</b>.</span>` : touch ? `Drag to tilt. Pinch to zoom, then drag to move. Tap a cap for its name${b.holes.length ? `, ${hole}` : ''}.` : `Drag to tilt. Scroll to zoom, then drag to move. Click a cap to open it${b.holes.length ? `, ${hole}` : ''}.`;
  main.innerHTML = `<section class="bigview" style="--field:${b.color}">
    <canvas tabindex="0" role="img" aria-label="${h(b.name)} board with ${plural(col.onBoard(id).length, 'cap')}. Arrow keys tilt or move it, plus and minus zoom."></canvas>
    <div class="bigview-top"><h1>${h(b.name)}</h1><a class="ghost" id="close-full" href="#board-${b.id}">Close</a></div>
    <div class="bigview-low"><p id="peek">${hint}</p><div class="tools">
      <span role="group" aria-label="What dragging does"><button type="button" data-act="tilt" aria-pressed="true">Tilt</button><button type="button" data-act="move" aria-pressed="false">Move</button></span>
      <span role="group" aria-label="Zoom"><button type="button" data-act="out" aria-label="Zoom out">&minus;</button><button type="button" data-act="in" aria-label="Zoom in">+</button></span>
      <button type="button" data-act="flat">Reset</button></div></div>
  </section>`;
  const spots = () => col.onBoard(id).flatMap(c => c.spots.filter(s => s[0] === id).map(s => ({ id: c.id, x: s[1], y: s[2], r: s[3], src: src(c), edge: /^#[0-9a-f]{6}$/i.test(c.edge) ? c.edge : COLORS[c.color] || '#888888', own: !!c.hole && !(c.at || []).includes(s) })));
  const holes = () => (store?.mode === 'readonly' ? [] : b.holes.map((s, n) => ({ hole: `${id}-${n}`, x: s[0], y: s[1], r: s[2] })).filter((_, n) => !col.inHole(id, n)));
  const board3d = fullView($('.bigview'), {
    board: b, spots: spots(), holes: holes(), start: views[id], keep: v => { views[id] = v; },
    hover: c => { if (c && !placing && peek.id !== c.id) { peek(c.id); board3d.pick(c.id); } },
    tap: (c, by) => {
      if (c.hole) return placing ? putInHole(c.hole) : (location.hash = 'add-' + c.hole);
      if (placing) return;
      if (by === 'mouse' || peek.id === c.id) location.hash = 'cap-' + c.id; else { peek(c.id); board3d.pick(c.id); }
    },
  });
  if (!board3d) { location.replace('#board-' + id); return; }
  peek.id = '';
  $('#top').inert = true; document.documentElement.classList.add('still');
  $('#close-full').onclick = e => { if (views.back === id) { e.preventDefault(); history.back(); } };
  if (was === 'caps') views.back = id; else if (!was) views.back = '';
  live = { ...board3d, refresh: () => board3d.set(spots(), holes()), leave() { board3d.leave(); $('#top').inert = false; document.documentElement.classList.remove('still'); } };
  document.title = `${b.name} board · Bottle cap wall`;
  main.dataset.field = b.color;
}
async function putInHole(hole) {
  const cap = placing; placing = null;
  if (await attempt(() => save(cap, { hole }), 'It is on the board.')) location.hash = 'cap-' + cap; else draw(true);
}

/* ---------- one cap ---------- */

function capPage(id) {
  const c = col.byId.get(id);
  if (!c) return missing('That cap is not in the collection.');
  const order = shown.some(x => x.id === id) ? shown : col.caps, i = order.findIndex(x => x.id === id), prev = order[i - 1], next = order[i + 1];
  const s = c.spots[0], b = s && col.board(s[0]), kin = c.mk ? c.mk.caps.filter(x => x.id !== id) : [];
  const facts = [
    ['Made by', c.mk ? `<a href="#maker-${h(c.mk.id)}">${h(c.mk.name)}</a>${place(c.mk) ? `<br>${h(place(c.mk))}` : ''}` : 'Unknown'],
    ['Kind', h([c.kind === 'Unknown' ? '' : c.kind, c.style].filter(Boolean).join(', ')) || 'Unknown'],
    ['Lettering', h(c.text) || (c.partial ? '' : 'None')],
    ['Opens by', c.closure ? `${h(c.closure)}, printed on the cap` : ''],
    ['On the wall', b ? h([...new Set(c.spots.map(x => col.board(x[0])?.name))].join(' and ')) + (c.spots.length > 1 ? ` boards, ${c.spots.length} caps` : ' board') : ''],
    ['Name is', { yes: 'Confirmed', guess: 'A best guess', no: 'Not identified yet' }[c.sure || 'yes']],
  ].filter(f => f[1]);
  main.innerHTML = `
  <section class="band one" style="--field:${field(c)}"><div class="wide">
    <nav class="steps" aria-label="Caps"><a href="#caps">All caps</a><span>${prev ? `<a rel="prev" href="#cap-${h(prev.id)}">Previous</a>` : ''}${next ? `<a rel="next" href="#cap-${h(next.id)}">Next</a>` : ''}</span></nav>
    <figure class="big">${crown(c, true)}</figure>
    <div class="facts">
      <h1>${h(c.name)}</h1>
      ${[c.look, c.note].filter(Boolean).map(t => `<p>${h(t)}</p>`).join('')}
      ${c.partial && !c.photo ? '<p><b>Part of this cap is missing from the photo.</b></p>' : ''}
      <dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <p class="acts"><a class="btn" href="#edit-${h(id)}">${c.sure === 'no' ? 'Name this cap' : 'Edit'}</a>
      <button type="button" class="btn" data-do="fav" aria-pressed="${!!c.fav}">${c.fav ? 'Remove from favorites' : 'Add to favorites'}</button>
      ${b ? '' : `<button type="button" class="btn" data-do="place">Put it on a board</button>`}</p>
    </div>
  </div></section>
  <section class="after" id="main-start"><div class="wide split">
    <form id="mine" data-keep>
      <h2>Collector notes</h2>
      <div class="fields">
        <label><span>Condition</span><select id="cond" name="cond">${options([['', 'Not set'], ...CONDITIONS.map(x => [x, x])], c.cond)}</select></label>
        <label><span>Spares to trade</span><input id="spares" name="spares" type="number" min="0" max="999" inputmode="numeric" value="${h(c.spares || '')}" placeholder="0"></label>
        <label><span>Date found</span><input id="got" name="got" type="date" value="${h(c.got)}"></label>
        <label><span>Where it came from</span><input id="found" name="found" value="${h(c.found)}" placeholder="Bar, trip or friend"></label>
        <label class="full"><span>Notes</span><textarea id="notes" name="mine" rows="3">${h(c.mine)}</textarea></label>
      </div>
      <button class="btn" type="submit">Save notes</button>
    </form>
    ${b ? `<div class="where"><h2>Where it hangs</h2><a class="window" href="#board-${b.id}" style="--field:${b.color}" aria-label="Open the ${h(b.name)} board"><span class="pan" style="width:${Math.round(1150 / s[3] * .115) * 10}%;transform:translate(-${s[1]}%,-${s[2]}%)">${boardHTML(b, id).replace(/<a class="hole".*?<\/a>/g, '').replace(/<a /g, '<span ').replace(/<\/a>/g, '</span>')}</span></a><p><a href="#board-${b.id}">See the whole ${h(b.name)} board</a></p></div>` : ''}
  </div>
  ${kin.length ? `<div class="wide"><h2>More from <a href="#maker-${h(c.mk.id)}">${h(c.mk.name)}</a></h2>${grid(kin.slice(0, 12), 'row')}</div>` : ''}
  </section>`;
  main.dataset.field = field(c);
  document.title = `${c.name} · Bottle cap wall`;
}

/* ---------- makers ---------- */

function makers() {
  const all = col.makersInUse().sort((a, b) => a.name.localeCompare(b.name)), groups = new Map();
  for (const m of all) { const k = m.country || 'Country unknown'; groups.set(k, [...(groups.get(k) || []), m]); }
  const list = [...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  main.innerHTML = `<section class="band"><div class="wide"><h1>Makers</h1><p class="lead">${plural(all.length, 'brewery, bottler or brand', 'breweries, bottlers and brands')}, grouped by country.</p>
    <p class="jump scroll">${list.map(([k, v]) => `<a href="#makers" data-jump="c-${slug(k)}">${h(k)} ${v.length}</a>`).join('')}</p></div></section>
  <section class="after" id="main-start">${list.map(([k, v]) => `<div class="wide country" id="c-${slug(k)}"><h2>${h(k)}</h2><ul class="makers">${v.map(m => `<li><a href="#maker-${h(m.id)}"><span class="stack">${m.caps.slice(0, 4).map(c => crown(c)).join('')}</span><b>${h(m.name)}</b><small>${h([m.city, m.region].filter(Boolean).join(', '))}${m.city || m.region ? '<br>' : ''}${plural(m.caps.length, 'cap')}</small></a></li>`).join('')}</ul></div>`).join('')}</section>`;
  document.title = 'Makers · Bottle cap wall';
}

function makerPage(id) {
  const m = col.makersInUse().find(x => x.id === id);
  if (!m) return missing('No caps from that maker.');
  main.innerHTML = `<section class="band" style="--field:${field(m.caps[0])}"><div class="wide"><nav class="steps"><a href="#makers">All makers</a></nav><h1>${h(m.name)}</h1>
    <p class="lead">${h([place(m), m.founded && `since ${m.founded}`].filter(Boolean).join(', '))}</p>${m.about ? `<p>${h(m.about)}</p>` : ''}</div></section>
  <section class="after" id="main-start"><div class="wide"><h2>${plural(m.caps.length, 'cap')}</h2>${grid(m.caps)}</div></section>`;
  main.dataset.field = field(m.caps[0]);
  shown = m.caps;
  document.title = `${m.name} · Bottle cap wall`;
}

/* ---------- unknown caps ---------- */

function unknown() {
  const no = col.caps.filter(c => c.sure === 'no'), guess = col.caps.filter(c => c.sure === 'guess'), part = col.caps.filter(c => c.partial && !c.photo);
  const card = c => `<li><a href="#cap-${h(c.id)}">${crown(c)}</a><div><b><a href="#cap-${h(c.id)}">${h(c.name)}</a></b><p>${h(c.look)}${c.note ? ' ' + h(c.note) : ''}</p><a class="btn small" href="#edit-${h(c.id)}">${c.sure === 'no' ? 'Name this cap' : 'Confirm or fix'}</a></div></li>`;
  main.innerHTML = `<section class="band"><div class="wide"><h1>${no.length ? `${plural(no.length, 'cap')} without a name` : 'Every cap has a name'}</h1><p class="lead">${no.length ? 'The photo was not enough to say who made these. If you know one, name it.' : 'Nothing left to identify.'}</p></div></section>
  <section class="after" id="main-start">
  ${no.length ? `<div class="wide"><ul class="cards">${no.map(card).join('')}</ul></div>` : ''}
  ${guess.length ? `<div class="wide"><h2>${plural(guess.length, 'best guess', 'best guesses')} to check</h2><ul class="cards">${guess.map(card).join('')}</ul></div>` : ''}
  ${part.length ? `<div class="wide"><h2>${plural(part.length, 'cap')} to photograph again</h2><p>The edge of a photo cut through these.</p>${grid(part)}</div>` : ''}</section>`;
  document.title = 'Unknown caps · Bottle cap wall';
}

/* ---------- add and edit ---------- */

function editor(id, hole) {
  const c = id ? col.byId.get(id) : { sure: 'yes', kind: 'Beer' };
  if (!c) return missing('That cap is not in the collection.');
  const b = hole && col.board(hole.replace(/-\d+$/, ''));
  if (hole && col.caps.some(x => x.hole === hole)) hole = '';
  const text = (n, label, v, more = '') => `<label${more.includes('full') ? ' class="full"' : ''}><span>${label}</span><input id="f-${n}" name="${n}" value="${h(v)}" ${more.replace('full', '')}></label>`;
  main.innerHTML = `<section class="band" ${b ? `style="--field:${b.color}"` : ''}><div class="wide"><nav class="steps"><a href="#${id ? 'cap-' + h(id) : 'caps'}">${id ? 'Back to the cap' : 'All caps'}</a></nav><h1>${id ? h(c.name) : 'Add a cap'}</h1>${b && hole ? `<p class="lead">It will go in an open hole on the ${h(b.name)} board.</p>` : ''}</div></section>
  <section class="after" id="main-start"><form class="wide edit" id="edit" data-keep data-id="${h(id || '')}" data-hole="${h(hole || '')}">
    <div class="photo" id="photo">
      <h2>Picture</h2>
      <div class="now">${id ? crown(c, true) : '<span class="crown blank"><svg aria-hidden="true"><use href="#crown"/></svg><i></i></span>'}</div>
      <div class="cut" hidden><canvas tabindex="0" aria-label="Photo. Drag or use the arrow keys to center the cap."></canvas><label><span>Zoom</span><input type="range" id="f-zoom" min="1" max="8" step="0.02" value="1"></label><p>Drag and zoom until the cap fills the circle.</p></div>
      <label class="btn file"><input type="file" id="f-file" accept="image/*">${id ? 'Choose a new photo' : 'Choose a photo'}</label>
      ${c.photo && !c.custom ? '<button type="button" class="link" data-do="old-photo">Go back to the first photo</button>' : ''}
      <p id="photo-note" hidden></p>
    </div>
    <div>
      <h2>Details</h2>
      <div class="fields">
        ${text('name', 'Name', id && c.sure === 'no' && !c.custom ? '' : c.name, `full ${id && c.sure === 'no' ? '' : 'required'} maxlength="120" placeholder="${id ? h(c.name) : 'Brand and beer'}"`)}
        ${text('makerName', 'Made by', c.mk?.name, 'list="known" maxlength="120" placeholder="Brewery or bottler"')}
        ${text('country', 'Country', c.from, 'list="countries" maxlength="60"')}
        <label><span>Kind</span><select id="f-kind" name="kind">${options(KINDS.map(k => [k, k]), c.kind)}</select></label>
        ${text('style', 'Style or flavor', c.style, 'maxlength="80" placeholder="Pale ale, root beer"')}
        <label><span>Main color</span><select id="f-color" name="color">${options([['', 'Not set'], ...Object.keys(COLORS).map(k => [k, k[0].toUpperCase() + k.slice(1)])], c.color)}</select></label>
        <label><span>Opens by</span><select id="f-closure" name="closure">${options([['', 'Not printed on the cap'], ...CLOSURES.map(k => [k, k])], c.closure)}</select></label>
        ${text('text', 'Lettering on the cap', c.text, 'full maxlength="300"')}
        <label class="full"><span>What it looks like</span><textarea id="f-look" name="look" rows="2" maxlength="600">${h(c.look)}</textarea></label>
        <label class="full"><span>Good to know</span><textarea id="f-note" name="note" rows="3" maxlength="1500">${h(c.note)}</textarea></label>
        <label><span>How sure is the name?</span><select id="f-sure" name="sure">${options(Object.entries(SURE), c.sure || 'yes')}</select></label>
      </div>
      <p class="acts"><button class="btn" type="submit" id="save-cap">${id ? 'Save changes' : 'Add this cap'}</button>
      ${id ? '<button type="button" class="ghost" data-do="delete">Remove from collection</button>' : ''}
      ${id && !c.custom && col.records.has(id) ? '<button type="button" class="ghost" data-do="reset">Undo all changes to this cap</button>' : ''}</p>
    </div>
    <datalist id="known">${[...col.makers.values()].map(m => `<option value="${h(m.name)}">`).join('')}</datalist>
    <datalist id="countries">${[...new Set(col.caps.map(x => x.from).filter(Boolean))].sort().map(x => `<option value="${h(x)}">`).join('')}</datalist>
  </form></section>`;
  if (b) main.dataset.field = b.color;
  crop = cropper($('.cut'), null);
  crop.ready = false;
  if (handed && !id) { const photo = handed; handed = null; takePhoto(photo); }
  if (store && !store.photos) { $('.file').hidden = true; $('#photo-note').hidden = false; $('#photo-note').textContent = 'Only editors of this page can add photos.'; }
  document.title = `${id ? 'Edit cap' : 'Add a cap'} · Bottle cap wall`;
}

async function takePhoto(file) {
  try { $('.cut').hidden = false; $('.now').hidden = true; await crop.load(file); crop.ready = true; }
  catch (x) { $('.cut').hidden = true; $('.now').hidden = false; crop.ready = false; toast(x.message); }
}

async function submitCap(form) {
  const id = form.dataset.id, hole = form.dataset.hole, data = id ? changed(form) : holds(form), button = $('#save-cap');
  const was = col.byId.get(id);
  if (!id && !data.name?.trim()) return;
  if (!data.name) delete data.name; // left blank: keep the working name
  if (data.makerName === '' && col.seedById.get(id)?.maker) data.maker = '';
  button.disabled = true;
  let ref, next = id;
  const ok = await attempt(async () => {
    const blob = crop?.ready ? await crop.blob() : null;
    if (blob) { ref = await store.putPhoto(blob); data.photo = ref; }
    if (id) return save(id, data);
    next = slug(data.name) || 'cap';
    if (col.seedById.has(next) || col.records.has(next)) next += '-' + Date.now().toString(36);
    if (data.color) data.edge = COLORS[data.color];
    await save(next, { ...data, ...(hole ? { hole } : {}), created: Date.now() });
  }, id ? 'Saved.' : `Added ${data.name}.`);
  button.disabled = false;
  if (!ok) { if (ref) store.dropPhoto(ref); return; }
  if (ref && was?.photo) store.dropPhoto(was.photo);
  draft = null; remember('draft', null); crop = null;
  location.hash = 'cap-' + next;
}

async function removeCap(id) {
  const c = col.byId.get(id), before = col.records.get(id);
  if (await attempt(() => c.custom ? store.remove(id) : save(id, { deleted: true }))) {
    draft = null; location.hash = 'caps';
    toast(`Removed ${c.name}.`, () => attempt(() => before ? store.put(id, before) : store.remove(id), `${c.name} is back.`));
  }
}

/* ---------- map and camera ---------- */

async function map() {
  main.innerHTML = '<section class="band"><div class="wide"><h1>Where they come from</h1><p class="lead">Loading the map.</p></div></section>';
  try { await loadMap(); } catch { if (view === 'map') missing('The map did not load. Check the connection and try again.'); return; }
  if (view !== 'map' || live) return;
  live = mapView({ main, col, h, crown, plural, remember, kinds: KINDS, seeAll: f => { filters = { ...NONE, ...f }; remember('filters', filters); homeScroll = 0; location.hash = 'caps'; toList = true; } });
}
let toList = false;

function check() {
  live = checkView({ main, caps: () => col.caps, src, h, crown, byline, offline: async () => (await savedOffline() ? 'Saved on this device, so it works without a signal.' : ''),
    addPhoto: blob => { if (store?.mode === 'readonly' || !store?.photos) return toast('Photos cannot be added in this view.'); handed = blob; location.hash = 'add'; } });
}

// Outside claude.ai, a copy of the app is kept on the device so it opens without a signal.
const pictures = () => [...col.seed.map(c => `img/caps/${c.id}.webp`), ...col.boards.map(b => b.img)];
async function savedOffline() {
  if (window.claude?.use || !navigator.serviceWorker?.controller) return false;
  const have = new Set((await (await caches.open('cap-wall')).keys()).map(r => new URL(r.url).pathname));
  return pictures().every(p => have.has(new URL(p, location.href).pathname));
}
async function saveOffline() {
  if (window.claude?.use || !('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
    const copy = await caches.open('cap-wall'), have = new Set((await copy.keys()).map(r => new URL(r.url).pathname));
    const lanes = pictures().filter(p => !have.has(new URL(p, location.href).pathname)).values();
    await Promise.all(Array.from({ length: 4 }, async () => { for (const p of lanes) try { await copy.add(p); } catch { /* next time */ } }));
  } catch { /* private window or no room: the app still works online */ }
}

/* ---------- backup ---------- */

function backup() {
  const n = [...col.records.keys()].filter(k => k !== SETTINGS).length;
  main.innerHTML = `<section class="band"><div class="wide"><h1>Backup</h1><p class="lead">${n ? `${plural(n, 'cap')} added or changed since the first photos.` : 'Nothing has been changed yet.'}</p></div></section>
  <section class="after" id="main-start"><div class="wide jobs">
    <form id="rename" data-keep><h2>Collection name</h2><label><span>Shown at the top of the first page</span><input id="col-name" name="name" maxlength="60" value="${h(col.name)}"></label><button class="btn">Save name</button></form>
    <div><h2>Download a list</h2><p>Every cap with its maker, place and your notes. Opens in any spreadsheet.</p><button type="button" class="btn" data-do="csv">Download spreadsheet</button></div>
    <div><h2>Download a backup</h2><p>All your changes, added caps and photos in one file.</p><button type="button" class="btn" data-do="export">Download backup</button></div>
    <div><h2>Restore a backup</h2><p>Puts back what the file holds. Caps that are not in the file stay as they are.</p><label class="btn file"><input type="file" id="restore" accept=".json,application/json">Choose a backup file</label></div>
  </div></section>`;
  document.title = 'Backup · Bottle cap wall';
}

async function download(filename, data, type) {
  if (window.claude?.use) {
    const d = await window.claude.use('downloads');
    if (!d) throw new Error('Downloads are not available in this view.');
    try { await d.save({ filename, data: new Blob([data], { type }) }); } catch { /* the viewer said no */ }
    return;
  }
  // On a phone or tablet the share sheet saves to Files. A home screen app may have no download list.
  const file = new File([data], filename, { type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([data], { type })), download: filename });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
function csv() {
  // A leading = + - @ would run as a formula in a spreadsheet
  const cell = v => { v = String(v ?? ''); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
  const cols = { Name: c => c.name, Maker: c => c.mk?.name, City: c => c.mk?.city, Region: c => c.mk?.region, Country: c => c.from, Kind: c => c.kind, Style: c => c.style, Color: c => c.color, Lettering: c => c.text, 'Opens by': c => c.closure, 'Name is': c => SURE[c.sure || 'yes'], Board: c => [...new Set(c.spots.map(s => col.board(s[0])?.name))].join(', '), 'On the wall': c => c.spots.length || '', Condition: c => c.cond, Spares: c => c.spares, 'Date found': c => c.got, 'Came from': c => c.found, Notes: c => c.mine, Favorite: c => (c.fav ? 'Yes' : '') };
  return '\ufeff' + [Object.keys(cols).map(cell), ...col.caps.map(c => Object.values(cols).map(f => cell(f(c))))].map(r => r.join(',')).join('\r\n');
}
const toDataUrl = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });
async function exportAll() {
  const photos = {};
  for (const r of col.records.values()) if (r.photo) { const b = await store.photoBlob(r.photo).catch(() => null); if (b) photos[r.photo] = await toDataUrl(b); }
  return JSON.stringify({ app: 'cap-wall', version: 1, saved: today(), records: Object.fromEntries(col.records), photos });
}
async function importAll(file) {
  let d;
  try { d = JSON.parse(await file.text()); } catch { throw new Error('That file is not a backup from this app.'); }
  if (d?.app !== 'cap-wall' || typeof d.records !== 'object' || !d.records) throw new Error('That file is not a backup from this app.');
  let n = 0;
  for (const [id, r] of Object.entries(d.records)) {
    if (!/^[_a-z0-9-]{1,90}$/.test(id) || !r || typeof r !== 'object') continue;
    const rec = { ...r }, m = typeof d.photos?.[r.photo] === 'string' && d.photos[r.photo].match(/^data:(image\/(?:webp|jpeg|png));base64,(.+)$/);
    if (m && store.photos) rec.photo = await store.putPhoto(new Blob([Uint8Array.from(atob(m[2]), x => x.charCodeAt(0))], { type: m[1] }));
    else if (rec.photo && !store.photoUrl(rec.photo)) delete rec.photo;
    await store.put(id, rec); n++;
  }
  return n;
}

/* ---------- moving around ---------- */

function missing(text) { main.innerHTML = `<section class="band"><div class="wide"><h1>Not here</h1><p class="lead">${h(text)}</p><p class="acts"><a class="btn" href="#caps">See all caps</a></p></div></section>`; }

function draw(keepScroll) {
  const at = location.hash.slice(1) || 'caps', [, name, rest] = at.match(/^(caps|board|full|cap|makers|maker|unknown|map|check|add|edit|backup|main-start)(?:-(.+))?$/) || [];
  if (at === 'main-start') return;
  if (view === 'caps' && !keepScroll) homeScroll = scrollY;
  const was = view;
  if (keepScroll && live && view === at) { live.refresh(); return; }
  live?.leave(); live = null;
  view = name === 'board' ? 'caps' : at;
  delete main.dataset.field;
  document.title = 'Bottle cap wall';
  if (name === 'board') { if (col.board(rest)) remember('board', board = rest); home(); }
  else if (name === 'full' && col.board(rest) && canTilt()) { remember('board', board = rest); full(rest, was); }
  else if (name === 'cap' && rest) capPage(rest);
  else if (name === 'makers') makers();
  else if (name === 'maker' && rest) makerPage(rest);
  else if (name === 'unknown') unknown();
  else if (name === 'map') map();
  else if (name === 'check') check();
  else if (name === 'add') editor('', col.board((rest || '').replace(/-\d+$/, ''))?.holes[rest.match(/\d+$/)] ? rest : '');
  else if (name === 'edit' && rest) editor(rest);
  else if (name === 'backup') backup();
  else home();
  const color = main.dataset.field || col.board(board)?.color || '#7a1e26';
  document.documentElement.style.setProperty('--field', color);
  $('meta[name=theme-color]').content = getComputedStyle($('#top')).backgroundColor;
  const section = { cap: 'caps', board: 'caps', full: 'caps', maker: 'makers', edit: 'caps' }[name] || name || 'caps';
  $$('#nav a').forEach(a => a.getAttribute('href') === '#' + section ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const n = col.caps.filter(c => c.sure === 'no').length;
  $('#unknown-count').textContent = n || '';
  refill();
  if (keepScroll) return;
  scrollTo(0, view === 'caps' && name !== 'board' && was !== 'caps' ? homeScroll : 0);
  if (toList) { toList = false; $('#main-start')?.scrollIntoView(); }
  if (was) main.focus({ preventScroll: true });
}

// Half-typed forms come back after a reload or an update from another device.
const holds = f => Object.fromEntries([...new FormData(f)].filter(([, v]) => typeof v === 'string').map(([k, v]) => [k, v.replace(/\r\n/g, '\n')]));
// Only fields the person changed are saved, so a form that was open while newer data arrived cannot undo it.
const changed = f => Object.fromEntries(Object.entries(holds(f)).map(([k, v]) => [k, v.trim()]).filter(([k, v]) => v !== f.start[k]));
function refill() {
  const f = $('form[data-keep]');
  if (!f) return;
  f.start = holds(f);
  if (draft?.at !== location.hash) return;
  for (const [k, v] of Object.entries(draft.values)) if (f.elements[k]) f.elements[k].value = v;
}

addEventListener('hashchange', () => { if (col) draw(); });
document.addEventListener('input', e => {
  const f = e.target.closest('form[data-keep]');
  if (f && e.target.name) { draft = { at: location.hash, values: holds(f) }; remember('draft', draft); }
  if (e.target.id === 'q') { filters.q = e.target.value; clearTimeout(results.t); results.t = setTimeout(results, 120); }
  if (e.target.id === 'f-name' && $('#f-sure').value === 'no') $('#f-sure').value = 'yes';
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.closest('#narrow') && t.id in filters) { filters[t.id] = t.value; results(); }
  if (t.id === 'f-file' && t.files[0]) { const file = t.files[0]; t.value = ''; await takePhoto(file); }
  if (t.id === 'restore' && t.files[0]) { const file = t.files[0]; t.value = ''; let n; if (await attempt(async () => { n = await importAll(file); })) toast(`Restored ${plural(n, 'saved change')}.`); }
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'edit') submitCap(f);
  if (f.id === 'mine') {
    const id = location.hash.slice(5), d = changed(f);
    if ('spares' in d) d.spares = Math.max(0, Math.floor(+d.spares) || 0) || '';
    if (await attempt(() => save(id, d), 'Notes saved.')) { draft = null; remember('draft', null); f.start = holds(f); }
  }
  if (f.id === 'rename') { draft = null; remember('draft', null); const name = f.elements.name.value.trim(); await attempt(() => name ? store.put(SETTINGS, { name }) : store.remove(SETTINGS), 'Name saved.'); }
});
document.addEventListener('click', async e => {
  const spot = e.target.closest('.hero .board a'), b = e.target.closest('[data-board]'), dot = e.target.closest('.dot'), jump = e.target.closest('[data-jump]'), job = e.target.closest('[data-do]')?.dataset.do;
  const id = location.hash.replace(/^#(cap|edit)-/, '');
  if (spot?.dataset.hole && placing) {
    e.preventDefault(); putInHole(spot.dataset.hole);
  } else if (spot?.dataset.cap && matchMedia('(hover:none)').matches && peek.id !== spot.dataset.cap) { e.preventDefault(); peek(spot.dataset.cap); }
  if (b) { remember('board', board = b.dataset.board); if (location.hash.startsWith('#board-')) history.replaceState(null, '', '#caps'); const y = scrollY, x = $('.tabs').scrollLeft; draw(true); scrollTo(0, y); $('.tabs').scrollLeft = x; $(`[data-board="${board}"]`).focus({ preventScroll: true }); }
  if (dot) { filters.color = filters.color === dot.dataset.color ? '' : dot.dataset.color; results(); }
  if (jump) { e.preventDefault(); document.getElementById(jump.dataset.jump).scrollIntoView(); }
  if (e.target.closest('.skip')) { e.preventDefault(); const m = $('#main-start') || main; m.tabIndex = -1; m.focus(); m.scrollIntoView(); }
  if (job === 'clear') { filters = { ...NONE, sort: filters.sort }; $('#q').value = ''; results(); $('#q').focus(); }
  if (job === 'more') { const on = $('#filters').classList.toggle('open'); $('#more').setAttribute('aria-expanded', on); }
  if (job === 'zoom') { const v = $('.viewport'), on = v.classList.toggle('zoomed'); $('#zoom').textContent = on ? 'Zoom out' : 'Zoom in'; $('#zoom').setAttribute('aria-pressed', on); if (on) v.scrollLeft = (v.scrollWidth - v.clientWidth) / 2; }
  if (job === 'fav') await attempt(() => save(id, { fav: col.byId.get(id).fav ? '' : true }));
  if (job === 'place') { placing = id; remember('board', board = 'state-lines'); location.hash = 'board-state-lines'; }
  if (job === 'stop-placing') { placing = null; draw(true); }
  if (job === 'delete') removeCap(id);
  if (job === 'reset') { const old = col.records.get(id); draft = null; if (await attempt(() => store.remove(id))) { location.hash = 'cap-' + id; toast('Back to how it started.', () => attempt(() => store.put(id, old), 'Your changes are back.')); } }
  if (job === 'old-photo') { const old = col.byId.get(id).photo; if (await attempt(() => save(id, { photo: '' }), 'Back to the first photo.')) store.dropPhoto(old); }
  if (job === 'csv') await attempt(() => download(`bottle-caps-${today()}.csv`, csv(), 'text/csv'));
  if (job === 'export') await attempt(async () => download(`cap-wall-backup-${today()}.json`, await exportAll(), 'application/json'));
});
document.addEventListener('keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.target.closest('input,textarea,select,.cut canvas')) return;
  if (e.key === 'Escape' && $('#close-full')) return $('#close-full').click();
  const to = { ArrowLeft: 'prev', ArrowRight: 'next' }[e.key], a = to && $(`.steps a[rel=${to}]`);
  if (a) a.click();
  if (e.key === '/' && $('#q')) { e.preventDefault(); $('#q').focus(); }
});

// Name the cap under the pointer. On a touch screen the first tap names it, the second opens it.
function peek(id) {
  const c = col.byId.get(id), p = $('#peek');
  if (!c || !p) return;
  peek.id = id;
  $$('.hero .spot.here').forEach(s => s.classList.remove('here'));
  $$(`.hero .spot[data-cap="${CSS.escape(id)}"]`).forEach(s => s.classList.add('here'));
  p.innerHTML = `<a href="#cap-${h(id)}">${crown(c, true)}<span><b>${h(c.name)}</b><br>${h(byline(c))}</span></a>`;
}
main.addEventListener('pointerover', e => { const s = e.pointerType === 'mouse' && e.target.closest('.hero .spot'); if (s) peek(s.dataset.cap); });

// A home screen app can stay open for weeks. Coming back after a while loads the newest version,
// unless something is half done or there is no connection. The claude.ai page updates itself.
let left = 0;
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { left = Date.now(); return; }
  if (window.claude?.use || !left || Date.now() - left < AWAY) return;
  const busy = () => draft || crop?.ready || placing;
  if (busy()) return;
  try { if ((await fetch('./', { method: 'HEAD', cache: 'no-store' })).ok && !busy()) location.reload(); } catch { /* offline: stay as is */ }
});

/* ---------- start ---------- */

const get = async f => { const r = await fetch(`data/${f}.json`); if (!r.ok) throw new Error(f); return r.json(); };
try {
  const [caps, makerList, boards] = await Promise.all(['caps', 'makers', 'boards'].map(get));
  col = new Collection(caps, makerList, boards);
  draft = remember('draft');
  window.claude?.hot?.snapshot?.(() => ({ draft, filters, board }));
  window.claude?.hot?.ready?.(d => { if (d?.draft) { draft = d.draft; refill(); } });
  draw();
  storeReady = openStore(records => {
    col.apply(records);
    // Do not pull a form out from under someone who is typing
    const f = $('form[data-keep]');
    if (f && f.contains(document.activeElement) && document.activeElement !== document.body && document.activeElement.type !== 'submit') return;
    if (f?.id === 'edit' && crop?.ready) return;
    const y = scrollY, q = document.activeElement?.id === 'q' && document.activeElement.selectionStart;
    draw(true); scrollTo(0, y);
    if (typeof q === 'number') { $('#q')?.focus(); $('#q')?.setSelectionRange(q, q); }
  }, text => { $('#problem').textContent = text; $('#problem').hidden = !text; }).then(s => {
    store = s;
    document.documentElement.dataset.mode = s.mode;
    $('#saved-where').textContent = { hosted: 'Changes are saved with this page, on every device you open it on.', local: 'Changes are saved on this device only. Download a backup now and then.', readonly: 'View only. Changes cannot be saved here.' }[s.mode];
    if (s.mode === 'readonly') $('#add-link').hidden = true;
    if (s.mode === 'local') setTimeout(saveOffline, 1500);
    return s;
  });
} catch {
  main.innerHTML = '<section class="band"><div class="wide"><h1>The caps did not load</h1><p class="lead">Check the connection and reload the page. If you opened this file straight from a folder, run it from a web server instead (see the README).</p></div></section>';
}
