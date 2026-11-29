// palette.js — editable multi-stop gradients, carried over from the 2D plotter.

export function hexToRgb(hex) {
  const h = hex.replace('#', '').trim();
  const s = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(s, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHex(rgb) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');
  return '#' + c(rgb[0]) + c(rgb[1]) + c(rgb[2]);
}

export const GRADIENT_PRESETS = {
  'Ember': ['#12030c', '#5a1240', '#c4374a', '#f08c3a', '#ffe9b0'],
  'Cyanotype': ['#04121f', '#0b3d62', '#1c86a8', '#7fd4d0', '#f2fbf6'],
  'Peacock': ['#07131c', '#0e5d6b', '#28a37a', '#a8d84a', '#f6f3c8'],
  'Ultraviolet': ['#0a0416', '#3b1078', '#7b2bd6', '#d367f0', '#ffd6f5'],
  'Copper wire': ['#140b06', '#4a2412', '#a55427', '#e59b52', '#fbe2bb'],
  'Sea ice': ['#02131a', '#124a5e', '#3f9aa8', '#9fd6c5', '#fdfdfa'],
  'Risograph': ['#1b1b3a', '#e5446d', '#ffb400', '#00a6a6', '#fdf6e3'],
  'Graphite': ['#0c0c0e', '#3a3a40', '#71717a', '#b8b8bf', '#f2f2f4'],
  'Acid': ['#04150a', '#1f6b2b', '#7ac70c', '#e8ff59', '#ffffff'],
  'Rosewater': ['#180a12', '#5c2340', '#b25a75', '#e9a8a0', '#fdf0e2'],
};

/** base64 of 256 RGB bytes (the Iris library's exact form) → Uint8Array(768), or null. */
export function decodeLut(b64) {
  if (!b64) return null;
  try {
    const s = atob(b64);
    if (s.length !== 768) return null;
    const out = new Uint8Array(768);
    for (let i = 0; i < 768; i++) out[i] = s.charCodeAt(i);
    return out;
  } catch (_) { return null; }
}

export function encodeLut(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

export class Gradient {
  /**
   * stops: the editable gradient. iris (optional): an exact 256-entry gradient
   * picked from the shared Iris library, base64 RGB. While it is set it is what
   * gets sampled; the stops are its reduced, editable copy, and editing them
   * drops the exact table.
   */
  constructor(stops, iris = '', irisName = '') {
    this.stops = stops && stops.length >= 2
      ? stops.map((s) => ({ t: s.t, color: Array.isArray(s.color) ? s.color.slice() : hexToRgb(s.color) }))
      : Gradient.fromPreset('Ember').stops;
    this.sort();
    this.setIris(iris, irisName);
  }

  setIris(b64, name = '') {
    this.lut = decodeLut(b64);
    this.iris = this.lut ? b64 : '';
    this.irisName = this.lut ? name : '';
  }

  /** Flip the exact table too, so Flip keeps an Iris gradient exact. */
  flip() {
    this.stops = this.stops.map((s) => ({ t: 1 - s.t, color: s.color })).reverse();
    if (this.lut) {
      const r = new Uint8Array(768);
      for (let i = 0; i < 256; i++) for (let k = 0; k < 3; k++) r[i * 3 + k] = this.lut[(255 - i) * 3 + k];
      this.setIris(encodeLut(r), this.irisName);
    }
  }

  static fromPreset(name) {
    const cols = GRADIENT_PRESETS[name] || GRADIENT_PRESETS.Ember;
    return new Gradient(cols.map((c, i) => ({ t: i / (cols.length - 1), color: hexToRgb(c) })));
  }

  sort() { this.stops.sort((a, b) => a.t - b.t); }

  clone() { return new Gradient(this.stops); }

  addStop(t, color) {
    this.stops.push({ t: Math.max(0, Math.min(1, t)), color: color.slice() });
    this.sort();
  }

  removeStop(i) { if (this.stops.length > 2) this.stops.splice(i, 1); }

  /** Linear interpolation in sRGB space; matches what the 2D tool did. */
  sample(t, out = [0, 0, 0]) {
    const s = this.stops;
    const u = t <= 0 ? 0 : t >= 1 ? 1 : t;
    if (this.lut) {
      const L = this.lut, x = u * 255, i = Math.min(254, Math.floor(x)), f = x - i, a = i * 3, b = a + 3;
      out[0] = (L[a] + (L[b] - L[a]) * f) / 255;
      out[1] = (L[a + 1] + (L[b + 1] - L[a + 1]) * f) / 255;
      out[2] = (L[a + 2] + (L[b + 2] - L[a + 2]) * f) / 255;
      return out;
    }
    if (u <= s[0].t) { out[0] = s[0].color[0]; out[1] = s[0].color[1]; out[2] = s[0].color[2]; return out; }
    const last = s[s.length - 1];
    if (u >= last.t) { out[0] = last.color[0]; out[1] = last.color[1]; out[2] = last.color[2]; return out; }
    for (let i = 0; i < s.length - 1; i++) {
      const a = s[i], b = s[i + 1];
      if (u >= a.t && u <= b.t) {
        const f = b.t - a.t < 1e-9 ? 0 : (u - a.t) / (b.t - a.t);
        out[0] = a.color[0] + (b.color[0] - a.color[0]) * f;
        out[1] = a.color[1] + (b.color[1] - a.color[1]) * f;
        out[2] = a.color[2] + (b.color[2] - a.color[2]) * f;
        return out;
      }
    }
    out[0] = last.color[0]; out[1] = last.color[1]; out[2] = last.color[2];
    return out;
  }

  toJSON() { return this.stops.map((s) => ({ t: s.t, color: rgbToHex(s.color) })); }

  cssString() {
    if (this.lut) {
      const c = [0, 0, 0], parts = [];
      for (let i = 0; i <= 64; i++) { this.sample(i / 64, c); parts.push(`${rgbToHex(c)} ${(i / 64 * 100).toFixed(1)}%`); }
      return parts.join(', ');
    }
    return this.stops.map((s) => `${rgbToHex(s.color)} ${(s.t * 100).toFixed(1)}%`).join(', ');
  }
}
