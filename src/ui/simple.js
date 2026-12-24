// The plain controls on the picture for Simple and My setup: the bar under it, the picture gallery and the mutation
// grid. They only build and draw; the kit's setups decide which of the bar's buttons show.
// MIT License, Copyright (c) 2026 Brad Stefanov (snicker02)
export const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); }
  e.append(...kids.flat().filter((c) => c != null && c !== false)); return e;
};
const svg = (d) => `<svg viewBox="0 0 20 20" aria-hidden="true">${d}</svg>`;
export const ICON = {
  photo: svg('<rect x="2.500" y="4" width="15" height="12" rx="2"/><circle cx="7" cy="8" r="1.400"/><path d="M3 14.500l4.500-4 3 2.500 3-3.500 4 4.500"/>'),
  pictures: svg('<rect x="3" y="3" width="6" height="6" rx="1"/><rect x="11" y="3" width="6" height="6" rx="1"/><rect x="3" y="11" width="6" height="6" rx="1"/><rect x="11" y="11" width="6" height="6" rx="1"/>'),
  more: svg('<circle cx="10" cy="10" r="2.6"/><circle cx="4" cy="5" r="1.6"/><circle cx="16" cy="5" r="1.6"/><circle cx="4" cy="15" r="1.6"/><circle cx="16" cy="15" r="1.6"/>'),
  evolve: svg('<path d="M4 16c0-6 4-9 12-12-1 8-4 12-10 12M4 16c2-4 4-6 7-7.5"/>'),
  surprise: svg('<rect x="3.5" y="3.5" width="13" height="13" rx="2.5"/><path d="M7 7h.01M13 7h.01M10 10h.01M7 13h.01M13 13h.01" stroke-width="2.2"/>'),
  apply: svg('<path d="M4 10.500l4 4 8-9" stroke-width="2"/>'),
  view: svg('<path d="M4 10a6 6 0 106-6H6M8.5 1.5L6 4l2.5 2.5"/>'),
  bolt: svg('<path d="M11.5 2L4.5 11.500h5L8.500 18l7-9.500h-5z"/>'),
  sound: svg('<path d="M7.500 14.500V4.500l8-1.500v10"/><circle cx="5.500" cy="14.500" r="2"/><circle cx="13.500" cy="13" r="2"/>'),
  eye: svg('<path d="M2 10s3-5.500 8-5.500 8 5.500 8 5.500-3 5.500-8 5.500-8-5.500-8-5.500z"/><circle cx="10" cy="10" r="2.300"/>'),
  colors: svg('<path d="M10 3a7 7 0 100 14c1.500 0 1.800-1 1.300-2-.6-1.300.2-2.500 1.700-2.500h1.500A2.500 2.500 0 0017 10c0-4-3-7-7-7z"/><path d="M6.500 9.500h.01M9 6.500h.01M12.800 7h.01" stroke-width="2.2"/>'),
  again: svg('<path d="M10 3c3 4 4.500 6.200 4.500 8.700a4.500 4.500 0 01-9 0C5.500 9.200 7 7 10 3z"/><path d="M8 12a2.200 2.200 0 002 2"/>'),
  pause: svg('<path d="M7 4.500v11M13 4.500v11" stroke-width="2.4"/>'),
  play: svg('<path d="M6.500 4l9 6-9 6z"/>')
};

// list: [[id, icon, label, title, fn]]. Returns { bar, btn }
export function buildBar(host, list) {
  const bar = h('div', { class: 'sb-bar' }), btn = {};
  for (const [id, icon, label, title, fn] of list) { const b = btn[id] = h('button', { class: 'sb-b', type: 'button', title, onclick: fn }); b.innerHTML = ICON[icon] + '<span></span>'; b.lastChild.textContent = label; bar.append(b); }
  host.append(bar); return { bar, btn };
}
export const setBtn = (b, icon, label) => { b.innerHTML = ICON[icon] + '<span></span>'; b.lastChild.textContent = label; };

const escCloses = (o) => addEventListener('keydown', (e) => { if (o.isOpen && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); o.close(); } }, true);

