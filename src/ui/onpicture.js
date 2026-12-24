// Flow Fields 3D — the controls on the picture for Simple and My setup (kit-glue.js decides which show): the gallery of looks,
// the mutation grid, Evolve and Surprise me. The app hands over what they need: see `app` below.
// MIT License, Copyright (c) 2026 Brad Stefanov (snicker02)
import { h, buildBar, setBtn, Gallery, MutationGrid, look, apart } from './simple.js?v=2.1.0';

export const fileOf = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const spread = (l) => { let m = 0, v = 0; const q = l.px, N = q.length / 4; for (let i = 0; i < q.length; i += 4) { const y = (q[i] + q[i + 1] + q[i + 2]) / 765; m += y; v += y * y; } return Math.sqrt(Math.max(0, v / N - (m / N) ** 2)); };
// how much of it stands out from the backdrop, which shades from top to bottom: each row is compared with its own ends
function ink(l) { const q = l.px, s = Math.sqrt(q.length / 4); let n = 0; for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const i = (y * s + x) * 4, a = y * s * 4, b = (y * s + s - 1) * 4; let d = 0; for (let k = 0; k < 3; k++) d += Math.abs(q[i + k] - (q[a + k] + q[b + k]) / 2); if (d > 40) n++; } return n / s / s; }
const worth = (l) => l.mean > 0.04 && l.mean < 0.9 && l.hot < 0.45 && (ink(l) > 0.06 || l.off > 0.6) && spread(l) > 0.04;   // not empty, not burnt out, not flat
// how much neighbors differ: high when a picture has gone to noise
function grit(c) { const w = c.width, q = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, c.height).data; let s = 0, n = 0; for (let i = 4; i < q.length; i += 4) { if (i / 4 % w === 0) continue; s += Math.abs(q[i] - q[i - 4]) + Math.abs(q[i + 1] - q[i - 3]) + Math.abs(q[i + 2] - q[i - 2]); n++; } return s / n / 765; }

/** app: { version, stage, toast, looks() [[group, [{ key, name }]]], pick(key), state() a look, adopt(look, name), draw(look, w, h) a canvas (or a promise of one),
 *  breed(look, strength), surprise(), moved(), resetView(), playing(), toggle(), canPlay() whether that button shows, ready() } */
