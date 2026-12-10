// gradient.js — the gradient editor: drag stops, click the bar to add one,
// double-click a stop to remove it.

import { Gradient, GRADIENT_PRESETS, hexToRgb, rgbToHex, encodeLut } from '../engine/palette.js';

export class GradientEditor {
  constructor(root, gradient, onChange) {
    this.root = root;
    this.gradient = gradient;
    this.onChange = onChange;
    // Any hand edit of the stops leaves the exact Iris table behind.
    this.edited = () => { this.gradient.setIris(''); this.syncIrisOption(); onChange(); };
    this.selected = 0;
    this.build();
  }

  build() {
    this.root.innerHTML = '';
    this.root.classList.add('gradient-editor');

    const presetRow = document.createElement('div');
    presetRow.className = 'row';
    const label = document.createElement('label');
    label.textContent = 'Palette';
    const sel = document.createElement('select');
    for (const name of Object.keys(GRADIENT_PRESETS)) {
      const o = document.createElement('option');
      o.value = name; o.textContent = name;
      sel.appendChild(o);
    }
    sel.addEventListener('change', () => {
      if (sel.value === 'iris') return;
      const g = Gradient.fromPreset(sel.value);
      this.gradient.stops = g.stops;
      this.selected = 0;
      this.gradient.setIris('');
      this.syncIrisOption();
      this.refresh();
      this.onChange();
    });
    this.presetSelect = sel;
    presetRow.append(label, sel);

    this.bar = document.createElement('div');
    this.bar.className = 'gradient-bar';
    this.handles = document.createElement('div');
    this.handles.className = 'gradient-handles';
    this.bar.appendChild(this.handles);

    this.bar.addEventListener('pointerdown', (e) => {
      if (e.target !== this.bar) return;
      const r = this.bar.getBoundingClientRect();
      const t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      const c = [0, 0, 0];
      this.gradient.sample(t, c);
      this.gradient.addStop(t, c);
      this.selected = this.gradient.stops.findIndex((s) => s.t === t);
      this.refresh();
      this.edited();
    });

    const editRow = document.createElement('div');
    editRow.className = 'row';
    this.colorInput = document.createElement('input');
    this.colorInput.type = 'color';
    this.colorInput.dataset.label = 'Stop colour';
    this.colorInput.addEventListener('input', () => {
      const s = this.gradient.stops[this.selected];
      if (!s) return;
      s.color = hexToRgb(this.colorInput.value);
      this.refresh();
      this.edited();
    });
    const del = document.createElement('button');
    del.className = 'ghost';
    del.textContent = 'Remove stop';
    del.addEventListener('click', () => {
      this.gradient.removeStop(this.selected);
      this.selected = Math.max(0, this.selected - 1);
      this.refresh();
      this.edited();
    });
    const flip = document.createElement('button');
    flip.className = 'ghost';
    flip.textContent = 'Flip';
    flip.addEventListener('click', () => {
      this.gradient.flip();
      this.refresh();
      this.onChange();
    });
    editRow.append(this.colorInput, del, flip);

    this.root.append(presetRow, this.bar, editRow);
    const iris = this.buildIris();
    if (iris) this.root.appendChild(iris);
    this.refresh();
  }

  /** Iris row: pick / roll a gradient from the shared library, or save this one into it. */
  buildIris() {
    const SG = window.SnickerGradients;
    if (!SG || !SG.buttons) return null;
    const row = document.createElement('div');
    row.className = 'row iris-row';
    const [pick, rand] = SG.buttons({
      className: 'ghost',
      title: 'Palette for the streamlines',
      onPick: (rec) => {
        const rgb = SG.rgb(rec), bytes = new Uint8Array(768);
        rgb.forEach((c, i) => { bytes[i * 3] = c[0]; bytes[i * 3 + 1] = c[1]; bytes[i * 3 + 2] = c[2]; });
        this.gradient.stops = SG.stops(rec, 16).map((s) => ({ t: s.t, color: hexToRgb(s.c) }));
        this.gradient.sort();
        this.gradient.setIris(encodeLut(bytes), rec.name);
        this.selected = 0;
        this.syncIrisOption();
        this.refresh();
        this.onChange();
      },
      onError: (e) => console.warn(e.message),
    });
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'ghost';
    save.textContent = 'Save to Iris';
    save.title = 'Put this palette in your shared Iris gradient library';
    save.addEventListener('click', () => {
      const c = [0, 0, 0], cols = [];
      for (let i = 0; i < 256; i++) {
        this.gradient.sample(i / 255, c);
        cols.push(c.map((v) => Math.max(0, Math.min(255, Math.round(v * 255)))));
      }
      const name = this.gradient.irisName || (this.presetSelect.value !== 'iris' ? this.presetSelect.value + ' (edited)' : 'palette');
      try { SG.saveLut('Flow Fields 3D · ' + name, cols, ['flowfields3d']); save.textContent = 'Saved ✓'; }
      catch (_) { save.textContent = 'Save failed'; }
      setTimeout(() => { save.textContent = 'Save to Iris'; }, 1800);
    });
    row.append(pick, rand, save);
    return row;
  }

  /** Show the picked Iris gradient as the select's current entry. */
  syncIrisOption() {
    const sel = this.presetSelect;
    let o = sel.querySelector('option[value="iris"]');
    if (!this.gradient.lut) { if (o) o.remove(); return; }
    if (!o) { o = document.createElement('option'); o.value = 'iris'; sel.appendChild(o); }
    o.textContent = 'Iris · ' + (this.gradient.irisName || 'gradient');
    sel.value = 'iris';
  }

  refresh() {
    this.gradient.sort();
    if (this.presetSelect) this.syncIrisOption();
    this.bar.style.background = `linear-gradient(to right, ${this.gradient.cssString()})`;
    this.handles.innerHTML = '';
    this.gradient.stops.forEach((s, i) => {
      const h = document.createElement('div');
      h.className = 'gradient-handle' + (i === this.selected ? ' selected' : '');
      h.style.left = (s.t * 100).toFixed(2) + '%';
      h.style.background = rgbToHex(s.color);
      h.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this.selected = i;
        this.colorInput.value = rgbToHex(s.color);
        this.refresh();
        const r = this.bar.getBoundingClientRect();
        const move = (ev) => {
          s.t = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
          this.refresh();
          this.edited();
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });
      h.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        this.gradient.removeStop(i);
        this.selected = 0;
        this.refresh();
        this.edited();
      });
      this.handles.appendChild(h);
    });
    const sel = this.gradient.stops[this.selected];
    if (sel) this.colorInput.value = rgbToHex(sel.color);
  }
}