// Pictures made ahead of time (tools/thumbs.py): thumbs/<file>.jpg
// groups(): [[label, [{ key, name, file }]]]; onPick(key); current(): key
export class Gallery {
  constructor({ host, title, version, groups, onPick, current }) {
    Object.assign(this, { version, groups, onPick, current }); this.isOpen = false;
    this.x = h('button', { class: 'sb-x', type: 'button', 'aria-label': 'Close', text: '✕', onclick: () => this.close() });
    this.list = h('div', { class: 'sb-list' });
    this.root = h('div', { class: 'sb-full sb-gal', role: 'dialog', 'aria-label': title, hidden: true }, h('div', { class: 'sb-head' }, h('b', { text: title }), this.x), this.list);
    host.append(this.root); escCloses(this);
  }
  open() {
    this.list.textContent = ''; const cur = this.current();
    for (const [label, items] of this.groups()) {
      if (!items.length) continue;
      const row = h('div', { class: 'sb-row' });
      for (const it of items) {
        const im = it.file ? h('img', { alt: '', loading: 'lazy', width: 240, height: 150, src: `thumbs/${it.file}.jpg?v=${this.version}` }) : null;
        if (im) im.addEventListener('error', () => im.remove());   // one without a picture still shows its name
        row.append(h('button', { type: 'button', class: 'sb-t' + (it.key === cur ? ' cur' : ''), 'data-key': it.key, onclick: () => { this.close(); this.onPick(it.key); } }, im, h('span', { text: it.name })));
      }
      this.list.append(label ? h('h3', { text: label }) : h('h3', { class: 'sb-gap' }), row);
    }
    this.isOpen = true; this.root.hidden = false; this.x.focus({ preventScroll: true });
    const c = this.list.querySelector('.cur'); if (c) c.scrollIntoView({ block: 'center' });
  }
  close() { this.isOpen = false; this.root.hidden = true; }
}