export class OnPicture {
  constructor(app) {
    this.app = app; this.busy = 0; const { stage } = app;
    const list = [
      ['looks', 'pictures', 'Looks', 'Pick a look by its picture', () => this.openLooks()],
      ['more', 'more', 'More like this', 'See eight variations of this and pick the one you like', () => this.openGrid(true)],
      ['evolve', 'evolve', 'Evolve', 'Change this a little', () => this.evolve()],
      ['surprise', 'surprise', 'Surprise me', 'A brand-new look', () => this.surprise()],
      ['play', 'pause', 'Pause', 'Stop or start the movement', () => { app.toggle(); this.sync(); }],
      ['view', 'view', 'Reset view', 'Back to where this look is seen from', () => { app.resetView(); this.sync(); }]
    ];
    if (app.colors) list.splice(1, 0, ['colors', 'colors', 'Colors', 'Pick the colors by a picture', () => { if (!this.busy) this.colors.open(); }]);
    const { bar, btn } = buildBar(stage, app.toggle ? list : list.filter((x) => x[0] !== 'play')); this.bar = bar; this.btn = btn; btn.view.hidden = true;
    this.wait = h('div', { class: 'sb-wait', role: 'status', hidden: true, text: 'Working…' }); stage.append(this.wait);
    this.gallery = new Gallery({ host: stage, title: 'Looks', version: app.version, current: () => this.current, onPick: (k) => this.pick(k), groups: () => app.looks().map(([g, l]) => [g, l.map((x) => ({ ...x, file: fileOf(x.key) }))]) });
    this.grid = new MutationGrid({ host: stage, aspect: app.aspect || (() => stage.clientWidth / Math.max(1, stage.clientHeight)), parent: () => app.state(), breed: (p, s) => app.breed(p, s),
      apply: (p) => { this.current = null; app.adopt(p); }, begin: () => { this.job1 = null; }, end: () => { this.job1 = null; this.sync(); }, frame: (tiles) => this.tile(tiles) });
    if (app.colors) this.colors = new Gallery({ host: stage, title: 'Colors', version: app.version, current: () => app.color(), onPick: (k) => app.pickColor(k), groups: () => app.colors().map(([g, l]) => [g, l.map((x) => ({ ...x, file: x.key ? 'colors-' + fileOf(x.key) : null }))]) });
    // the other listeners on the view turn and move it: keep them from hearing presses on these
    for (const e of [bar, this.gallery.root, this.grid.root, ...(this.colors ? [this.colors.root] : [])]) for (const t of ['pointerdown', 'mousedown', 'touchstart', 'touchmove', 'wheel', 'dblclick']) e.addEventListener(t, (x) => x.stopPropagation(), { passive: true });
    setInterval(() => this.sync(), 300);
  }
  open() { return this.gallery.isOpen || this.grid.isOpen || !!(this.colors && this.colors.isOpen); }
  sync() {
    const m = !this.app.moved(); if (this.btn.view.hidden !== m) this.btn.view.hidden = m;
    if (this.btn.play && this.app.canPlay) { const off = !this.app.canPlay(); if (this.btn.play.hidden !== off) this.btn.play.hidden = off; }
    if (this.btn.play) { const on = !!this.app.playing(); if (this.on !== on) { this.on = on; setBtn(this.btn.play, on ? 'pause' : 'play', on ? 'Pause' : 'Play'); } }
  }
  // Runs one thing at a time, and says so when it takes a moment
  async job(fn) {
    if (this.busy) return; if (!this.app.ready()) { this.app.toast('Not ready yet'); return; }
    this.busy = 1; const t = setTimeout(() => { this.wait.hidden = false; }, 250);
    try { await fn(); } catch (e) { console.error(e); this.app.toast('That did not work: ' + e.message); } finally { clearTimeout(t); this.wait.hidden = true; this.busy = 0; this.sync(); }
  }
  openLooks() { if (!this.busy) this.gallery.open(); }
  openGrid(simple) { this.job(async () => { this.grid.open(simple); }); }
  pick(k) { this.job(async () => { await this.app.pick(k); this.current = k; const it = this.app.looks().flatMap((g) => g[1]).find((x) => x.key === k); this.app.toast(it ? it.name : k); }); }
  async seen(l) { const c = await this.app.draw(l, 96, 72); return { ...look(c), grit: grit(c) }; }
  // tries a few, takes the first that shows something new, or else the best of them
  async best(make, was, n = 6) {
    let top = null; for (let i = 0; i < n; i++) {
      const l = await make(i), s = await this.seen(l), a = was ? apart(s, was) : 1, fine = worth(s) && s.grit < Math.max(0.13, was ? was.grit * 1.25 : 0), q = (fine ? 1 : 0) + Math.min(a, 0.2) + Math.min(spread(s), 0.2); if (!top || q > top.q) top = { l, q };
      if (fine && a > 0.035) break; await new Promise((r) => setTimeout(r));
    }
    this.current = null; await this.app.adopt(top.l);
  }
  evolve() { this.job(async () => { const now = this.app.state(); await this.best((i) => this.app.breed(now, 0.35 + i * 0.1), await this.seen(now)); }); }
  surprise() { this.job(() => this.best(() => this.app.surprise(), null)); }
  tile(tiles) {   // one small picture at a time
    if (this.job1) return; const g = this.grid, home = tiles.find((t) => t.mine), t = home && !home.ready ? home : tiles.find((q) => q.look && !q.ready); if (!t || !t.look) return;
    const L = t.look, me = this.job1 = {};
    (async () => {
      try {
        const c = await this.app.draw(L, t.cv.width, t.cv.height); if (!g.isOpen || t.look !== L) return;
        t.cv.getContext('2d').drawImage(c, 0, 0); const l = look(t.cv);
        if (t.mine) { t.seen = l; g.ready(t); } else if (t.tries < 7 && !(worth(l) && apart(l, home.seen) > 0.025)) g.again(t); else g.ready(t);
      } catch (e) { console.error(e); if (t.look === L) g.ready(t); } finally { if (this.job1 === me) this.job1 = null; }
    })();
  }
}
// a canvas from what gl.readPixels gave (its rows run upwards)
export function pixels(px, w, h1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h1; const g = c.getContext('2d', { willReadFrequently: true }), im = g.createImageData(w, h1), row = w * 4;
  for (let y = 0; y < h1; y++) im.data.set(px.subarray((h1 - 1 - y) * row, (h1 - y) * row), y * row); for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255;
  g.putImageData(im, 0, 0); return c;
}
export const any = (a) => a[Math.floor(Math.random() * a.length)];
/** v moved by up to s of the range lo to hi, kept inside it and on its step */
export function nudge(v, lo, hi, step, s) {
  let x = v + (Math.random() + Math.random() - 1) * (hi - lo) * s; x = Math.min(hi, Math.max(lo, x)); if (step >= 1 && Math.round(x) === v) x = v + (Math.random() < 0.5 ? -1 : 1) * step;
  x = Math.min(hi, Math.max(lo, Math.round(x / step) * step)); return +x.toFixed(6);
}
