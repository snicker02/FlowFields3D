// looks.js — changed copies (Evolve, More like this, the mutation grid) and brand-new pictures (Surprise me).
// Both take and return whole states and know nothing of the page.
// MIT License, Copyright (c) 2026 Brad Stefanov (snicker02)

import { FIELD_BY_ID } from './fields.js';
import { GRADIENT_PRESETS } from './palette.js';

const R = Math.random, rand = (a, b) => a + (b - a) * R(), chance = (p) => R() < p, any = (a) => a[Math.floor(R() * a.length)], int = (a, b) => Math.floor(rand(a, b + 1));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), g = () => R() + R() + R() - 1.5;   // roughly -1.5 .. 1.5, mostly small
const clone = (o) => JSON.parse(JSON.stringify(o));
const isSeed = (id) => /seed$/i.test(id);

function useGradient(s, name) {
  const cols = GRADIENT_PRESETS[name];
  s.color.preset = name; s.color.iris = ''; s.color.irisName = '';
  s.color.gradient = cols.map((c, i) => ({ t: i / (cols.length - 1), color: c }));
}

/** Move a field's own settings by about k of a fifth of their range */
function nudgeParams(field, params, k) {
  for (const p of field.params) {
    if (p.choice) { if (chance(0.15 * k)) params[p.id] = int(0, p.options.length - 1); continue; }
    if (isSeed(p.id)) { if (chance(0.4 * k)) params[p.id] = int(1, 999); continue; }
    if (!chance(0.7)) continue;
    let v = params[p.id] + g() * (p.max - p.min) * 0.16 * k;
    if (p.step >= 1) { v = Math.round(v); if (v === params[p.id] && chance(0.4)) v += chance(0.5) ? 1 : -1; }
    params[p.id] = +clamp(v, Math.min(p.min, params[p.id]), Math.max(p.max, params[p.id])).toFixed(5);
  }
}

/** A copy of state s0 changed by about k (0.1 a touch, 1 a lot) */
export function breed(s0, k) {
  const s = clone(s0), f = s.field, G = s.geom, C = s.color, L = s.look;
  nudgeParams(FIELD_BY_ID[f.fieldA], f.paramsA, k);
  if (f.blend > 0) { nudgeParams(FIELD_BY_ID[f.fieldB], f.paramsB, k); if (chance(0.5)) f.blend = +clamp(f.blend + g() * 0.3 * k, 0.05, 0.9).toFixed(3); }
  if (chance(0.75)) f.noiseSeed = int(1, 9999);
  if (chance(0.6)) s.trace.seed = int(1, 1e8);
  if (chance(0.22 * k)) f.symmetry = f.symmetry && chance(0.5) ? 0 : int(1, 8);
  if (chance(0.35 * k)) f.warp = f.warp && chance(0.4) ? 0 : +rand(0.03, 0.3).toFixed(3);
  if (chance(0.3 * k)) f.swirl = +clamp(f.swirl + g() * 0.6 * k, -1, 1).toFixed(3);
  if (f.fractal.mode) { if (chance(0.6)) f.fractal.scale = +clamp(f.fractal.scale + g() * 0.3 * k, 1, 1.8).toFixed(3); if (chance(0.5)) f.fractal.spin = +(f.fractal.spin + g() * 25 * k).toFixed(1); if (chance(0.5)) f.fractal.tumble = +(f.fractal.tumble + g() * 25 * k).toFixed(1); }
  if (chance(0.6)) G.twist = +clamp(G.twist + g() * 0.9 * k, -2.5, 2.5).toFixed(3);
  if (chance(0.5)) G.width = +clamp(G.width * Math.exp(g() * 0.4 * k), 0.003, 0.03).toFixed(4);
  if (chance(0.15 * k)) G.widthMode = int(0, 5);
  if (chance(0.3 * k)) C.colorMode = int(0, 8);
  if (chance(0.2 * k)) C.colorCycles = int(1, 3);
  if (chance(0.3 * k)) useGradient(s, any(Object.keys(GRADIENT_PRESETS)));
  else if (chance(0.1 * k)) C.colorReverse = !C.colorReverse;
  if (chance(0.3)) { const l = L.lightDir.map((v) => v + g() * 0.4 * k), n = Math.hypot(...l) || 1; L.lightDir = l.map((v) => +(v / n).toFixed(3)); }
  return s;
}