// The current look with 8 (3 × 3) or 15 (4 × 4) changed copies around it. Click one to breed from it.
// parent(): the look; breed(look, strength): a changed copy; apply(look): makes it the current one; aspect(): w / h;
// begin(tiles) once they are laid out, frame(tiles, grid) on every frame while open (draws into tile.cv), end()
export class MutationGrid {
  constructor(o) {
    Object.assign(this, o); this.isOpen = false; this.size = 3; this.strength = 0.5; this.tiles = []; this.past = [];
    const size = h('select', { 'aria-label': 'Grid size', class: 'sb-adv' }, h('option', { value: 3, text: '3 × 3' }), h('option', { value: 4, text: '4 × 4' }));
    size.addEventListener('change', () => { this.size = +size.value; this.layout(); this.fill(); });
    const num = h('span', { text: '0.50' }), str = h('input', { type: 'range', min: 0.1, max: 1, step: 0.05 }); str.value = 0.5;
    str.addEventListener('input', () => { this.strength = +str.value; num.textContent = this.strength.toFixed(2); }); str.addEventListener('change', () => this.fill());
    this.title = h('b'); this.bBack = h('button', { type: 'button', text: '↶ Back', onclick: () => this.back() });
    this.cells = h('div', { class: 'sb-cells' });
    this.root = h('div', { class: 'sb-full sb-grid', role: 'dialog', hidden: true },
      h('div', { class: 'sb-head' }, this.title, size, h('label', { class: 'sb-adv' }, 'Strength', str, num), this.bBack, h('button', { type: 'button', text: '⟳ New set', onclick: () => this.fill() }), h('button', { type: 'button', class: 'go', text: 'Done', onclick: () => this.close() })),
      this.cells, h('p', { text: 'Pick one you like to see more like it. The outlined one is yours when you press Done.' }));
    this.host.append(this.root); escCloses(this);
    addEventListener('resize', () => { if (!this.isOpen) return; clearTimeout(this.rt); this.rt = setTimeout(() => { if (this.isOpen) this.layout(true); }, 200); });
  }
  open(simple = false) {
    if (this.isOpen) return;
    this.isOpen = true; this.simple = simple; this.past = []; this.root.classList.toggle('sb-simple', simple);
    this.title.textContent = simple ? 'More like this' : 'Mutation grid'; this.root.setAttribute('aria-label', this.title.textContent);
    this.root.hidden = false; this.layout(); this.fill();
    const loop = () => { if (!this.isOpen) return; try { this.frame(this.tiles, this); } catch (e) { console.error(e); this.close(); return; } requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
  close() { if (!this.isOpen) return; this.isOpen = false; this.root.hidden = true; this.end(); this.tiles = []; }
  layout(keep) {
    const n = this.simple ? 3 : this.size, a = Math.max(0.4, Math.min(2.6, this.aspect())), g = 6, old = this.tiles;
    this.cells.textContent = ''; this.tiles = []; this.home = n === 3 ? 4 : 0;   // yours: the middle, or the first of 4 × 4
    const w = Math.max(40, Math.floor(Math.min((this.cells.clientWidth - g * (n - 1)) / n, (this.cells.clientHeight - g * (n - 1)) / n * a)));
    this.cells.style.gridTemplateColumns = `repeat(${n}, ${w}px)`;
    const k = Math.min(1.5, devicePixelRatio || 1, 360 / Math.max(w, w / a)); this.tw = Math.max(16, Math.round(w * k)); this.th = Math.max(16, Math.round(w / a * k));
    for (let i = 0; i < n * n; i++) {
      const cv = h('canvas', { width: this.tw, height: this.th }), mine = i === this.home;
      const b = h('button', { type: 'button', class: 'sb-m' + (mine ? ' mine' : ''), 'aria-label': mine ? 'Yours' : 'Variation ' + (i + 1), onclick: () => this.pick(i) }, cv, mine ? h('span', { text: 'Yours' }) : null);
      this.cells.append(b); this.tiles.push({ b, cv, mine, look: keep && old[i] ? old[i].look : null, ready: false, n: 0, tries: 0 });
    }
    this.begin(this.tiles, this);
  }
  power() { return this.simple ? 0.5 : this.strength; }
  // wait: true until the tile has something worth showing
  set(t, look) { t.look = look; t.n = 0; t.ready = t.done = false; t.b.classList.add('wait'); }
  ready(t) { if (!t.ready) { t.ready = true; t.b.classList.remove('wait'); } }
  again(t) { t.tries++; this.set(t, this.breed(this.parent(), Math.min(1, this.power() * (1 + t.tries * 0.3)))); }
  fill() { this.bBack.disabled = !this.past.length; const p = this.parent(); for (const t of this.tiles) { t.tries = 0; this.set(t, t.mine ? p : this.breed(p, this.power())); } }
  pick(i) { const t = this.tiles[i]; if (!t || !t.look) return; if (!t.mine) { this.past.push(this.parent()); this.apply(t.look); } this.fill(); }
  back() { const p = this.past.pop(); if (p) { this.apply(p); this.fill(); } }
}

// what a small picture looks like: how bright, how much of it isn't background, how much is burnt out
export function look(cv) {
  const s = 24, c = look.c || (look.c = h('canvas', { width: s, height: s })), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(cv, 0, 0, s, s);
  const d = g.getImageData(0, 0, s, s).data, n = s * s, bg = [0, 1, 2].map((k) => (d[k] + d[(s - 1) * 4 + k] + d[(n - s) * 4 + k] + d[(n - 1) * 4 + k]) / 4); let mean = 0, off = 0, hot = 0;
  for (let i = 0; i < n * 4; i += 4) { const m = (d[i] + d[i + 1] + d[i + 2]) / 765; mean += m; if (m > 0.93) hot++; if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 40) off++; }
  return { mean: mean / n, off: off / n, hot: hot / n, px: d };
}
export const apart = (a, b) => { let s = 0; for (let i = 0; i < a.px.length; i++) s += Math.abs(a.px[i] - b.px[i]); return s / a.px.length / 255; };
