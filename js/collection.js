// The collection: built-in caps from data/, with saved changes laid on top.

export const KINDS = ['Beer', 'Non-alcoholic beer', 'Cider', 'Hard drink', 'Soft drink', 'Unknown'];
export const COLORS = { black: '#1c1c1e', silver: '#b4b8bd', white: '#ffffff', brown: '#7a4a2b', red: '#cf2e27', pink: '#e2508f', orange: '#f07f1f', gold: '#b98f3e', yellow: '#f7cf1d', green: '#2f8a3f', blue: '#2259c9', purple: '#6b3a86' };
export const CLOSURES = ['Pry-off', 'Twist-off'];
export const CONDITIONS = ['Mint', 'Good', 'Bent', 'Worn', 'Rusty'];
export const SURE = { yes: 'Confirmed', guess: 'Best guess', no: 'Not identified' };
export const SETTINGS = '_collection';

export const slug = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
export const place = m => [...new Set([m.city, m.region, m.country].filter(Boolean))].join(', ');

export class Collection {
  constructor(caps, makers, boards) {
    this.seed = caps;
    this.seedById = new Map(caps.map(c => [c.id, c]));
    this.seedMakers = new Map(makers.map(m => [m.id, m]));
    this.boards = boards;
    this.apply(new Map());
  }

  apply(records) {
    this.records = records;
    this.name = records.get(SETTINGS)?.name || "Dad's bottle caps";
    const added = [...records].filter(([id, r]) => id !== SETTINGS && !this.seedById.has(id) && r.name).map(([id, r]) => ({ ...r, id, custom: true }));
    added.sort((a, b) => (a.created || 0) - (b.created || 0));
    this.caps = [...this.seed.map(c => (records.has(c.id) ? { ...c, ...records.get(c.id), id: c.id } : c)), ...added].filter(c => !c.deleted);
    this.makers = new Map(this.seedMakers);
    this.byId = new Map();
    const known = new Map([...this.seedMakers.values()].map(m => [slug(m.name), m.id]));
    this.caps = this.caps.map(c => {
      c = { ...c };
      if (c.makerName) { // typed in by hand
        const key = slug(c.makerName);
        c.maker = known.get(key) || 'my-' + key;
        if (!this.makers.has(c.maker)) this.makers.set(c.maker, { id: c.maker, name: c.makerName });
        const own = this.makers.get(c.maker);
        if (c.maker.startsWith('my-') && c.country) own.country ||= c.country;
      }
      c.mk = this.makers.get(c.maker) || null;
      c.from = c.country || c.mk?.country || '';
      c.spots = c.at || [];
      if (c.hole) { // placed in an open hole: "state-lines-12"
        const [, b, n] = c.hole.match(/^(.*)-(\d+)$/) || [], board = this.board(b), h = board?.holes[n];
        if (h) c.spots = [...c.spots, [b, ...h]];
      }
      c.find = [c.name, c.mk?.name, c.style, c.kind, c.text, c.look, c.note, c.from, c.mk?.city, c.mk?.region, c.found, c.mine].filter(Boolean).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      this.byId.set(c.id, c);
      return c;
    });
    for (const c of this.caps) if (c.mk) (c.mk.caps?.stamp === this.caps ? c.mk.caps : (c.mk.caps = Object.assign([], { stamp: this.caps }))).push(c);
    this.total = this.caps.reduce((n, c) => n + Math.max(1, c.at?.length || 1), 0);
  }

  board(id) { return this.boards.find(b => b.id === id); }
  makersInUse() { return [...this.makers.values()].filter(m => m.caps?.stamp === this.caps && m.caps.length); }
  inHole(board, n) { return this.caps.find(c => c.hole === `${board}-${n}`); }
  onBoard(id) { return this.caps.filter(c => c.spots.some(s => s[0] === id)); }
  neighbours(id) { const i = this.caps.findIndex(c => c.id === id); return [this.caps[i - 1], this.caps[i + 1]]; }

  filter(f) {
    const words = f.q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/\s+/).filter(Boolean);
    const out = this.caps.filter(c =>
      words.every(w => c.find.includes(w)) &&
      (!f.kind || c.kind === f.kind) &&
      (!f.color || c.color === f.color) &&
      (!f.from || c.from === f.from) &&
      (!f.board || (f.board === 'none' ? !c.spots.length : c.spots.some(s => s[0] === f.board))) &&
      (!f.show || { yes: c.sure === 'yes', guess: c.sure === 'guess', no: c.sure === 'no', fav: c.fav, spare: c.spares > 0, photo: c.partial && !c.photo, mine: c.custom }[f.show]));
    const name = c => (c.sure === 'no' ? '~' : '') + c.name;
    if (f.sort === 'name') out.sort((a, b) => name(a).localeCompare(name(b)));
    if (f.sort === 'maker') out.sort((a, b) => (a.mk?.name || '~').localeCompare(b.mk?.name || '~') || a.name.localeCompare(b.name));
    if (f.sort === 'new') out.sort((a, b) => (b.created || 0) - (a.created || 0));
    return out;
  }
}