// The fields that fill a picture by themselves, and how each likes to be traced
const EVEN = { even: true, dSepFrac: 0.042, maxCurves: 1000, seedCount: 1200, stepFrac: 0.009, maxSteps: 460, seedMode: 0, seedRadiusFrac: 0.85, bidirectional: true };
const ORBIT = { even: false, seedMode: 6, seedCount: 240, maxCurves: 240, stepFrac: 0.004, maxSteps: 900, bidirectional: false, seedRadiusFrac: 0.4 };
const RINGS = { even: false, seedMode: 1, seedCount: 320, maxCurves: 320, seedRadiusFrac: 0.75, stepFrac: 0.007, maxSteps: 850, bidirectional: false, boundsFrac: 3 };
const PLAN = {
  curl: EVEN, curlshell: EVEN, abc: EVEN, taylorgreen: EVEN, dipole: EVEN, gravity: EVEN, tpms: { ...EVEN, seedMode: 2, stepFrac: 0.008 }, harmonic: { ...EVEN, seedMode: 1, seedRadiusFrac: 0.8 }, inversive: { ...EVEN, dSepFrac: 0.036, stepFrac: 0.007 }, kraichnan: EVEN,
  doublegyre: EVEN, surface: { ...EVEN, dSepFrac: 0.03, seedMode: 2, seedRadiusFrac: 0.95, stepFrac: 0.01 }, hopf: RINGS, tokamak: RINGS, filament: { ...RINGS, seedMode: 0, maxSteps: 420, seedCount: 500, maxCurves: 500 },
  lorenz: { ...ORBIT, maxSteps: 1900, seedCount: 140, maxCurves: 140 }, thomas: { ...ORBIT, seedMode: 2, seedCount: 500, maxCurves: 500, seedRadiusFrac: 0.9 }, aizawa: ORBIT, halvorsen: { ...ORBIT, maxSteps: 1600, seedCount: 160, maxCurves: 160 }, dadras: ORBIT, chenlee: ORBIT, sprott: ORBIT, fourwing: ORBIT,
};
const FAVOURITES = ['curl', 'curl', 'curlshell', 'abc', 'dipole', 'gravity', 'tpms', 'harmonic', 'harmonic', 'inversive', 'kraichnan', 'surface', 'hopf', 'tokamak', 'filament', 'lorenz', 'thomas', 'aizawa', 'halvorsen', 'dadras', 'fourwing', 'taylorgreen'];
const BACKS = [['#0d1017', '#04050a'], ['#0b1a20', '#02070b'], ['#1a1020', '#07030a'], ['#201510', '#080403'], ['#10131f', '#020308'], ['#26313d', '#0c1116'], ['#f3efe6', '#ddd6c6']];

/** A brand-new state, from the defaults given. withImage: a loaded image goes on steering it */
export function surprise(base, withImage) {
  const s = clone(base), f = s.field, G = s.geom, C = s.color, L = s.look, id = any(FAVOURITES), field = FIELD_BY_ID[id];
  f.fieldA = id; f.domain = field.domain; f.paramsA = {}; for (const p of field.params) f.paramsA[p.id] = p.def;
  nudgeParams(field, f.paramsA, 0.9); for (const p of field.params) if (isSeed(p.id)) f.paramsA[p.id] = int(1, 999);
  f.noiseSeed = int(1, 9999); Object.assign(s.trace, PLAN[id] || EVEN, { seed: int(1, 1e8) });
  const orbit = field.group === 'Attractor';
  if (!orbit) {
    if (chance(0.4)) f.symmetry = int(1, 8);
    if (chance(0.25)) f.warp = +rand(0.05, 0.25).toFixed(3);
    if (chance(0.25) && s.trace.even) { f.fieldB = any(['curl', 'abc', 'shear', 'harmonic']); f.paramsB = {}; for (const p of FIELD_BY_ID[f.fieldB].params) f.paramsB[p.id] = p.def; f.blend = +rand(0.2, 0.5).toFixed(2); f.blendMode = any([0, 1]); }
    if (chance(0.16) && s.trace.even) Object.assign(f.fractal, { mode: any([1, 2, 3, 4]), iterations: 3, scale: +rand(1.15, 1.4).toFixed(3), spin: chance(0.5) ? 0 : int(-20, 20), tumble: chance(0.5) ? 0 : int(-20, 20) });
  }
  useGradient(s, any(Object.keys(GRADIENT_PRESETS))); C.colorMode = any([0, 0, 2, 3, 4, 5, 6, 6, 7]); C.colorCycles = any([1, 1, 1, 2, 3]);
  const style = any(orbit || !s.trace.even ? ['tube', 'tube', 'tape', 'glow'] : ['ribbon', 'ribbon', 'ribbon', 'tube', 'box', 'glow']);
  const paper = style !== 'glow' && chance(0.14), bg = paper ? BACKS[6] : BACKS[int(0, 5)]; L.bgTop = bg[0]; L.bgBottom = bg[1];
  if (style === 'ribbon') Object.assign(G, { geomMode: 0, width: +rand(0.009, 0.018).toFixed(4), widthMode: any([1, 1, 2, 3]), twist: +rand(-1.6, 1.6).toFixed(2) });
  if (style === 'tape') Object.assign(G, { geomMode: 1, sides: 4, aspect: 0.18, width: 0.007, widthMode: 0, twist: +rand(0, 2).toFixed(2) });
  if (style === 'tube') Object.assign(G, { geomMode: 1, sides: 6, aspect: 1, width: +rand(0.006, 0.011).toFixed(4), widthMode: any([0, 1, 3]), twist: 0 });
  if (style === 'box') Object.assign(G, { geomMode: 3, aspect: 1, width: +rand(0.007, 0.011).toFixed(4), widthMode: 0, twist: chance(0.5) ? 0 : +rand(0, 2).toFixed(2) });
  if (style === 'glow') { Object.assign(G, { geomMode: 0, width: +rand(0.006, 0.01).toFixed(4), widthMode: 1, twist: 0.5 }); Object.assign(L, { renderMode: 1, opacity: 0.45, exposure: 1.2 }); }
  Object.assign(L, { specular: +rand(0.35, 0.6).toFixed(2), rim: paper ? 0.1 : +rand(0.3, 0.5).toFixed(2), fogDensity: paper ? 0.05 : +rand(0.1, 0.22).toFixed(2), vignette: paper ? 0.15 : 0.55, material: style !== 'glow' && chance(0.15) ? any([1, 2]) : 0 });
  if (style !== 'glow' && chance(0.2)) Object.assign(L, { texMode: int(1, 7), texAmount: 0.4 });
  s.camera = { ...s.camera, yaw: +rand(-3.1, 3.1).toFixed(3), pitch: +rand(-0.1, 0.55).toFixed(3) };
  if (withImage) f.image = clone(withImage);
  return s;
}
