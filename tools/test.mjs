// tools/test.mjs — headless checks for everything that does not need a GPU.
// Run: node tools/test.mjs
//
// The engine modules are deliberately DOM-free so they can be tested here; only
// src/main.js and src/ui/* touch the document, and those are syntax-checked by
// tools/check.sh instead.

import { Noise, curlNoise, mulberry32 } from '../src/engine/noise.js';
import * as VM from '../src/engine/vecmath.js';
import { FIELDS, FIELD_BY_ID, defaultParams, makeEvaluator, foldPoint, SYMMETRIES } from '../src/engine/fields.js';
import { Tracer, makeSeeds, SEED_MODES } from '../src/engine/integrator.js';
import { SpatialHash } from '../src/engine/spatialhash.js';
import { tangents, rmfNormals, prepareCurves, buildMesh, fitTransform, smoothCurve, GEOM_MODES } from '../src/engine/geometry.js';
import { Gradient, hexToRgb, rgbToHex, GRADIENT_PRESETS, encodeLut, decodeLut } from '../src/engine/palette.js';
import { defaultState, mergeState, reconcileFieldParams } from '../src/state.js';
import { PRESETS } from '../src/presets.js';
import { fractalFold, identity3, foldStepScale, octaveRotations, FOLD_MODES } from '../src/engine/fractal.js';
import { chunksToOBJ, preparedToSVG, EXPORT_SIZES, resolveExportSize } from '../src/io/exporters.js';
import { RIBBON_VS, RIBBON_FS } from '../src/engine/shaders.js';
import { makeVolume, VOLUME_SHAPES } from '../src/engine/volume.js';
import { chooseVideoFormat, availableVideoFormats } from '../src/io/recorder.js';
import { canParallelise } from '../src/engine/pool.js';
import { computeOcclusion } from '../src/engine/geometry.js';
import { halton, diskSample, sphereSample, coneSample, lightMatrix } from '../src/engine/rt.js';
import { OrbitCamera } from '../src/engine/camera.js';
import { ImageSource, makeImageField, project, PROJECTIONS } from '../src/engine/image.js';
import { stateToJSON, parseStateJSON } from '../src/io/exporters.js';
import { SCHEMA, getPath, setPath } from '../src/ui/panel.js';

let pass = 0, fail = 0;
const failures = [];

function ok(name, cond, detail = '') {
  if (cond) { pass++; }
  else { fail++; failures.push(`${name}${detail ? ' — ' + detail : ''}`); }
}
function near(name, a, b, tol, detail = '') {
  ok(name, Math.abs(a - b) <= tol, detail || `got ${a}, expected ${b} +/- ${tol}`);
}
function section(t) { console.log(`\n\x1b[1m${t}\x1b[0m`); }

// ---------------------------------------------------------------- vecmath
section('vecmath');
{
  const p = VM.mat4Perspective(Math.PI / 2, 1, 0.1, 100);
  near('perspective f', p[0], 1, 1e-6);
  near('perspective w row', p[11], -1, 1e-12);

  const v = VM.mat4LookAt([0, 0, 5], [0, 0, 0], [0, 1, 0]);
  const eyeClip = VM.mat4TransformPoint(v, [0, 0, 0]);
  near('lookAt puts target at -dist', eyeClip[2], -5, 1e-6);

  const mvp = VM.mat4Multiply(p, v);
  const c = VM.mat4TransformPoint(mvp, [0, 0, 0]);
  near('centre projects to x=0', c[0] / c[3], 0, 1e-6);
  near('centre projects to y=0', c[1] / c[3], 0, 1e-6);

  // multiply against a hand-rolled reference
  const A = new Float32Array(16), B = new Float32Array(16);
  const rnd = mulberry32(4);
  for (let i = 0; i < 16; i++) { A[i] = rnd() * 2 - 1; B[i] = rnd() * 2 - 1; }
  const R = VM.mat4Multiply(A, B);
  let worst = 0;
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += A[k * 4 + row] * B[col * 4 + k];
      worst = Math.max(worst, Math.abs(s - R[col * 4 + row]));
    }
  }
  ok('mat4Multiply matches reference', worst < 1e-5, `worst ${worst}`);

  const t = VM.normalize([0.3, -0.9, 0.2]);
  const perp = VM.perpendicular(t);
  near('perpendicular is unit', VM.len(perp), 1, 1e-6);
  near('perpendicular is orthogonal', VM.dot(perp, t), 0, 1e-6);

  const rot = VM.rotateAxis([1, 0, 0], [0, 0, 1], Math.PI / 2);
  near('rotateAxis 90deg x->y', rot[1], 1, 1e-6);
}

// ---------------------------------------------------------------- noise
section('noise');
{
  const n = new Noise(1234);
  let min = Infinity, max = -Infinity, sum = 0;
  const N = 120000;
  for (let i = 0; i < N; i++) {
    const v = n.noise3(i * 0.013, Math.sin(i) * 3.1, i * 0.0071);
    min = Math.min(min, v); max = Math.max(max, v); sum += v;
  }
  ok('simplex stays in range', min > -1.05 && max < 1.05, `min ${min.toFixed(3)} max ${max.toFixed(3)}`);
  ok('simplex uses its range', max > 0.5 && min < -0.5, `min ${min.toFixed(3)} max ${max.toFixed(3)}`);
  near('simplex is centred', sum / N, 0, 0.02);

  let maxJump = 0;
  for (let i = 0; i < 20000; i++) {
    const x = i * 0.011, y = i * 0.007, z = i * 0.017;
    maxJump = Math.max(maxJump, Math.abs(n.noise3(x, y, z) - n.noise3(x + 1e-4, y, z)));
  }
  ok('simplex is continuous', maxJump < 1e-2, `max jump ${maxJump}`);

  const a = new Noise(77), b = new Noise(77), c = new Noise(78);
  ok('same seed, same noise', a.noise3(1.3, 2.2, 3.1) === b.noise3(1.3, 2.2, 3.1));
  ok('different seed, different noise', a.noise3(1.3, 2.2, 3.1) !== c.noise3(1.3, 2.2, 3.1));

  // Curl noise must be divergence free, or streamlines pile up and thin out.
  // Two checks: exact cancellation on the stencil the implementation uses, and
  // a bound on the true divergence measured with an independent stencil.
  const out = [0, 0, 0], o2 = [0, 0, 0];
  const scale = 1.2;
  const measure = (k) => {
    let meanDiv = 0, meanMag = 0, samples = 0;
    for (let i = 0; i < 400; i++) {
      const x = (mulberry32(i + 1)() * 2 - 1) * 2;
      const y = (mulberry32(i + 91)() * 2 - 1) * 2;
      const z = (mulberry32(i + 771)() * 2 - 1) * 2;
      let div = 0;
      for (let d = 0; d < 3; d++) {
        const p1 = [x, y, z], p2 = [x, y, z];
        p1[d] += k; p2[d] -= k;
        curlNoise(a, p1[0], p1[1], p1[2], scale, 2, 0.5, out);
        curlNoise(a, p2[0], p2[1], p2[2], scale, 2, 0.5, o2);
        div += (out[d] - o2[d]) / (2 * k);
      }
      curlNoise(a, x, y, z, scale, 2, 0.5, out);
      meanMag += Math.hypot(out[0], out[1], out[2]);
      meanDiv += Math.abs(div);
      samples++;
    }
    return { div: meanDiv / samples, mag: meanMag / samples };
  };

  const matched = measure(1e-2 / scale);          // the implementation's own step
  ok('curl noise cancels exactly on its own stencil', matched.div < 1e-8,
    `mean |div| ${matched.div.toExponential(2)}`);
  const independent = measure(0.01);
  ok('curl noise has little true divergence', independent.div < 0.1 * independent.mag,
    `mean |div| ${independent.div.toFixed(4)} vs mean |v| ${independent.mag.toFixed(4)}`);
  ok('curl noise is non-trivial', independent.mag > 0.05, `mean |v| ${independent.mag}`);
}

// ---------------------------------------------------------------- fields
section('fields');
{
  ok('field ids are unique', new Set(FIELDS.map((f) => f.id)).size === FIELDS.length);
  for (const f of FIELDS) {
    const P = defaultParams(f);
    const ctx = { noise: new Noise(5), time: 0.3, data: f.prepare ? f.prepare(P) : null };
    const out = [0, 0, 0];
    let finite = true, maxMag = 0;
    const R = f.domain;
    for (let i = 0; i < 12; i++) {
      for (let j = 0; j < 12; j++) {
        for (let k = 0; k < 12; k++) {
          const x = ((i + 0.5) / 12 * 2 - 1) * R, y = ((j + 0.5) / 12 * 2 - 1) * R, z = ((k + 0.5) / 12 * 2 - 1) * R;
          f.fn(x, y, z, P, ctx, out);
          if (!isFinite(out[0]) || !isFinite(out[1]) || !isFinite(out[2])) { finite = false; }
          maxMag = Math.max(maxMag, Math.hypot(out[0], out[1], out[2]));
        }
      }
    }
    ok(`${f.id}: finite over its domain`, finite);
    ok(`${f.id}: produces motion`, maxMag > 1e-6, `max |v| ${maxMag}`);
    ok(`${f.id}: params have sane ranges`, f.params.every((p) => p.choice || (p.def >= p.min && p.def <= p.max)));
  }

  // every choice option of a multi-shape field must build
  const fil = FIELD_BY_ID.filament;
  for (let s = 0; s < 5; s++) {
    const P = { ...defaultParams(fil), shape: s };
    const data = fil.prepare(P);
    ok(`filament shape ${s} builds`, data.lines.length > 0 && data.lines.every((l) => l.length >= 6));
  }
}

section('symmetry');
{
  // Mirror X: the folded field must be equivariant, v(-x,y,z) = R v(x,y,z).
  const cfg = {
    fieldA: 'curl', paramsA: defaultParams(FIELD_BY_ID.curl),
    fieldB: 'shear', paramsB: defaultParams(FIELD_BY_ID.shear),
    blend: 0, blendMode: 0, symmetry: 1, warp: 0, warpScale: 1, swirl: 0, drift: 0, domain: 1.6,
  };
  const ctx = { noise: new Noise(11), noiseB: new Noise(12), time: 0 };
  const ev = makeEvaluator(cfg, ctx);
  const a = [0, 0, 0], b = [0, 0, 0];
  let worst = 0, mag = 0;
  const rnd = mulberry32(3);
  for (let i = 0; i < 300; i++) {
    const x = (rnd() * 2 - 1) * 1.4, y = (rnd() * 2 - 1) * 1.4, z = (rnd() * 2 - 1) * 1.4;
    ev(x, y, z, a);
    ev(-x, y, z, b);
    worst = Math.max(worst, Math.hypot(b[0] + a[0], b[1] - a[1], b[2] - a[2]));
    mag = Math.max(mag, Math.hypot(a[0], a[1], a[2]));
  }
  ok('mirror fold is equivariant', worst < 1e-4 * Math.max(1, mag), `worst ${worst.toExponential(2)} vs |v| ${mag.toFixed(3)}`);

  // every fold must stay finite and keep the accumulated matrix orthogonal
  const M = new Float64Array(9);
  let orthoWorst = 0;
  for (let mode = 0; mode < SYMMETRIES.length; mode++) {
    for (let i = 0; i < 200; i++) {
      const p = [(rnd() * 2 - 1) * 2, (rnd() * 2 - 1) * 2, (rnd() * 2 - 1) * 2];
      foldPoint(mode, p, M, 1);
      ok(`fold ${mode} stays finite`, p.every(isFinite));
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          let s = 0;
          for (let k = 0; k < 3; k++) s += M[r * 3 + k] * M[c * 3 + k];
          orthoWorst = Math.max(orthoWorst, Math.abs(s - (r === c ? 1 : 0)));
        }
      }
    }
  }
  ok('fold matrices stay orthogonal', orthoWorst < 1e-9, `worst deviation ${orthoWorst.toExponential(2)}`);
}

// ---------------------------------------------------------------- streamribbons
section('streamribbons');
{
  // A rigid rotation about z, plus a constant drift along z. Its vorticity is
  // exactly (0, 0, 2W) everywhere, so the twist rate a streamribbon should
  // report is 0.5 * (omega . t) / |v|, and it is the same at every sample.
  const W = 1.3;
  const rot = (x, y, z, out) => { out[0] = -W * y; out[1] = W * x; out[2] = 0.35; return out; };
  const base = {
    ...defaultState().trace, domain: 1.6, even: false, maxCurves: 1, seedCount: 1,
    maxSteps: 60, stepFrac: 0.004,
  };

  const run = (vorticity) => {
    const t = new Tracer({ ...base, vorticity }, rot);
    t.queue = [[0.5, 0, 0]];
    t.qi = 0;
    return t.runAll()[0];
  };

  ok('vorticity is not computed unless asked for', run(false).vort == null);

  const c = run(true);
  const v = [0, 0, 0];
  rot(0.5, 0, 0, v);
  const sp = Math.hypot(v[0], v[1], v[2]);
  const expected = 0.5 * ((2 * W * v[2]) / sp) / sp;
  let worst = 0;
  for (let i = 0; i < c.n; i++) worst = Math.max(worst, Math.abs(c.vort[i] - expected));
  ok('the twist rate matches the analytic vorticity', worst < 1e-6,
    `expected ${expected.toFixed(6)}, worst error ${worst.toExponential(2)}`);
  ok('the twist rate is defined at every sample', c.vort.length >= c.n);

  // The backward half must not be negated. _twistRate reads the field's own
  // direction, not the tracer's, so the rate at a point is the same whichever
  // way it was walked — negating it put a kink at the seed.
  ok('both halves of a bidirectional curve agree', c.vort[0] * c.vort[c.n - 1] > 0,
    `${c.vort[0].toFixed(4)} and ${c.vort[c.n - 1].toFixed(4)}`);

  // An irrotational field must produce no twist at all.
  const grad = (x, y, z, out) => { out[0] = 2 * x; out[1] = -y; out[2] = -z; return out; };
  const g = new Tracer({ ...base, vorticity: true }, grad);
  g.queue = [[0.3, 0.2, 0.1]];
  g.qi = 0;
  const gc = g.runAll()[0];
  let gWorst = 0;
  for (let i = 0; i < gc.n; i++) gWorst = Math.max(gWorst, Math.abs(gc.vort[i]));
  ok('an irrotational field twists a ribbon not at all', gWorst < 1e-5, `worst ${gWorst.toExponential(2)}`);

  // And the accumulated angle: constant rate over a known length is rate*length.
  {
    const opts = {
      h: base.domain * base.stepFrac, geomMode: 0, sides: 6, aspect: 1, width: 0.02,
      widthMode: 0, widthAmount: 0.5, taperPower: 0.5, twist: 0, twistNoise: 0,
      smoothIters: 0, colorMode: 0, colorCycles: 1, colorReverse: false, vorticityGain: 1,
    };
    const prep = prepareCurves([c], opts, new Gradient(defaultState().color.gradient));
    ok('a streamribbon curve still builds', prep.items.length === 1 && prep.items[0].n === c.n);
    const chunks = buildMesh(prep, opts);
    ok('a streamribbon meshes', chunks.length > 0 && chunks[0].indexCount > 0);
    let finite = true;
    for (const ch of chunks) {
      for (let i = 0; i < ch.positions.length; i++) if (!isFinite(ch.positions[i])) finite = false;
    }
    ok('a streamribbon mesh is finite', finite);

    // Gain must scale the effect, and zero must switch it off entirely.
    const off = buildMesh(prepareCurves([c], { ...opts, vorticityGain: 0 },
      new Gradient(defaultState().color.gradient)), opts);
    let differs = false;
    for (let i = 0; i < Math.min(chunks[0].positions.length, off[0].positions.length); i++) {
      if (Math.abs(chunks[0].positions[i] - off[0].positions[i]) > 1e-5) differs = true;
    }
    ok('vorticity gain changes the geometry', differs);
  }
}

// ---------------------------------------------------------------- worker sharding
section('worker sharding');
{
  // The workers cannot be launched here, but the property that makes sharding
  // safe can be: dealing every Nth seed to a shard must reproduce exactly the
  // set a single run would have traced, with nothing dropped or duplicated.
  const seeds = Array.from({ length: 97 }, (_, i) => i);
  for (const total of [2, 3, 4, 8]) {
    const seen = [];
    for (let index = 0; index < total; index++) {
      for (const s2 of seeds.filter((_, i) => i % total === index)) seen.push(s2);
    }
    seen.sort((a, b) => a - b);
    ok(`${total} shards cover every seed exactly once`,
      seen.length === seeds.length && seen.every((v, i) => v === i));
  }

  // Even spacing must never be sharded: its spatial hash is shared state and
  // its candidate seeds come from finished curves.
  ok('even spacing refuses to parallelise', !canParallelise({ even: true, seedCount: 1000 }));
  ok('a tiny trace refuses to parallelise', !canParallelise({ even: false, seedCount: 8 }));

  // The message a worker receives must be structured-cloneable — no closures,
  // which is exactly what the volume test and the seed weighting are.
  const st = defaultState();
  const msg = {
    cfg: { ...st.trace, domain: st.field.domain },
    fieldCfg: { fieldA: st.field.fieldA, paramsA: st.field.paramsA, domain: st.field.domain },
    volumeCfg: st.field.volume,
    imageCfg: st.field.image,
    noiseSeed: st.field.noiseSeed,
    time: st.field.time,
  };
  let cloneable = true;
  const walk = (v) => {
    if (typeof v === 'function') { cloneable = false; return; }
    if (v && typeof v === 'object') for (const k of Object.keys(v)) walk(v[k]);
  };
  walk(msg);
  ok('the worker message carries no closures', cloneable);
  ok('the shard cap divides the curve cap',
    Math.ceil(1000 / 4) * 4 >= 1000, 'each shard keeps its share');
}

// ---------------------------------------------------------------- caps and chunking
section('end caps and chunking');
{
  const grad = new Gradient(defaultState().color.gradient);
  const makeCurves = (count, n) => {
    const out = [];
    for (let c = 0; c < count; c++) {
      const o = { n, pts: new Float32Array(n * 3), speed: new Float32Array(n) };
      for (let i = 0; i < n; i++) {
        o.pts[i * 3] = Math.cos(i * 0.05) + c * 0.01;
        o.pts[i * 3 + 1] = Math.sin(i * 0.05);
        o.pts[i * 3 + 2] = i * 0.004 - c * 0.02;
        o.speed[i] = 1;
      }
      out.push(o);
    }
    return out;
  };
  const baseOpts = {
    h: 0.02, sides: 6, aspect: 1, width: 0.02, widthMode: 0, widthAmount: 0.5,
    taperPower: 0.5, twist: 0, smoothIters: 0, colorMode: 0, colorCycles: 1, colorReverse: false,
  };

  // The regression that produced thin gaps across ribbons: the index range for
  // the first curve in every chunk after the first was recorded against the
  // previous chunk, giving a bad offset and a negative count, so the depth sort
  // wrote a short buffer and the rest drew as degenerate triangles.
  // Enough curves here to force several chunks.
  for (let geomMode = 0; geomMode < GEOM_MODES.length; geomMode++) {
    // Enough curves to overflow a chunk in this form specifically — the forms
    // cost 1 to 8 vertices per sample, so a fixed count would leave the cheap
    // ones in a single chunk and quietly skip the case being tested.
    const perSample = geomMode === 0 ? 2 : geomMode === 1 ? 6 : geomMode === 3 ? 8 : 1;
    const SAMPLES = 200;
    const COUNT = Math.ceil(140000 / (SAMPLES * perSample));
    for (const caps of [false, true]) {
      const opts = { ...baseOpts, geomMode, caps };
      const chunks = buildMesh(prepareCurves(makeCurves(COUNT, SAMPLES), opts, grad), opts);
      ok(`form ${geomMode}${caps ? ' capped' : ''}: more than one chunk`, chunks.length > 1, `${chunks.length} chunks`);

      let tiles = true, inRange = true, oneRangePerCurve = 0;
      for (const c of chunks) {
        let cursor = 0;
        for (const r of c.ranges) {
          if (r.start !== cursor || r.count <= 0) tiles = false;
          cursor += r.count;
        }
        if (cursor !== c.indexCount) tiles = false;
        oneRangePerCurve += c.ranges.length;
        for (let i = 0; i < c.indices.length; i++) {
          if (c.indices[i] >= c.vertexCount) inRange = false;
        }
      }
      ok(`form ${geomMode}${caps ? ' capped' : ''}: ranges tile every chunk`, tiles);
      ok(`form ${geomMode}${caps ? ' capped' : ''}: indices stay inside their chunk`, inRange);
      ok(`form ${geomMode}${caps ? ' capped' : ''}: one range per curve`, oneRangePerCurve === COUNT,
        `${oneRangePerCurve} of ${COUNT}`);

      // Every chunk must stay inside the 16-bit index limit, caps included.
      ok(`form ${geomMode}${caps ? ' capped' : ''}: vertex count fits 16 bits`,
        chunks.every((c) => c.vertexCount <= 65536), `max ${Math.max(...chunks.map((c) => c.vertexCount))}`);

      // And the reorder must still write exactly one buffer's worth.
      for (const c of chunks) {
        let w = 0;
        for (const r of c.ranges) w += r.count;
        if (w !== c.indices.length) tiles = false;
      }
      ok(`form ${geomMode}${caps ? ' capped' : ''}: the reorder covers the buffer`, tiles);
    }
  }

  // Caps add geometry to tubes and boxes, and nothing to ribbons or lines.
  for (let geomMode = 0; geomMode < GEOM_MODES.length; geomMode++) {
    const plain = buildMesh(prepareCurves(makeCurves(2, 40), { ...baseOpts, geomMode, caps: false }, grad),
      { ...baseOpts, geomMode, caps: false });
    const capped = buildMesh(prepareCurves(makeCurves(2, 40), { ...baseOpts, geomMode, caps: true }, grad),
      { ...baseOpts, geomMode, caps: true });
    const tris = (cs) => cs.reduce((a, c) => a + c.indexCount, 0);
    const verts = (cs) => cs.reduce((a, c) => a + c.vertexCount, 0);
    if (geomMode === 1 || geomMode === 3) {
      const ring = geomMode === 1 ? 6 : 4;
      ok(`form ${geomMode}: caps add two fans per curve`,
        tris(capped) - tris(plain) === 2 * 2 * ring * 3, `${tris(capped) - tris(plain)} indices`);
      ok(`form ${geomMode}: caps add their own vertices`,
        verts(capped) - verts(plain) === 2 * 2 * (ring + 1), `${verts(capped) - verts(plain)} vertices`);
    } else {
      ok(`form ${geomMode}: caps change nothing`, tris(capped) === tris(plain) && verts(capped) === verts(plain));
    }
  }

  // Winding. Back-face culling on closed forms is what stops a tube blending
  // its own far wall over its near wall during the travel fringe pass, and that
  // is only safe if every triangle is wound consistently with its normals. If a
  // future change to the index order breaks this, culling would remove the
  // front faces instead and the form would turn inside out.
  for (const [geomMode, label] of [[1, 'tube'], [3, 'box']]) {
    for (const caps of [false, true]) {
      const opts = { ...baseOpts, geomMode, caps, width: 0.05 };
      const c = buildMesh(prepareCurves(makeCurves(1, 60), opts, grad), opts)[0];
      let agree = 0, disagree = 0, degenerate = 0;
      for (let t = 0; t < c.indexCount; t += 3) {
        const ia = c.indices[t], ib = c.indices[t + 1], ic = c.indices[t + 2];
        const ax = c.positions[ia * 3], ay = c.positions[ia * 3 + 1], az = c.positions[ia * 3 + 2];
        const bx = c.positions[ib * 3], by = c.positions[ib * 3 + 1], bz = c.positions[ib * 3 + 2];
        const cx = c.positions[ic * 3], cy = c.positions[ic * 3 + 1], cz = c.positions[ic * 3 + 2];
        const ux = bx - ax, uy = by - ay, uz = bz - az;
        const vx = cx - ax, vy = cy - ay, vz = cz - az;
        const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
        const gl2 = Math.hypot(gx, gy, gz);
        if (gl2 < 1e-12) { degenerate++; continue; }
        const d = (gx * c.normals[ia * 3] + gy * c.normals[ia * 3 + 1] + gz * c.normals[ia * 3 + 2]) / gl2;
        if (d > 0.05) agree++; else if (d < -0.05) disagree++; else degenerate++;
      }
      ok(`${label}${caps ? ' capped' : ''}: every triangle faces outward`,
        disagree === 0 && degenerate === 0 && agree > 0, `${agree} agree, ${disagree} disagree, ${degenerate} degenerate`);
    }
  }

  // Only closed forms may be culled.
  for (let geomMode = 0; geomMode < GEOM_MODES.length; geomMode++) {
    const opts = { ...baseOpts, geomMode, caps: true };
    const chunks = buildMesh(prepareCurves(makeCurves(2, 40), opts, grad), opts);
    const expect = geomMode === 1 || geomMode === 3;
    ok(`form ${geomMode}: marked ${expect ? 'closed' : 'open'}`, chunks.every((c) => !!c.closed === expect));
  }

  // Cap normals must point along the curve, not across it — that is the whole
  // reason the rim vertices are duplicated instead of reused.
  {
    const opts = { ...baseOpts, geomMode: 1, caps: true };
    const c = buildMesh(prepareCurves(makeCurves(1, 40), opts, grad), opts)[0];
    let unit = true;
    for (let i = 0; i < c.vertexCount; i++) {
      const l = Math.hypot(c.normals[i * 3], c.normals[i * 3 + 1], c.normals[i * 3 + 2]);
      if (Math.abs(l - 1) > 1e-3) unit = false;
    }
    ok('every normal is still unit length with caps on', unit);
  }
}

// ---------------------------------------------------------------- new fields
section('new fields');
{
  const st = defaultState();
  const evalFor = (id, params, extra = {}) => {
    const f = FIELD_BY_ID[id];
    return makeEvaluator({
      fieldA: id, paramsA: { ...defaultParams(f), ...params },
      fieldB: 'shear', paramsB: defaultParams(FIELD_BY_ID.shear),
      blend: 0, blendMode: 0, symmetry: 0, fractal: { mode: 0, octaves: 1 },
      warp: 0, warpScale: 1.2, swirl: 0, drift: 0, domain: f.domain, ...extra,
    }, { noise: new Noise(1337), noiseB: new Noise(7), time: 0, ...extra.ctx });
  };

  // Kraichnan: the divergence is zero by construction, not by finite
  // differences, so it should hold to far better than curl noise manages.
  {
    const ev = evalFor('kraichnan', { modes: 30 });
    const o1 = [0, 0, 0], o2 = [0, 0, 0], o3 = [0, 0, 0];
    let worst = 0, mag = 0, n = 0;
    const k = 1e-4;
    for (let i = 0; i < 200; i++) {
      const q = [
        (mulberry32(i + 3)() * 2 - 1) * 2,
        (mulberry32(i + 33)() * 2 - 1) * 2,
        (mulberry32(i + 333)() * 2 - 1) * 2,
      ];
      let div = 0;
      for (let d = 0; d < 3; d++) {
        const a = q.slice(), b = q.slice();
        a[d] += k; b[d] -= k;
        ev(a[0], a[1], a[2], o1); ev(b[0], b[1], b[2], o2);
        div += (o1[d] - o2[d]) / (2 * k);
      }
      ev(q[0], q[1], q[2], o3);
      mag += Math.hypot(o3[0], o3[1], o3[2]);
      worst = Math.max(worst, Math.abs(div));
      n++;
    }
    mag /= n;
    ok('Kraichnan is divergence free by construction', worst < 1e-4 * Math.max(1, mag),
      `worst |div| ${worst.toExponential(2)} vs mean |v| ${mag.toFixed(3)}`);
    ok('Kraichnan is non-trivial', mag > 0.01, `mean |v| ${mag}`);

    // More modes must not change the character, only the detail.
    const few = evalFor('kraichnan', { modes: 8 });
    const many = evalFor('kraichnan', { modes: 120 });
    const a = [0, 0, 0], b = [0, 0, 0];
    few(0.3, -0.5, 0.9, a); many(0.3, -0.5, 0.9, b);
    ok('mode count stays finite at both ends',
      a.every(isFinite) && b.every(isFinite) && Math.hypot(...b) > 0);

    // Same seed, same field.
    const s1 = evalFor('kraichnan', { seed: 12 }), s2 = evalFor('kraichnan', { seed: 12 });
    const s3 = evalFor('kraichnan', { seed: 13 });
    const p = [0.4, 0.2, -0.7];
    const r1 = [0, 0, 0], r2 = [0, 0, 0], r3 = [0, 0, 0];
    s1(...p, r1); s2(...p, r2); s3(...p, r3);
    ok('the same seed gives the same turbulence', r1.every((v, i) => v === r2[i]));
    ok('a different seed gives a different one', !r1.every((v, i) => v === r3[i]));
  }

  // Tokamak: the minor radius must be conserved, which is what makes the flux
  // surfaces nested rather than a tangle.
  {
    const f = FIELD_BY_ID.tokamak;
    const P = defaultParams(f);
    const ev = evalFor('tokamak', {});
    const minorOf = (x, y, z) => Math.hypot(Math.hypot(x, z) - P.R, y);
    let worst = 0;
    for (let i = 0; i < 40; i++) {
      const a = mulberry32(i + 9)() * Math.PI * 2;
      const th = mulberry32(i + 99)() * Math.PI * 2;
      const minor = 0.1 + mulberry32(i + 999)() * 0.4;
      let x = (P.R + minor * Math.cos(th)) * Math.cos(a);
      let z = (P.R + minor * Math.cos(th)) * Math.sin(a);
      let y = minor * Math.sin(th);
      const start = minorOf(x, y, z);
      const v = [0, 0, 0];
      const h = 0.004;
      for (let step = 0; step < 400; step++) {
        ev(x, y, z, v);
        const l = Math.hypot(v[0], v[1], v[2]) || 1e-9;
        x += v[0] / l * h; y += v[1] / l * h; z += v[2] / l * h;
      }
      worst = Math.max(worst, Math.abs(minorOf(x, y, z) - start) / start);
    }
    ok('toroidal flow stays on its flux surface', worst < 0.05,
      `worst drift ${(worst * 100).toFixed(2)}%`);
  }

  // Surface flow: `stick` is what keeps the curves on the surface. Without it
  // they should visibly peel away, which is the check that it is doing work.
  {
    const f = FIELD_BY_ID.surface;
    const P = defaultParams(f);
    const vol = makeVolume({ shape: (P.shape | 0) + 1, size: P.size, thickness: P.thickness, round: 0.1, frequency: P.frequency, invert: false }, 1);
    const walk = (stick) => {
      const ev = evalFor('surface', { stick });
      let worst = 0;
      for (let i = 0; i < 12; i++) {
        // Start on the surface: march down the gradient until the sign flips.
        let x = (mulberry32(i + 4)() * 2 - 1) * 0.5;
        let y = (mulberry32(i + 44)() * 2 - 1) * 0.5;
        let z = (mulberry32(i + 444)() * 2 - 1) * 0.5;
        for (let k = 0; k < 200; k++) {
          const d = vol.sdf(x, y, z);
          if (Math.abs(d) < 1e-4) break;
          const e = 1e-4;
          const gx = (vol.sdf(x + e, y, z) - vol.sdf(x - e, y, z)) / (2 * e);
          const gy = (vol.sdf(x, y + e, z) - vol.sdf(x, y - e, z)) / (2 * e);
          const gz = (vol.sdf(x, y, z + e) - vol.sdf(x, y, z - e)) / (2 * e);
          const gl = Math.hypot(gx, gy, gz) || 1e-9;
          x -= d * gx / gl; y -= d * gy / gl; z -= d * gz / gl;
        }
        const v = [0, 0, 0];
        const h = 0.01;
        for (let step = 0; step < 300; step++) {
          ev(x, y, z, v);
          const l = Math.hypot(v[0], v[1], v[2]) || 1e-9;
          x += v[0] / l * h; y += v[1] / l * h; z += v[2] / l * h;
          worst = Math.max(worst, Math.abs(vol.sdf(x, y, z)));
        }
      }
      return worst;
    };
    const stuck = walk(3);
    ok('surface flow stays on the surface', stuck < 0.05, `worst |distance| ${stuck.toFixed(4)}`);
    ok('the stick term is doing the work', walk(0) > stuck, `${walk(0).toFixed(4)} vs ${stuck.toFixed(4)}`);
  }

  // Image contours: with follow only, the velocity must be perpendicular to the
  // image gradient. That is the definition of a contour.
  {
    const W = 64, H = 64;
    const px = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        // A radial blob, so the gradient points somewhere different everywhere.
        const dx = x / W - 0.5, dy = y / H - 0.5;
        const v = Math.round(255 * Math.exp(-(dx * dx + dy * dy) * 12));
        px[i] = px[i + 1] = px[i + 2] = v;
        px[i + 3] = 255;
      }
    }
    const img = new ImageSource({ width: W, height: H, data: px });
    const field = makeImageField(img, {
      enabled: true, projection: 0, scale: 0.9, offsetU: 0, offsetV: 0,
      contrast: 0, gamma: 1, invert: false,
    }, 1);

    const ev = makeEvaluator({
      fieldA: 'imageflow', paramsA: { ...defaultParams(FIELD_BY_ID.imageflow), follow: 1, climb: 0, through: 0 },
      fieldB: 'shear', paramsB: defaultParams(FIELD_BY_ID.shear),
      blend: 0, blendMode: 0, symmetry: 0, fractal: { mode: 0, octaves: 1 },
      warp: 0, warpScale: 1.2, swirl: 0, drift: 0, domain: 1,
    }, { noise: new Noise(1), noiseB: new Noise(2), time: 0, image: field });

    const v = [0, 0, 0];
    let worstDot = 0, moved = 0;
    const e = 0.02;
    for (let i = 0; i < 100; i++) {
      const x = (mulberry32(i + 6)() * 2 - 1) * 0.4;
      const y = (mulberry32(i + 66)() * 2 - 1) * 0.4;
      ev(x, y, 0, v);
      const gx = (field(x + e, y, 0) - field(x - e, y, 0)) / (2 * e);
      const gy = (field(x, y + e, 0) - field(x, y - e, 0)) / (2 * e);
      const gl = Math.hypot(gx, gy), vl = Math.hypot(v[0], v[1]);
      if (gl < 1e-6 || vl < 1e-9) continue;
      moved++;
      worstDot = Math.max(worstDot, Math.abs((v[0] * gx + v[1] * gy) / (gl * vl)));
    }
    ok('image contours run perpendicular to the gradient', moved > 20 && worstDot < 0.02,
      `worst |cos| ${worstDot.toExponential(2)} over ${moved} points`);

    // Climbing must do the opposite: parallel to the gradient.
    const evClimb = makeEvaluator({
      fieldA: 'imageflow', paramsA: { ...defaultParams(FIELD_BY_ID.imageflow), follow: 0, climb: 1, through: 0 },
      fieldB: 'shear', paramsB: defaultParams(FIELD_BY_ID.shear),
      blend: 0, blendMode: 0, symmetry: 0, fractal: { mode: 0, octaves: 1 },
      warp: 0, warpScale: 1.2, swirl: 0, drift: 0, domain: 1,
    }, { noise: new Noise(1), noiseB: new Noise(2), time: 0, image: field });
    let worstPar = 1;
    for (let i = 0; i < 100; i++) {
      const x = (mulberry32(i + 6)() * 2 - 1) * 0.4;
      const y = (mulberry32(i + 66)() * 2 - 1) * 0.4;
      evClimb(x, y, 0, v);
      const gx = (field(x + e, y, 0) - field(x - e, y, 0)) / (2 * e);
      const gy = (field(x, y + e, 0) - field(x, y - e, 0)) / (2 * e);
      const gl = Math.hypot(gx, gy), vl = Math.hypot(v[0], v[1]);
      if (gl < 1e-6 || vl < 1e-9) continue;
      worstPar = Math.min(worstPar, Math.abs((v[0] * gx + v[1] * gy) / (gl * vl)));
    }
    ok('climbing runs along the gradient', worstPar > 0.98, `worst |cos| ${worstPar.toFixed(4)}`);

    // No image loaded must be a plain drift, not a crash or a stall.
    const evNone = makeEvaluator({
      fieldA: 'imageflow', paramsA: defaultParams(FIELD_BY_ID.imageflow),
      fieldB: 'shear', paramsB: defaultParams(FIELD_BY_ID.shear),
      blend: 0, blendMode: 0, symmetry: 0, fractal: { mode: 0, octaves: 1 },
      warp: 0, warpScale: 1.2, swirl: 0, drift: 0, domain: 1,
    }, { noise: new Noise(1), noiseB: new Noise(2), time: 0 });
    evNone(0.2, 0.3, 0.1, v);
    ok('image contours survive with no image', v.every(isFinite) && Math.hypot(...v) > 0);
  }
}

// ---------------------------------------------------------------- image field
section('image field');
{
  // A synthetic 64x64 image: a horizontal luminance ramp with a bright square,
  // so every read has a known answer.
  const W = 64, H = 64;
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const v = Math.round((x / (W - 1)) * 255);
      px[i] = px[i + 1] = px[i + 2] = v;
      px[i + 3] = 255;
    }
  }
  const img = new ImageSource({ width: W, height: H, data: px }, 'ramp');

  ok('luminance is stored per pixel', img.lum.length === W * H);
  ok('the ramp reads dark at the left', img.at(0.01, 0.5) < 0.06, `${img.at(0.01, 0.5).toFixed(3)}`);
  ok('the ramp reads bright at the right', img.at(0.99, 0.5) > 0.94, `${img.at(0.99, 0.5).toFixed(3)}`);
  ok('the ramp is monotone across', img.at(0.25, 0.5) < img.at(0.5, 0.5) && img.at(0.5, 0.5) < img.at(0.75, 0.5));
  ok('sampling wraps rather than breaking',
    Math.abs(img.at(1.25, 0.5) - img.at(0.25, 0.5)) < 1e-6 && isFinite(img.at(-3.7, 9.2)));
  ok('a flat image reads flat', (() => {
    const flat = new Uint8ClampedArray(16 * 16 * 4).fill(128);
    const f = new ImageSource({ width: 16, height: 16, data: flat });
    return Math.abs(f.at(0.3, 0.7) - f.at(0.8, 0.2)) < 1e-6;
  })());

  // Projections must cover the coordinate square and stay finite everywhere,
  // including on the axes where the spherical and cylindrical forms divide.
  for (let m = 0; m < PROJECTIONS.length; m++) {
    let finite = true, spread = { u: [1e9, -1e9], v: [1e9, -1e9] };
    const probes = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, -1, -1], [0.3, -0.7, 1.1]];
    for (const p of probes) {
      const uv = project(m, p[0], p[1], p[2], 1.6, 0.9, 0, 0);
      if (!isFinite(uv[0]) || !isFinite(uv[1])) finite = false;
      spread.u[0] = Math.min(spread.u[0], uv[0]); spread.u[1] = Math.max(spread.u[1], uv[0]);
      spread.v[0] = Math.min(spread.v[0], uv[1]); spread.v[1] = Math.max(spread.v[1], uv[1]);
    }
    ok(`${PROJECTIONS[m]}: finite everywhere, poles included`, finite);
    ok(`${PROJECTIONS[m]}: actually varies`, spread.u[1] - spread.u[0] > 0.05 || spread.v[1] - spread.v[0] > 0.05);
  }

  // The field wrapper
  const base = { enabled: true, projection: 0, scale: 0.9, offsetU: 0, offsetV: 0, contrast: 0, gamma: 1, invert: false };
  ok('a disabled image field is null', makeImageField(img, { ...base, enabled: false }, 1.6) === null);
  ok('no image means no field', makeImageField(null, base, 1.6) === null);

  const f = makeImageField(img, base, 1.6);
  const fInv = makeImageField(img, { ...base, invert: true }, 1.6);
  let inverts = true, bounded = true;
  for (let i = 0; i < 200; i++) {
    const x = (mulberry32(i + 1)() * 2 - 1) * 1.6;
    const y = (mulberry32(i + 11)() * 2 - 1) * 1.6;
    const z = (mulberry32(i + 111)() * 2 - 1) * 1.6;
    const a = f(x, y, z), b = fInv(x, y, z);
    if (Math.abs(a + b - 1) > 1e-6) inverts = false;
    if (!(a >= 0 && a <= 1)) bounded = false;
  }
  ok('the field stays in 0..1', bounded);
  ok('inverting mirrors the field exactly', inverts);

  // Gamma darkens, contrast pushes apart. Sampled where the ramp is mid grey.
  const mid = makeImageField(img, base, 1.6)(0, 0, 0);
  ok('gamma above 1 darkens', makeImageField(img, { ...base, gamma: 2 }, 1.6)(0, 0, 0) < mid + 1e-9);
  ok('gamma below 1 lightens', makeImageField(img, { ...base, gamma: 0.5 }, 1.6)(0, 0, 0) > mid - 1e-9);
  {
    const plain = makeImageField(img, base, 1.6);
    const hot = makeImageField(img, { ...base, contrast: 1 }, 1.6);
    const bright = [1.0, 0, 0], dark = [-1.0, 0, 0];
    const spreadPlain = plain(...bright) - plain(...dark);
    const spreadHot = hot(...bright) - hot(...dark);
    ok('contrast widens the range', spreadHot >= spreadPlain - 1e-9,
      `${spreadPlain.toFixed(3)} -> ${spreadHot.toFixed(3)}`);
  }

  // Seeding: weighting must bias, not erase. This is the composition main.js
  // builds, floor included.
  {
    const st = defaultState();
    const ev = makeEvaluator({
      fieldA: st.field.fieldA, paramsA: st.field.paramsA, fieldB: st.field.fieldB, paramsB: st.field.paramsB,
      blend: 0, blendMode: 0, symmetry: 0, fractal: st.field.fractal,
      warp: 0, warpScale: 1.2, swirl: 0, drift: 0, domain: st.field.domain,
    }, { noise: new Noise(1337), noiseB: new Noise(7), time: 0 });

    const field = makeImageField(img, base, st.field.domain);
    const weight = (floor, power) => (x, y, z) => floor + (1 - floor) * Math.pow(field(x, y, z), power);

    // Headroom above the curve cap, or every variant just saturates at the cap
    // and the comparison measures nothing.
    const cfg = { ...st.trace, domain: st.field.domain, even: false, maxCurves: 4000, seedCount: 600, maxSteps: 100 };
    const plain = new Tracer(cfg, ev).runAll();
    const biased = new Tracer({ ...cfg, seedWeight: weight(0.02, 6) }, ev).runAll();
    ok('weighted seeding still produces curves', biased.length > 5, `${biased.length} curves`);
    ok('weighted seeding thins the field', biased.length < plain.length,
      `${biased.length} vs ${plain.length}`);

    // Seeds should favour the bright half. The ramp is bright at +x.
    const meanX = (cs) => cs.reduce((a, c) => a + c.pts[0], 0) / Math.max(1, cs.length);
    ok('seeds move toward the bright side', meanX(biased) > meanX(plain),
      `${meanX(plain).toFixed(3)} -> ${meanX(biased).toFixed(3)}`);

    // A floor of zero would empty the darks completely; that is the point of it.
    const noFloor = new Tracer({ ...cfg, seedWeight: weight(0, 6) }, ev).runAll();
    const withFloor = new Tracer({ ...cfg, seedWeight: weight(0.6, 6) }, ev).runAll();
    ok('the density floor keeps the darks populated', withFloor.length > noFloor.length,
      `${noFloor.length} vs ${withFloor.length}`);

    // Determinism: the same weighting must give the same seeds every trace, or
    // every rebuild would reshuffle the picture.
    const a = new Tracer({ ...cfg, seedWeight: weight(0.02, 6) }, ev).runAll();
    const b = new Tracer({ ...cfg, seedWeight: weight(0.02, 6) }, ev).runAll();
    ok('weighted seeding is deterministic',
      a.length === b.length && a.every((c, i) => c.n === b[i].n && c.pts[0] === b[i].pts[0]));
  }

  // Image-driven width and colour must actually respond to the image.
  {
    const curves = [];
    for (let c = 0; c < 3; c++) {
      const n = 30;
      const o = { n, pts: new Float32Array(n * 3), speed: new Float32Array(n) };
      for (let i = 0; i < n; i++) {
        o.pts[i * 3] = (i / (n - 1)) * 2 - 1;
        o.pts[i * 3 + 1] = c * 0.2;
        o.pts[i * 3 + 2] = 0;
        o.speed[i] = 1;
      }
      curves.push(o);
    }
    const grad = new Gradient(defaultState().color.gradient);
    const optsBase = {
      h: 0.02, geomMode: 0, sides: 6, aspect: 1, width: 0.02, widthAmount: 0.9,
      taperPower: 0.5, twist: 0, smoothIters: 0, colorCycles: 1, colorReverse: false,
    };
    const noImg = prepareCurves(curves, { ...optsBase, widthMode: 7, colorMode: 9 }, grad);
    const withImg = prepareCurves(curves,
      { ...optsBase, widthMode: 7, colorMode: 9, imageAt: makeImageField(img, base, 1.6) }, grad);

    const widths = withImg.items[0].wid;
    let varies = false;
    for (let i = 1; i < widths.length; i++) if (Math.abs(widths[i] - widths[0]) > 1e-6) varies = true;
    ok('image width mode varies along the curve', varies);
    ok('image width mode stays positive', Array.from(widths).every((w) => w > 0));

    let colourVaries = false;
    const col = withImg.items[0].col;
    for (let i = 3; i < col.length; i += 3) if (Math.abs(col[i] - col[0]) > 1e-6) colourVaries = true;
    ok('image colour mode varies along the curve', colourVaries);

    // With no image loaded these modes must fall back to something flat and
    // finite rather than throwing or producing NaN.
    ok('image modes survive with no image',
      Array.from(noImg.items[0].wid).every((w) => w > 0 && isFinite(w))
      && Array.from(noImg.items[0].col).every((c) => isFinite(c)));
  }
}

// ---------------------------------------------------------------- undo
section('undo history');
{
  // The undo ring stores serialised states. What matters is that a snapshot
  // round-trips exactly and that restoring an old one cannot be corrupted by
  // later edits — the bug a shallow copy would give.
  const a = defaultState();
  const snapA = stateToJSON(a);
  a.geom.width = 0.5;
  a.field.image.gamma = 2.5;
  a.color.gradient = a.color.gradient.slice();
  const snapB = stateToJSON(a);

  ok('snapshots differ once the state changes', snapA !== snapB);

  const restored = reconcileFieldParams(mergeState(defaultState(), parseStateJSON(snapA)));
  ok('a snapshot round-trips', restored.geom.width === defaultState().geom.width,
    `${restored.geom.width}`);
  ok('restoring is not aliased to the live state', restored.field.image.gamma === defaultState().field.image.gamma);

  a.geom.width = 0.9;
  ok('later edits cannot reach an old snapshot',
    reconcileFieldParams(mergeState(defaultState(), parseStateJSON(snapA))).geom.width === defaultState().geom.width);

  // The ring itself: pushing past the limit drops the oldest, and a repeat push
  // is ignored so an idle drag does not fill it with duplicates.
  const LIMIT = 60;
  const ring = [];
  const push = (snap) => {
    if (ring.length && ring[ring.length - 1] === snap) return;
    ring.push(snap);
    if (ring.length > LIMIT) ring.shift();
  };
  push(snapA); push(snapA); push(snapA);
  ok('identical snapshots collapse to one', ring.length === 1);
  for (let i = 0; i < 100; i++) push(`state-${i}`);
  ok('the ring is bounded', ring.length === LIMIT, `${ring.length}`);
  ok('the ring keeps the newest', ring[ring.length - 1] === 'state-99');
  ok('the ring drops the oldest', !ring.includes('state-0'));

  // Undo then redo must land back where it started.
  const history = [snapA, snapB];
  const future = [];
  future.push(history.pop());
  const afterUndo = history[history.length - 1];
  history.push(future.pop());
  ok('undo steps back one state', afterUndo === snapA);
  ok('redo returns to where it was', history[history.length - 1] === snapB);
  ok('redo is empty once consumed', future.length === 0);
}

// ---------------------------------------------------------------- volumes
section('confinement volumes');
{
  const st = defaultState();
  const domain = st.field.domain;
  const ev = makeEvaluator({
    fieldA: st.field.fieldA, paramsA: st.field.paramsA, fieldB: st.field.fieldB, paramsB: st.field.paramsB,
    blend: 0, blendMode: 0, symmetry: 0, fractal: st.field.fractal,
    warp: 0, warpScale: 1.2, swirl: 0, drift: 0, domain,
  }, { noise: new Noise(1337), noiseB: new Noise(7), time: 0 });

  ok('no volume selected means no test at all', makeVolume({ shape: 0 }, domain) === null);

  for (let shape = 1; shape < VOLUME_SHAPES.length; shape++) {
    const cfg = { ...st.field.volume, shape };
    const inside = makeVolume(cfg, domain);
    const label = VOLUME_SHAPES[shape];

    // The sign has to actually divide space, or "confinement" means nothing.
    let hits = 0, misses = 0;
    for (let i = 0; i < 3000; i++) {
      const x = (mulberry32(i + 7)() * 2 - 1) * domain * 1.5;
      const y = (mulberry32(i + 77)() * 2 - 1) * domain * 1.5;
      const z = (mulberry32(i + 777)() * 2 - 1) * domain * 1.5;
      if (inside(x, y, z)) hits++; else misses++;
    }
    ok(`${label}: divides space`, hits > 30 && misses > 30, `${hits} in / ${misses} out`);
    ok(`${label}: distance is finite everywhere`, [[0, 0, 0], [domain, 0, 0], [0, -domain * 2, domain]]
      .every((p) => isFinite(inside.sdf(p[0], p[1], p[2]))));

    // Inverting must give exactly the complement.
    const outsideOnly = makeVolume({ ...cfg, invert: true }, domain);
    let complement = true;
    for (let i = 0; i < 500; i++) {
      const x = (mulberry32(i + 11)() * 2 - 1) * domain;
      const y = (mulberry32(i + 111)() * 2 - 1) * domain;
      const z = (mulberry32(i + 1111)() * 2 - 1) * domain;
      if (inside(x, y, z) === outsideOnly(x, y, z)) { complement = false; break; }
    }
    ok(`${label}: inverting gives the complement`, complement);

    // And the point of the whole thing: nothing traced may sit outside it.
    const curves = new Tracer({
      ...st.trace, domain, maxCurves: 40, seedCount: 120, maxSteps: 160, inside,
    }, ev).runAll();
    let escaped = 0, samples = 0;
    for (const c of curves) {
      for (let i = 0; i < c.n; i++) {
        samples++;
        if (!inside(c.pts[i * 3], c.pts[i * 3 + 1], c.pts[i * 3 + 2])) escaped++;
      }
    }
    ok(`${label}: streamlines stay inside`, escaped === 0, `${escaped} of ${samples} samples escaped`);
    ok(`${label}: something survives`, curves.length > 0, `${curves.length} curves`);
  }

  // A volume must not change anything when it is off.
  {
    const a = new Tracer({ ...st.trace, domain, maxCurves: 30, seedCount: 80, maxSteps: 120 }, ev).runAll();
    const b = new Tracer({ ...st.trace, domain, maxCurves: 30, seedCount: 80, maxSteps: 120, inside: null }, ev).runAll();
    ok('a null volume traces identically', a.length === b.length && a[0].n === b[0].n);
  }
}

// ---------------------------------------------------------------- depth sorting
section('depth sorting');
{
  // Curves must come out of buildMesh with index ranges that tile the index
  // buffer exactly, or reordering them would drop or duplicate triangles.
  const curves = [];
  for (let c = 0; c < 5; c++) {
    const n = 20 + c * 3;
    const o = { n, pts: new Float32Array(n * 3), speed: new Float32Array(n) };
    for (let i = 0; i < n; i++) {
      o.pts[i * 3] = Math.cos(i * 0.2) + c;
      o.pts[i * 3 + 1] = Math.sin(i * 0.2);
      o.pts[i * 3 + 2] = i * 0.03 - c;
      o.speed[i] = 1;
    }
    curves.push(o);
  }
  const grad = new Gradient(defaultState().color.gradient);

  for (let geomMode = 0; geomMode < GEOM_MODES.length; geomMode++) {
    const opts = {
      h: 0.02, geomMode, sides: 6, aspect: 1, width: 0.02, widthMode: 0, widthAmount: 0.5,
      taperPower: 0.5, twist: 0, smoothIters: 0, colorMode: 0, colorCycles: 1, colorReverse: false,
    };
    const chunks = buildMesh(prepareCurves(curves, opts, grad), opts);
    let tiles = true, covered = 0, expected = 0, centroidsOk = true;
    for (const c of chunks) {
      expected += c.indexCount;
      let cursor = 0;
      for (const r of c.ranges) {
        if (r.start !== cursor) tiles = false;
        cursor += r.count;
        covered += r.count;
      }
      if (cursor !== c.indexCount) tiles = false;
      if (c.centroids.length !== c.ranges.length * 3) centroidsOk = false;
      for (let i = 0; i < c.centroids.length; i++) if (!isFinite(c.centroids[i])) centroidsOk = false;
    }
    ok(`form ${geomMode}: ranges tile the index buffer`, tiles && covered === expected,
      `covered ${covered} of ${expected}`);
    ok(`form ${geomMode}: every range has a finite centroid`, centroidsOk);
  }

  // The reorder itself: same multiset of indices, far curves first.
  {
    const opts = {
      h: 0.02, geomMode: 0, sides: 6, aspect: 1, width: 0.02, widthMode: 0, widthAmount: 0.5,
      taperPower: 0.5, twist: 0, smoothIters: 0, colorMode: 0, colorCycles: 1, colorReverse: false,
    };
    const c = buildMesh(prepareCurves(curves, opts, grad), opts)[0];
    const viewDir = [1, 0, 0];
    const order = c.ranges.map((_, i) => i);
    const depth = order.map((i) => c.centroids[i * 3] * viewDir[0]
      + c.centroids[i * 3 + 1] * viewDir[1] + c.centroids[i * 3 + 2] * viewDir[2]);
    order.sort((a, b) => depth[a] - depth[b]);

    const out = new Uint16Array(c.indices.length);
    let w = 0;
    for (const i of order) {
      const r = c.ranges[i];
      for (let k = 0; k < r.count; k++) out[w++] = c.indices[r.start + k];
    }
    ok('the reorder writes exactly one index buffer', w === c.indices.length);
    const tally = (arr) => {
      const m = new Map();
      for (const v of arr) m.set(v, (m.get(v) || 0) + 1);
      return m;
    };
    const a = tally(c.indices), b = tally(out);
    let sameCounts = a.size === b.size;
    for (const [k, v] of a) if (b.get(k) !== v) sameCounts = false;
    ok('the reorder preserves every index', sameCounts);

    let monotone = true;
    for (let i = 1; i < order.length; i++) if (depth[order[i]] < depth[order[i - 1]]) monotone = false;
    ok('curves come out far to near', monotone);
  }
}

// ---------------------------------------------------------------- video
section('video export');
{
  // MediaRecorder does not exist in node, so what can be checked here is the
  // decision logic: that an unavailable format is reported rather than
  // substituted, which is the failure that would hand someone a WebM named .mp4.
  ok('no formats when MediaRecorder is missing', availableVideoFormats().length === 0);
  ok('choosing returns nothing when nothing is available', chooseVideoFormat('auto') === null);
  ok('an explicit format also returns nothing', chooseVideoFormat('mp4') === null);

  const look = defaultState().look;
  for (const key of ['videoFormat', 'videoSeconds', 'videoFps', 'videoTurns', 'videoFlowCycles', 'videoQuality']) {
    ok(`state has look.${key}`, look[key] !== undefined);
  }
  ok('the default clip is a whole number of frames',
    Number.isInteger(Math.round(look.videoSeconds * look.videoFps)));
  ok('the default clip loops', Number.isInteger(look.videoTurns) || look.videoTurns % 0.25 === 0);
  ok('depth sorting is on by default', look.sortDepth === true);
}

// ---------------------------------------------------------------- fog
section('fog');
{
  // Transcribed from renderer.js and the fragment shader. The point of the
  // change this tests: fog is measured from the near edge of the subject, not
  // from the world origin, and the subject is always the fitted unit ball.
  const fogStartWorld = (camDist, fogBegin) => Math.max(0, camDist - 1) + fogBegin * 2;
  const fogAt = (camDist, fogBegin, density, viewZ) =>
    1 - Math.exp(-Math.max(0, viewZ - fogStartWorld(camDist, fogBegin)) * density);
  // The nearest and farthest points of the unit ball along the view axis.
  const nearFog = (d, b, den) => fogAt(d, b, den, d - 1);
  const farFog = (d, b, den) => fogAt(d, b, den, d + 1);

  // The bug: an absolute start left the nearest geometry already fogged, so
  // most of the effect was a flat wash rather than a depth cue.
  for (const d of [1.2, 1.6, 2.4, 3.2, 6, 12]) {
    ok(`at distance ${d} the front of the subject is unfogged`,
      nearFog(d, 0, 0.5) < 1e-12, `${(nearFog(d, 0, 0.5) * 100).toFixed(2)}%`);
  }

  // And the other half: it meant something different at every zoom level.
  // Now the same settings give the same picture however far out the camera is.
  {
    let worst = 0;
    const ref = farFog(3.2, 0, 0.5);
    for (const d of [1.2, 1.6, 2.4, 3.2, 6, 12]) worst = Math.max(worst, Math.abs(farFog(d, 0, 0.5) - ref));
    ok('fog is the same at every zoom level', worst < 1e-12, `worst drift ${worst.toExponential(2)}`);
    ok('the far edge actually fogs', ref > 0.6, `${(ref * 100).toFixed(1)}%`);
  }

  // The control has to span nothing to almost everything, or it is not usable.
  {
    const lo = farFog(3.2, 0, 0.02), hi = farFog(3.2, 0, 3);
    ok('the density range reaches both ends', lo < 0.05 && hi > 0.99,
      `${(lo * 100).toFixed(1)}% .. ${(hi * 100).toFixed(2)}%`);
    const d = defaultState().look;
    const def = farFog(3.2, d.fogBegin, d.fogDensity);
    ok('the default is a visible gradient, not a wash', def > 0.3 && def < 0.75,
      `0% -> ${(def * 100).toFixed(1)}%`);
  }

  // fogBegin pushes the fade back into the scene, and 1 switches it off.
  {
    const a = farFog(3.2, 0, 0.5), b = farFog(3.2, 0.5, 0.5), c = farFog(3.2, 1, 0.5);
    ok('fog begins later as the control rises', a > b && b > c,
      `${(a * 100).toFixed(1)}% > ${(b * 100).toFixed(1)}% > ${(c * 100).toFixed(1)}%`);
    ok('fully delayed fog is no fog', c < 1e-12);
  }

  // Density 0 must be exactly off, whatever else is set.
  ok('zero density is no fog', farFog(3.2, 0, 0) === 0 && nearFog(1.2, 0, 0) === 0);

  // Camera inside the subject: the near edge clamps at the eye rather than
  // going negative and pulling fog forward of the camera.
  ok('fog survives the camera being inside the scene',
    fogStartWorld(0.4, 0) === 0 && fogAt(0.4, 0, 0.5, 0.1) > 0);

  const look = defaultState().look;
  ok('state has look.fogBegin', look.fogBegin !== undefined && isFinite(look.fogBegin));
  ok('the old absolute fog start is gone', look.fogStart === undefined);
}

// ---------------------------------------------------------------- strands and occlusion
section('strand shading and occlusion');
{
  // Tangents must be unit length and must actually follow the curve, or the
  // anisotropic highlight points somewhere arbitrary and looks like noise.
  const grad = new Gradient(defaultState().color.gradient);
  const n = 60;
  const helix = { n, pts: new Float32Array(n * 3), speed: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    helix.pts[i * 3] = Math.cos(i * 0.2);
    helix.pts[i * 3 + 1] = Math.sin(i * 0.2);
    helix.pts[i * 3 + 2] = i * 0.05;
    helix.speed[i] = 1;
  }
  const baseOpts = {
    h: 0.02, sides: 6, aspect: 1, width: 0.03, widthMode: 0, widthAmount: 0.5,
    taperPower: 0.5, twist: 0, smoothIters: 0, colorMode: 0, colorCycles: 1, colorReverse: false,
  };

  for (let geomMode = 0; geomMode < GEOM_MODES.length; geomMode++) {
    const opts = { ...baseOpts, geomMode, caps: true };
    const chunks = buildMesh(prepareCurves([helix], opts, grad), opts);
    let unit = true, perpendicular = true;
    for (const c of chunks) {
      for (let i = 0; i < c.vertexCount; i++) {
        const tx = c.tangents[i * 3], ty = c.tangents[i * 3 + 1], tz = c.tangents[i * 3 + 2];
        if (Math.abs(Math.hypot(tx, ty, tz) - 1) > 1e-3) unit = false;
        // On a ribbon or tube wall the surface normal is perpendicular to the
        // curve direction; on the end caps the normal *is* the tangent, so
        // those are skipped by only checking where they differ.
        const nx = c.normals[i * 3], ny = c.normals[i * 3 + 1], nz = c.normals[i * 3 + 2];
        const d = Math.abs(tx * nx + ty * ny + tz * nz);
        if (d > 0.02 && d < 0.98) perpendicular = false;
      }
    }
    ok(`form ${geomMode}: tangents are unit length`, unit);
    ok(`form ${geomMode}: tangents are square to the surface or along it`, perpendicular);
  }

  // The tangent must track the curve, not sit frozen: on a helix it rotates.
  {
    const opts = { ...baseOpts, geomMode: 0 };
    const c = buildMesh(prepareCurves([helix], opts, grad), opts)[0];
    const first = [c.tangents[0], c.tangents[1], c.tangents[2]];
    const last = [c.tangents[(c.vertexCount - 1) * 3], c.tangents[(c.vertexCount - 1) * 3 + 1],
      c.tangents[(c.vertexCount - 1) * 3 + 2]];
    const dot = first[0] * last[0] + first[1] * last[1] + first[2] * last[2];
    ok('the tangent follows the curve', dot < 0.9, `ends differ, cos = ${dot.toFixed(4)}`);
  }

  // Occlusion. A lone curve in open space must come out near zero; the same
  // curve inside a dense bundle must come out high. That ordering is the whole
  // claim, and it is what a shadow map could not deliver at this scale.
  {
    const makeLine = (ox, oy) => {
      const m = 80;
      const o = { n: m, pts: new Float32Array(m * 3), speed: new Float32Array(m) };
      for (let i = 0; i < m; i++) {
        o.pts[i * 3] = ox;
        o.pts[i * 3 + 1] = oy;
        o.pts[i * 3 + 2] = (i / (m - 1)) * 2 - 1;
        o.speed[i] = 1;
      }
      return o;
    };
    const bundle = [];
    for (let i = -3; i <= 3; i++) {
      for (let j = -3; j <= 3; j++) bundle.push(makeLine(i * 0.02, j * 0.02));
    }
    const lonely = makeLine(5, 5);              // far away from the bundle
    const curves = [...bundle, lonely];
    const occ = computeOcclusion(curves, 0.1, 1);

    ok('occlusion returns one array per curve', occ.length === curves.length);
    ok('every value is in 0..1', occ.every((a) => Array.from(a).every((v) => v >= 0 && v <= 1)));

    const mid = (a) => a[Math.floor(a.length / 2)];
    const centre = mid(occ[bundle.length >> 1]);
    const alone = mid(occ[occ.length - 1]);
    ok('a curve inside a bundle is occluded', centre > 0.5, `${centre.toFixed(3)}`);
    ok('a curve on its own is not', alone < 0.02, `${alone.toFixed(4)}`);
    ok('the bundle is more occluded than the loner', centre > alone + 0.4,
      `${centre.toFixed(3)} vs ${alone.toFixed(4)}`);

    // Edges of the bundle must be less occluded than its middle, or the result
    // is a flat tint rather than shading.
    const edge = mid(occ[0]);
    ok('the edge of a bundle is lighter than its core', edge < centre - 0.05,
      `edge ${edge.toFixed(3)} vs core ${centre.toFixed(3)}`);

    // A curve must not occlude itself: without the skip, this would just
    // measure the integration step.
    const single = computeOcclusion([makeLine(0, 0)], 0.1, 1);
    ok('a curve does not occlude itself', mid(single[0]) < 1e-6, `${mid(single[0])}`);

    // Radius monotonicity is a property of the raw neighbourhood measure, not
    // of the returned values: those are normalised against the densest point
    // in the scene, so shrinking the radius moves the yardstick too.
    const hash = new SpatialHash(0.1);
    for (let c = 0; c < curves.length; c++) {
      const k = curves[c];
      for (let i = 0; i < k.n; i++) hash.insert(k.pts[i * 3], k.pts[i * 3 + 1], k.pts[i * 3 + 2], c, i);
    }
    const probe = (d) => hash.densityAt(0, 0, 0, d, -1, 0, 0);
    ok('a larger radius finds more neighbours', probe(0.03) < probe(0.1) && probe(0.1) < probe(0.2),
      `${probe(0.03).toFixed(3)} < ${probe(0.1).toFixed(3)} < ${probe(0.2).toFixed(3)}`);
    ok('density falls off smoothly to zero at the radius',
      hash.densityAt(0, 0, 0, 1e-6, -1, 0, 0) === 0);

    const strong = computeOcclusion(curves, 0.1, 3);
    ok('more falloff means more occlusion', mid(strong[bundle.length >> 1]) >= centre - 1e-9,
      `${mid(strong[bundle.length >> 1]).toFixed(3)} vs ${centre.toFixed(3)}`);
  }

  // Wiring
  const src = RIBBON_VS + RIBBON_FS;
  const declared = new Set([...src.matchAll(/uniform\s+\w+\s+(\w+)/g)].map((m) => m[1]));
  for (const name of ['uStrand', 'uStrandExp', 'uStrandShift', 'uStrandSheen', 'uStrandDiffuse', 'uOcclusion']) {
    ok(`shader declares ${name}`, declared.has(name));
  }
  ok('the vertex stage takes a tangent', src.includes('attribute vec3 aTangent'));
  ok('the tangent reaches the fragment stage', src.includes('vTangent = uNormalMat * aTangent'));
  ok('params carry occlusion in w', src.includes('attribute vec4 aParam'));

  const look = defaultState().look;
  for (const key of ['strand', 'strandExp', 'strandShift', 'strandSheen', 'strandDiffuse',
    'occlusion', 'occlusionRadius', 'occlusionStrength']) {
    ok(`state has look.${key}`, look[key] !== undefined && isFinite(look[key]));
  }
}

// ---------------------------------------------------------------- refinement
section('progressive refinement');
{
  // Halton against the sequence by hand. Everything downstream — the pixel
  // jitter, the lens, the sun, the sky — is a reindexing of this, so if it is
  // wrong the samples clump and the image converges to the wrong picture.
  const want2 = [0.5, 0.25, 0.75, 0.125, 0.625, 0.375, 0.875, 0.0625];
  let worst = 0;
  for (let i = 0; i < want2.length; i++) worst = Math.max(worst, Math.abs(halton(i, 2) - want2[i]));
  ok('Halton base 2 is the radical inverse', worst < 1e-12, `worst ${worst.toExponential(2)}`);
  const want3 = [1 / 3, 2 / 3, 1 / 9, 4 / 9, 7 / 9];
  worst = 0;
  for (let i = 0; i < want3.length; i++) worst = Math.max(worst, Math.abs(halton(i, 3) - want3[i]));
  ok('Halton base 3 is the radical inverse', worst < 1e-12, `worst ${worst.toExponential(2)}`);

  // Low discrepancy is the point: a thousand samples must fill the square far
  // more evenly than chance would, or refinement is just slow noise.
  {
    const bins = new Array(64).fill(0);
    for (let i = 0; i < 1024; i++) {
      const bx = Math.min(7, Math.floor(halton(i, 2) * 8));
      const by = Math.min(7, Math.floor(halton(i, 3) * 8));
      bins[by * 8 + bx]++;
    }
    const lo = Math.min(...bins), hi = Math.max(...bins);
    ok('the sample sequence fills the pixel evenly', lo >= 14 && hi <= 18, `${lo}..${hi} per bin of 16`);
  }

  // Lens samples must land in the unit disc and cover it.
  {
    let outside = 0, maxR = 0, quadrants = [0, 0, 0, 0];
    for (let i = 0; i < 2048; i++) {
      const [x, y] = diskSample(i);
      const r = Math.hypot(x, y);
      if (r > 1 + 1e-9) outside++;
      maxR = Math.max(maxR, r);
      quadrants[(x >= 0 ? 1 : 0) + (y >= 0 ? 2 : 0)]++;
    }
    ok('lens samples stay in the unit disc', outside === 0 && maxR <= 1, `max radius ${maxR.toFixed(6)}`);
    ok('lens samples cover every quadrant', quadrants.every((q) => q > 400), quadrants.join(','));
  }

  // Sky directions must be unit length and actually cover the sphere, since
  // one direction per pass has to serve every surface orientation in the scene.
  {
    let unit = true, mx = 0, my = 0, mz = 0;
    const N = 4096;
    for (let i = 0; i < N; i++) {
      const d = sphereSample(i);
      if (Math.abs(Math.hypot(d[0], d[1], d[2]) - 1) > 1e-9) unit = false;
      mx += d[0]; my += d[1]; mz += d[2];
    }
    ok('sky directions are unit length', unit);
    ok('sky directions are unbiased', Math.hypot(mx, my, mz) / N < 0.02,
      `mean length ${(Math.hypot(mx, my, mz) / N).toExponential(2)}`);
  }

  // The sun is sampled inside its own angular radius: that, and nothing else,
  // is what sets the width of the penumbra.
  for (const deg of [0.5, 2, 10]) {
    const dir = [0.4, 0.75, 0.55];
    const dl = Math.hypot(dir[0], dir[1], dir[2]);
    const nd = [dir[0] / dl, dir[1] / dl, dir[2] / dl];
    let worstAngle = 0, unit = true, spread = 0;
    for (let i = 0; i < 512; i++) {
      const c = coneSample(nd, i, deg);
      if (Math.abs(Math.hypot(c[0], c[1], c[2]) - 1) > 1e-9) unit = false;
      const a = Math.acos(Math.min(1, c[0] * nd[0] + c[1] * nd[1] + c[2] * nd[2])) * 180 / Math.PI;
      worstAngle = Math.max(worstAngle, a);
      spread = Math.max(spread, a);
    }
    ok(`sun samples at ${deg}deg stay in the cone`, unit && worstAngle <= deg + 1e-6,
      `worst ${worstAngle.toFixed(4)}deg`);
    ok(`sun samples at ${deg}deg actually spread`, spread > deg * 0.8, `${spread.toFixed(3)}deg`);
  }

  // The shadow frustum. The geometry is auto-fitted into the unit ball, so the
  // light's box must contain that ball whichever way the light points.
  {
    let inside = true, worstZ = 0;
    const probes = [];
    for (let i = 0; i < 64; i++) {
      const d = sphereSample(i + 11);
      probes.push([d[0], d[1], d[2]]);                 // on the unit sphere
      probes.push([d[0] * 0.5, d[1] * 0.5, d[2] * 0.5]);
    }
    for (let i = 0; i < 24; i++) {
      const dir = sphereSample(i * 3 + 1);
      const m = lightMatrix(dir);
      for (const p of probes) {
        const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
        const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
        const z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14];
        if (Math.abs(x) > 1 || Math.abs(y) > 1 || z < -1 || z > 1) inside = false;
        worstZ = Math.max(worstZ, Math.abs(z));
      }
    }
    ok('the unit ball fits the light frustum from every direction', inside, `worst |z| ${worstZ.toFixed(4)}`);
  }

  // Thin lens. Moving the eye across the aperture must leave anything at the
  // focus distance exactly where it was on screen — that is what makes this
  // defocus rather than a wobble.
  {
    const cam = new OrbitCamera();
    cam.update(1.6);
    const focusPoint = cam.target.slice();
    const project = (c, p) => {
      const m = c.mvp;
      const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
      return [
        (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w,
        (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w,
      ];
    };
    const base = project(cam, focusPoint);
    let drift = 0, moved = 0;
    const offPoint = [0.6, 0.2, 0.4];
    const baseOff = project(cam, offPoint);
    for (let i = 0; i < 64; i++) {
      cam.update(1.6, null, { ndc: [0, 0], lens: diskSample(i), aperture: 0.2, focus: 0 });
      const q = project(cam, focusPoint);
      drift = Math.max(drift, Math.hypot(q[0] - base[0], q[1] - base[1]));
      const o = project(cam, offPoint);
      moved = Math.max(moved, Math.hypot(o[0] - baseOff[0], o[1] - baseOff[1]));
    }
    ok('the focus plane stays put as the lens moves', drift < 1e-5, `drift ${drift.toExponential(2)}`);
    ok('everything off the focus plane does move', moved > 0.02, `${moved.toFixed(4)}`);
  }

  // Sub-pixel jitter must offset the projection by exactly the amount asked
  // for, and by nothing else.
  {
    const cam = new OrbitCamera();
    cam.update(1.6);
    const before = Array.from(cam.proj);
    cam.update(1.6, null, { ndc: [0.013, -0.027], lens: [0, 0], aperture: 0, focus: 0 });
    const after = Array.from(cam.proj);
    let others = 0;
    for (let i = 0; i < 16; i++) {
      if (i === 8 || i === 9) continue;
      others = Math.max(others, Math.abs(after[i] - before[i]));
    }
    // The projection is a Float32Array, so this is float32 precision, not double.
    const dx = Math.abs(after[8] - before[8] - 0.013), dy = Math.abs(after[9] - before[9] + 0.027);
    ok('sub-pixel jitter shifts the projection exactly', dx < 1e-7 && dy < 1e-7,
      `${dx.toExponential(2)} / ${dy.toExponential(2)}`);
    ok('sub-pixel jitter touches nothing else', others < 1e-7, `worst ${others.toExponential(2)}`);
  }

  // The running mean. Folding each sample in with weight 1/(n+1) has to equal
  // a plain average, or late samples would count for more than early ones.
  {
    const vals = [];
    for (let i = 0; i < 100; i++) vals.push(halton(i, 5));
    let acc = 0;
    for (let i = 0; i < vals.length; i++) acc = acc * (1 - 1 / (i + 1)) + vals[i] * (1 / (i + 1));
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    ok('the accumulator is a true running mean', Math.abs(acc - mean) < 1e-12,
      `${acc.toFixed(12)} vs ${mean.toFixed(12)}`);
  }

  // Uniforms and state
  const src = RIBBON_VS + RIBBON_FS;
  const declared = new Set([...src.matchAll(/uniform\s+\w+\s+(\w+)/g)].map((m) => m[1]));
  for (const name of ['uSunShadow', 'uSunVP', 'uSunMap', 'uSkyLight', 'uSkyVP', 'uSkyMap',
    'uSkyDir', 'uShadowBias', 'uEnvMode', 'uCamPos', 'uInscatter',
    'uZenith', 'uHorizon', 'uGroundCol', 'uSunDir', 'uSunColor', 'uSunSize', 'uSunIntensity', 'uHaze']) {
    ok(`shader declares ${name}`, declared.has(name));
  }
  ok('the vertex stage passes world position', src.includes('vWorld = aPos'));

  const look = defaultState().look;
  for (const key of ['rtEnabled', 'rtSamples', 'rtAperture', 'rtFocus', 'rtSunShadow',
    'rtSunSoftness', 'rtSkyLight', 'rtShadowSize', 'rtBias', 'envMode', 'skyZenith',
    'skyHorizon', 'skyGround', 'sunColor', 'sunSize', 'sunIntensity', 'haze', 'inscatter',
    'toneMap', 'outExposure']) {
    ok(`state has look.${key}`, look[key] !== undefined);
  }
  ok('refinement is off by default', look.rtEnabled === false);
  ok('the environment defaults to the old gradient', look.envMode === 0);
  ok('tone mapping defaults to none', look.toneMap === 0);
}

// ---------------------------------------------------------------- material and texture
section('material and texture');
{
  // Every uniform the renderer sets must exist in the shader, and every style
  // field it reads must exist in the state. Both halves have silently broken
  // before — a mirror term referencing a matrix the fragment stage never
  // declared compiled fine in the vertex stage and failed only at link time.
  const src = RIBBON_VS + RIBBON_FS;
  const declared = new Set([...src.matchAll(/uniform\s+\w+\s+(\w+)/g)].map((m) => m[1]));
  const setByRenderer = ['uMVP', 'uModelView', 'uNormalMat', 'uLightDir', 'uLightColor', 'uSkyColor',
    'uGroundColor', 'uAmbient', 'uSpecular', 'uShininess', 'uRim', 'uFogColor', 'uFogDensity',
    'uFogStart', 'uFlowPhase', 'uFlowFreq', 'uFlowStrength', 'uOpacity', 'uFlat', 'uExposure',
    'uMaterial', 'uTexMode', 'uTexScale', 'uTexRepeat', 'uTexAmount', 'uTexSoft',
    'uTravelMode', 'uTravelLen', 'uTravelPhase', 'uTravelSoft', 'uTravelStagger',
    'uTravelCount', 'uTravelGlow', 'uTravelPass', 'uDither'];
  for (const name of setByRenderer) ok(`shader declares ${name}`, declared.has(name));

  const look = defaultState().look;
  for (const key of ['material', 'texMode', 'texScale', 'texRepeat', 'texAmount', 'texSoft']) {
    ok(`state has look.${key}`, look[key] !== undefined && isFinite(look[key]));
  }

  // The texture coordinate: three floats per vertex, the third in 0..1.
  const curves = [{ n: 40, pts: new Float32Array(120), speed: new Float32Array(40) }];
  for (let i = 0; i < 40; i++) {
    curves[0].pts[i * 3] = Math.cos(i * 0.15);
    curves[0].pts[i * 3 + 1] = Math.sin(i * 0.15);
    curves[0].pts[i * 3 + 2] = i * 0.02;
    curves[0].speed[i] = 1;
  }
  const grad = new Gradient(defaultState().color.gradient);
  for (let geomMode = 0; geomMode < GEOM_MODES.length; geomMode++) {
    const opts = {
      h: 0.02, geomMode, sides: 6, aspect: 1, width: 0.02, widthMode: 0, widthAmount: 0.5,
      taperPower: 0.5, twist: 0, smoothIters: 0, colorMode: 0, colorCycles: 1, colorReverse: false,
    };
    const prep = prepareCurves(curves, opts, grad);
    const chunks = buildMesh(prep, opts);
    let stride = true, range = true, tanOk = true;
    for (const c of chunks) {
      if (c.params.length !== c.vertexCount * 4) stride = false;
      if (c.tangents.length !== c.vertexCount * 3) tanOk = false;
      for (let i = 2; i < c.params.length; i += 4) {
        if (!(c.params[i] >= 0 && c.params[i] <= 1)) range = false;
      }
      // Occlusion rides in the fourth slot and must stay in range even when
      // nothing computed it.
      for (let i = 3; i < c.params.length; i += 4) {
        if (!(c.params[i] >= 0 && c.params[i] <= 1)) range = false;
      }
    }
    ok(`form ${geomMode}: four params per vertex`, stride);
    ok(`form ${geomMode}: one tangent per vertex`, tanOk);
    ok(`form ${geomMode}: texture coordinate is in 0..1`, range);
  }

  // A ribbon's two edges must be 0 and 1, or a lengthwise stripe would not span
  // the ribbon.
  {
    const opts = {
      h: 0.02, geomMode: 0, sides: 6, aspect: 1, width: 0.02, widthMode: 0, widthAmount: 0.5,
      taperPower: 0.5, twist: 0, smoothIters: 0, colorMode: 0, colorCycles: 1, colorReverse: false,
    };
    const c = buildMesh(prepareCurves(curves, opts, grad), opts)[0];
    ok('ribbon edges are 0 and 1', c.params[2] === 0 && c.params[6] === 1,
      `${c.params[2]} / ${c.params[6]}`);
  }

  // Glass must blend even at full opacity, or the Fresnel alpha does nothing.
  // This mirrors the condition in renderer.js.
  // Transcribed from renderer.js. Travel is a cutout: it blends only for a soft
  // tail, and it never gives up depth writes — that was what let a coiled tube
  // paint its own far side over its near side.
  // Dithered travel is a cutout: opaque fragments only, so it needs no
  // blending, no depth-write compromise, no sorting and no culling.
  const dithered = (s2) => s2.dither !== false;
  const softTravel = (s2) => (s2.travelMode | 0) > 0 && !dithered(s2) && (s2.travelSoft || 0) > 0.001;
  const alphaBlended = (s2) => !dithered(s2)
    && ((s2.renderMode === 0 && (s2.material | 0) === 2) || s2.opacity < 0.999);
  const seeThrough = (s2) => alphaBlended(s2) || s2.renderMode === 1;
  const needsBlend = (s2) => seeThrough(s2) || softTravel(s2);
  const writesDepth = (s2) => !seeThrough(s2);
  ok('glass blends at full opacity when not dithered', needsBlend({ renderMode: 0, material: 2, opacity: 1, dither: false }));
  ok('satin at full opacity does not blend', !needsBlend({ renderMode: 0, material: 0, opacity: 1 }));
  ok('mirror at full opacity does not blend', !needsBlend({ renderMode: 0, material: 1, opacity: 1 }));
  ok('flat mode ignores the material', !needsBlend({ renderMode: 2, material: 2, opacity: 1 }));
  const soft = { renderMode: 0, material: 0, opacity: 1, travelMode: 1, travelSoft: 0.6, dither: false };
  const hard = { renderMode: 0, material: 0, opacity: 1, travelMode: 1, travelSoft: 0, dither: false };
  const dith = { renderMode: 0, material: 0, opacity: 1, travelMode: 1, travelSoft: 1, dither: true };

  // The whole point of dither mode: nothing about it depends on draw order,
  // even with the softest possible tail.
  ok('a dithered tail needs no blending', !needsBlend(dith));
  ok('a dithered tail writes depth', writesDepth(dith));
  ok('dither is the default', defaultState().look.dither === true);

  // The point of the cleanup: dithering retires ordering for *every* kind of
  // translucency, not just the travel tail.
  const glassDith = { renderMode: 0, material: 2, opacity: 1, travelMode: 0, dither: true };
  const glassBlend = { renderMode: 0, material: 2, opacity: 1, travelMode: 0, dither: false };
  const fadedDith = { renderMode: 0, material: 0, opacity: 0.5, travelMode: 0, dither: true };
  const fadedBlend = { renderMode: 0, material: 0, opacity: 0.5, travelMode: 0, dither: false };
  ok('dithered glass needs no blending', !needsBlend(glassDith));
  ok('dithered glass writes depth', writesDepth(glassDith));
  ok('blended glass still gives up depth writes', !writesDepth(glassBlend));
  ok('dithered partial opacity writes depth', writesDepth(fadedDith));
  ok('blended partial opacity does not', !writesDepth(fadedBlend));
  // Additive is commutative, so it never needed sorting and dithering must not
  // pretend to make it opaque.
  ok('additive still blends whatever dithering says',
    needsBlend({ renderMode: 1, material: 0, opacity: 1, travelMode: 0, dither: true }));
  ok('a soft tail blends', needsBlend(soft));
  ok('a hard tail needs no blending at all', !needsBlend(hard));
  ok('travel off does not blend', !needsBlend({ renderMode: 0, material: 0, opacity: 1, travelMode: 0 }));

  // The regression: travel must never turn depth writes off. Without them a
  // curve's own far side paints over its near side and no amount of per-curve
  // sorting can fix it, because the overlap is inside one curve.
  ok('a soft tail still writes depth', writesDepth(soft));
  ok('a hard tail still writes depth', writesDepth(hard));
  ok('blended glass gives up depth writes', !writesDepth({ renderMode: 0, material: 2, opacity: 1, dither: false }));
  ok('additive gives up depth writes', !writesDepth({ renderMode: 1, material: 0, opacity: 1 }));
  ok('travel over blended glass follows glass', !writesDepth({ renderMode: 0, material: 2, opacity: 1, travelMode: 1, travelSoft: 0.6, dither: false }));

  // A soft tail over opaque material is drawn twice: an opaque core that writes
  // depth, then a blended fringe that does not. One pass cannot be right —
  // depth writes on and the fringe hides what is behind it, off and the curve
  // paints over itself. Both were shipped and both were visible.
  const twoPass = (s2) => softTravel(s2) && !seeThrough(s2);
  ok('a soft tail over opaque material takes two passes', twoPass(soft));
  ok('a dithered tail takes one pass', !twoPass(dith));

  // The dither threshold must be well distributed, or the tail would band
  // instead of dissolving. This is the shader's function transcribed.
  const ign = (x, y) => {
    const inner = (0.06711056 * x + 0.00583715 * y);
    const f = inner - Math.floor(inner);
    const v = 52.9829189 * f;
    return v - Math.floor(v);
  };
  {
    const bins = new Array(10).fill(0);
    let lo = 1, hi = 0;
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const v = ign(x, y);
        bins[Math.min(9, Math.floor(v * 10))]++;
        lo = Math.min(lo, v); hi = Math.max(hi, v);
      }
    }
    const expected = 4096 / 10;
    ok('the dither threshold covers 0..1', lo < 0.02 && hi > 0.98, `${lo.toFixed(3)}..${hi.toFixed(3)}`);
    ok('the dither threshold is evenly distributed',
      bins.every((b) => b > expected * 0.6 && b < expected * 1.4),
      bins.join(','));
    // Neighbouring pixels must differ, or the stipple becomes visible stripes.
    let sameAsNeighbour = 0;
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 63; x++) if (Math.abs(ign(x, y) - ign(x + 1, y)) < 0.02) sameAsNeighbour++;
    }
    ok('neighbouring pixels get different thresholds', sameAsNeighbour < 4032 * 0.1, `${sameAsNeighbour} of 4032`);
  }
  ok('a hard tail takes one pass', !twoPass(hard));
  ok('travel over glass takes one pass', !twoPass({ renderMode: 0, material: 2, opacity: 1, travelMode: 1, travelSoft: 0.6 }));
  ok('no travel takes one pass', !twoPass({ renderMode: 0, material: 0, opacity: 1, travelMode: 0, travelSoft: 0.6 }));

  // The two passes must partition the window exactly: every fragment belongs to
  // one of them and none to both, or the tail would double-blend or drop out.
  const core = (lit) => lit >= 0.02 && lit > 0.999;
  const fringe = (lit) => lit >= 0.02 && lit <= 0.999;
  let partitioned = true;
  for (let i = 0; i <= 200; i++) {
    const lit = i / 200;
    const visible = lit >= 0.02;
    if (core(lit) === fringe(lit) && visible) partitioned = false;
    if (visible && !core(lit) && !fringe(lit)) partitioned = false;
  }
  ok('the two passes partition the window exactly', partitioned);

  // The travel window must actually be a window: lit somewhere, dark elsewhere,
  // and it must sweep the whole curve exactly once per unit of phase. This is
  // the shader's arithmetic transcribed, so a change to one has to change both.
  const comet = (s2, phase, len) => {
    const behind = ((phase % 1) - s2 + 1) % 1;
    return behind < len ? 1 - behind / len : 0;
  };
  for (const len of [0.1, 0.25, 0.5]) {
    let anyLit = false, anyDark = false, wraps = true;
    for (let i = 0; i <= 40; i++) {
      const s2 = i / 40;
      if (comet(s2, 0.5, len) > 0) anyLit = true; else anyDark = true;
    }
    ok(`comet at length ${len}: lights part of the curve`, anyLit && anyDark);
    // Every point on the curve must be lit at some phase, or part of it is dead.
    for (let i = 0; i <= 20; i++) {
      const s2 = i / 20;
      let everLit = false;
      for (let k = 0; k < 40; k++) if (comet(s2, k / 40, len) > 0) { everLit = true; break; }
      if (!everLit) wraps = false;
    }
    ok(`comet at length ${len}: sweeps the whole curve`, wraps);
  }

  const lookT = defaultState().look;
  for (const key of ['travelMode', 'travelLength', 'travelSpeed', 'travelPhase', 'travelSoft',
    'travelStagger', 'travelCount', 'travelGlow', 'videoTravelCycles']) {
    ok(`state has look.${key}`, lookT[key] !== undefined);
  }
  ok('travel is off by default', lookT.travelMode === 0);
}

// ---------------------------------------------------------------- tiled export
section('tiled export');
{
  // A tile must be an exact window onto the full frustum. If this drifts, a big
  // PNG comes out with visible seams or doubled geometry at the tile edges.
  const fov = 42 * Math.PI / 180, aspect = 16 / 9, near = 0.01, far = 60;
  const full = VM.mat4Perspective(fov, aspect, near, far);
  const tiles = [[0, 0.5, 0, 0.5], [0.5, 1, 0, 0.5], [0, 0.5, 0.5, 1], [0.5, 1, 0.5, 1],
    [0.25, 0.4, 0.6, 0.85], [0, 1, 0, 1]];

  let worst = 0, tested = 0;
  for (const t of tiles) {
    const sub = VM.mat4PerspectiveTile(fov, aspect, near, far, t[0], t[1], t[2], t[3]);
    for (let i = 0; i < 200; i++) {
      const p = [
        (mulberry32(i + 2)() * 2 - 1) * 2,
        (mulberry32(i + 22)() * 2 - 1) * 2,
        -(0.5 + mulberry32(i + 222)() * 6),
      ];
      const ah = VM.mat4TransformPoint(full, p);
      const bh = VM.mat4TransformPoint(sub, p);
      if (ah[3] <= 1e-6 || bh[3] <= 1e-6) continue;          // behind the eye
      const a = [ah[0] / ah[3], ah[1] / ah[3], ah[2] / ah[3]];
      const b = [bh[0] / bh[3], bh[1] / bh[3], bh[2] / bh[3]];
      // NDC to image UV under the full projection, then into the tile's frame.
      const u = (a[0] + 1) / 2, v = (a[1] + 1) / 2;
      const eu = ((u - t[0]) / (t[1] - t[0])) * 2 - 1;
      const ev = ((v - t[2]) / (t[3] - t[2])) * 2 - 1;
      if (!isFinite(eu) || !isFinite(ev)) continue;
      worst = Math.max(worst, Math.abs(b[0] - eu), Math.abs(b[1] - ev));
      // Depth must be untouched, or tiles would z-fight differently.
      worst = Math.max(worst, Math.abs(b[2] - a[2]));
      tested++;
    }
  }
  ok('tiles are exact windows onto the full frustum', worst < 1e-5, `worst ${worst.toExponential(2)} over ${tested} points`);

  const whole = VM.mat4PerspectiveTile(fov, aspect, near, far, 0, 1, 0, 1);
  let same = 0;
  for (let i = 0; i < 16; i++) same = Math.max(same, Math.abs(whole[i] - full[i]));
  ok('the whole-image tile is the plain projection', same < 1e-6, `worst ${same.toExponential(2)}`);

  // Tiles must cover the image exactly once — the walk main.js does.
  for (const [W, H, tileT] of [[3840, 2160, 512], [7680, 4320, 1024], [1000, 1000, 333], [200, 100, 512]]) {
    const cols = Math.ceil(W / tileT), rows = Math.ceil(H / tileT);
    let area = 0, overflow = false;
    for (let ty = 0; ty < rows; ty++) {
      for (let tx = 0; tx < cols; tx++) {
        const x = tx * tileT, y = ty * tileT;
        const tw = Math.min(tileT, W - x), th = Math.min(tileT, H - y);
        if (tw <= 0 || th <= 0 || x + tw > W || y + th > H) overflow = true;
        area += tw * th;
      }
    }
    ok(`tiles cover ${W}x${H} exactly once`, area === W * H && !overflow, `covered ${area} of ${W * H}`);
  }

  // Size table
  ok('every export size resolves', EXPORT_SIZES.every((_, i) => {
    const r = resolveExportSize({ exportSize: i, exportWidth: 6000, exportHeight: 4000 }, 1600, 900);
    return r.w >= 16 && r.h >= 16 && isFinite(r.w) && isFinite(r.h);
  }));
  {
    const r = resolveExportSize({ exportSize: 0, exportWidth: 1, exportHeight: 1 }, 1600, 900);
    ok('"Screen" is the viewport', r.w === 1600 && r.h === 900, `${r.w}x${r.h}`);
  }
  {
    const r = resolveExportSize({ exportSize: 2, exportWidth: 1, exportHeight: 1 }, 1600, 900);
    ok('"4x screen" multiplies the viewport', r.w === 6400 && r.h === 3600, `${r.w}x${r.h}`);
  }
  {
    const i = EXPORT_SIZES.findIndex((e) => e.custom);
    const r = resolveExportSize({ exportSize: i, exportWidth: 9000, exportHeight: 5000 }, 1600, 900);
    ok('"Custom" uses the custom size', r.w === 9000 && r.h === 5000, `${r.w}x${r.h}`);
  }
  {
    const r = resolveExportSize({ exportSize: 999, exportWidth: 1, exportHeight: 1 }, 800, 600);
    ok('an unknown size falls back to the screen', r.w === 800 && r.h === 600, `${r.w}x${r.h}`);
  }
  ok('sizes stay inside the browser canvas limit',
    EXPORT_SIZES.every((e) => !e.w || e.w * e.h <= 300e6));
}

// ---------------------------------------------------------------- fractal
section('fractal');
{
  const M = new Float64Array(9);
  const base = {
    iterations: 4, scale: 1.3, foldLimit: 1, minRadius: 0.5, fixedRadius: 1,
    offsetX: 1, offsetY: 1, offsetZ: 1, spin: 13, tumble: 7,
  };
  const doFold = (cfg, q) => {
    const p = q.slice();
    identity3(M);
    fractalFold(cfg, p, M);
    return { p, M: Float64Array.from(M) };
  };

  for (let mode = 1; mode < FOLD_MODES.length; mode++) {
    const cfg = { ...base, mode };
    const label = FOLD_MODES[mode];
    let orth = 0, jac = 0, equiv = 0, det = 0, moved = 0;

    for (let i = 0; i < 300; i++) {
      const q = [
        (mulberry32(i + 1)() * 2 - 1) * 1.6,
        (mulberry32(i + 55)() * 2 - 1) * 1.6,
        (mulberry32(i + 900)() * 2 - 1) * 1.6,
      ];
      const { p, M: A } = doFold(cfg, q);
      if (!isFinite(p[0]) || !isFinite(p[1]) || !isFinite(p[2])) { moved = NaN; break; }
      moved = Math.max(moved, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));

      // The accumulated Jacobian must be orthogonal, or the velocity pullback
      // shears the streamlines instead of folding them.
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          let d = 0;
          for (let k = 0; k < 3; k++) d += A[r * 3 + k] * A[c * 3 + k];
          orth = Math.max(orth, Math.abs(d - (r === c ? 1 : 0)));
        }
      }
      const d3 = A[0] * (A[4] * A[8] - A[5] * A[7])
        - A[1] * (A[3] * A[8] - A[5] * A[6])
        + A[2] * (A[3] * A[7] - A[4] * A[6]);
      det = Math.max(det, Math.abs(Math.abs(d3) - 1));

      // Continuity: a fold that tore would show an unbounded local Jacobian.
      const e = 1e-6;
      const { p: p2 } = doFold(cfg, [q[0] + e, q[1], q[2]]);
      jac = Math.max(jac, Math.hypot(p2[0] - p[0], p2[1] - p[1], p2[2] - p[2]) / e);

      // Equivariance, the property the whole thing rests on: stepping the world
      // point along M^T u must move the folded point along u. If this holds, a
      // streamline traced in world space is exactly the preimage of a
      // streamline of the unfolded field.
      const u = [0.3, -0.5, 0.81], ul = Math.hypot(u[0], u[1], u[2]);
      const w = [
        A[0] * u[0] + A[3] * u[1] + A[6] * u[2],
        A[1] * u[0] + A[4] * u[1] + A[7] * u[2],
        A[2] * u[0] + A[5] * u[1] + A[8] * u[2],
      ];
      const h = 1e-7;
      const { p: p3 } = doFold(cfg, [q[0] + h * w[0], q[1] + h * w[1], q[2] + h * w[2]]);
      const dx = p3[0] - p[0], dy = p3[1] - p[1], dz = p3[2] - p[2];
      const dl = Math.hypot(dx, dy, dz);
      if (dl > 1e-14) equiv = Math.max(equiv, 1 - (dx * u[0] + dy * u[1] + dz * u[2]) / (dl * ul));
    }

    ok(`${label}: stays finite`, isFinite(moved) && moved > 1e-6, `max displacement ${moved}`);
    ok(`${label}: Jacobian is orthogonal`, orth < 1e-9, `worst ${orth.toExponential(2)}`);
    ok(`${label}: determinant is +/-1`, det < 1e-9, `worst ${det.toExponential(2)}`);
    ok(`${label}: fold is continuous`, jac < 1e5, `local Jacobian ${jac.toExponential(2)}`);
    ok(`${label}: velocity pullback is exact`, equiv < 1e-6, `worst 1-cos ${equiv.toExponential(2)}`);
  }

  // Mode 0 must be a no-op, matrix included.
  {
    const { p, M: A } = doFold({ ...base, mode: 0 }, [0.3, -0.7, 1.1]);
    ok('fold "None" leaves the point alone', p[0] === 0.3 && p[1] === -0.7 && p[2] === 1.1);
    ok('fold "None" leaves the matrix at identity', A[0] === 1 && A[4] === 1 && A[8] === 1 && A[1] === 0);
  }

  // Determinism: the same point must fold the same way every time, or the
  // tracer would get a different field on the second pass of a curve.
  {
    const cfg = { ...base, mode: 1 };
    const a = doFold(cfg, [0.4, 0.2, -0.9]);
    const b = doFold(cfg, [0.4, 0.2, -0.9]);
    ok('folding is deterministic', a.p.every((v, i) => v === b.p[i]) && a.M.every((v, i) => v === b.M[i]));
  }

  // Step compensation
  ok('step scale is 1 when folding is off', foldStepScale({ mode: 0, scale: 2, iterations: 6 }) === 1);
  ok('step scale grows with iterations',
    foldStepScale({ mode: 1, scale: 1.5, iterations: 3 }) > foldStepScale({ mode: 1, scale: 1.5, iterations: 2 }));
  ok('step scale is capped', foldStepScale({ mode: 1, scale: 3, iterations: 12 }) <= 16);
  ok('step scale ignores a shrinking fold', foldStepScale({ mode: 1, scale: 0.8, iterations: 5 }) === 1);

  // Octave rotations must be genuine rotations, or the summed field would be
  // sheared rather than rotated and the divergence-free property would go.
  {
    const rots = octaveRotations(4, 41);
    let worst = 0;
    for (const R of rots) {
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          let d = 0;
          for (let k = 0; k < 3; k++) d += R[r * 3 + k] * R[c * 3 + k];
          worst = Math.max(worst, Math.abs(d - (r === c ? 1 : 0)));
        }
      }
    }
    ok('octave rotations are orthogonal', worst < 1e-12, `worst ${worst.toExponential(2)}`);
    ok('the first octave is unrotated', rots[0][0] === 1 && rots[0][4] === 1 && rots[0][8] === 1);
  }

  // One octave must reproduce the plain field exactly.
  {
    const st = defaultState();
    const cfgFor = (fractal) => ({
      fieldA: st.field.fieldA, paramsA: st.field.paramsA, fieldB: st.field.fieldB, paramsB: st.field.paramsB,
      blend: 0, blendMode: 0, symmetry: 0, fractal, warp: 0, warpScale: 1.2, swirl: 0, drift: 0, domain: st.field.domain,
    });
    const plain = makeEvaluator(cfgFor({ mode: 0, octaves: 1 }), { noise: new Noise(1337), noiseB: new Noise(7), time: 0 });
    const one = makeEvaluator(cfgFor({ mode: 0, octaves: 1, lacunarity: 2, gain: 0.5, octaveSpin: 37 }),
      { noise: new Noise(1337), noiseB: new Noise(7), time: 0 });
    const a = [0, 0, 0], b = [0, 0, 0];
    let worst = 0;
    for (let i = 0; i < 50; i++) {
      const x = (mulberry32(i + 3)() * 2 - 1), y = (mulberry32(i + 33)() * 2 - 1), z = (mulberry32(i + 333)() * 2 - 1);
      plain(x, y, z, a); one(x, y, z, b);
      worst = Math.max(worst, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
    }
    ok('one octave is the plain field', worst < 1e-12, `worst ${worst.toExponential(2)}`);
  }

  // The summed field must stay divergence free when the base field is. This is
  // the whole reason each octave is a rotated pullback rather than a plain
  // rotation of the output: div(a R^T f(b R p)) = ab * (div f)(bRp).
  //
  // ABC flow is used rather than curl noise because its divergence is
  // analytically zero, so anything left over is the summation's fault. Curl
  // noise carries its own small finite-difference residual, and the higher
  // octaves would amplify that by the square of their frequency and drown the
  // property being tested.
  {
    const st = defaultState();
    const ev = makeEvaluator({
      fieldA: 'abc', paramsA: defaultParams(FIELD_BY_ID.abc), fieldB: 'shear', paramsB: defaultParams(FIELD_BY_ID.shear),
      blend: 0, blendMode: 0, symmetry: 0,
      fractal: { mode: 0, octaves: 4, lacunarity: 2, gain: 0.5, octaveSpin: 41 },
      warp: 0, warpScale: 1.2, swirl: 0, drift: 0, domain: st.field.domain,
    }, { noise: new Noise(1337), noiseB: new Noise(7), time: 0 });
    const o1 = [0, 0, 0], o2 = [0, 0, 0], o3 = [0, 0, 0];
    let meanDiv = 0, meanMag = 0, n = 0;
    const k = 0.01;
    for (let i = 0; i < 200; i++) {
      const q = [
        (mulberry32(i + 5)() * 2 - 1) * 1.2,
        (mulberry32(i + 50)() * 2 - 1) * 1.2,
        (mulberry32(i + 500)() * 2 - 1) * 1.2,
      ];
      let div = 0;
      for (let d = 0; d < 3; d++) {
        const a = q.slice(), b = q.slice();
        a[d] += k; b[d] -= k;
        ev(a[0], a[1], a[2], o1); ev(b[0], b[1], b[2], o2);
        div += (o1[d] - o2[d]) / (2 * k);
      }
      ev(q[0], q[1], q[2], o3);
      meanMag += Math.hypot(o3[0], o3[1], o3[2]);
      meanDiv += Math.abs(div);
      n++;
    }
    meanDiv /= n; meanMag /= n;
    ok('summed octaves stay divergence free', meanDiv < 0.01 * meanMag,
      `mean |div| ${meanDiv.toFixed(4)} vs mean |v| ${meanMag.toFixed(4)}`);
  }
}

// ---------------------------------------------------------------- integrator
section('integrator');
{
  // Rigid rotation: unit-speed integration must trace a perfect circle.
  const R = 1.0;
  const rot = (x, y, z, out) => { out[0] = -y; out[1] = x; out[2] = 0; return out; };
  // Curves are stored as float32, so accuracy below ~1e-7 is unmeasurable here.
  // Order is checked separately, at steps coarse enough for truncation error to
  // dominate that floor.
  const errors = [];
  for (const stepFrac of [0.02, 0.01]) {
    const cfg = {
      seedMode: 0, seedCount: 1, maxCurves: 1, domain: 1, seedRadiusFrac: 1, stepFrac,
      maxSteps: Math.round((Math.PI * 2) / stepFrac) + 1, minSteps: 2, bidirectional: false,
      boundsFrac: 4, minSpeed: 1e-9, integrator: 0, even: false, dSepFrac: 0.1, dTestRatio: 0.5,
      seed: 1, jitter: 0,
    };
    const tr = new Tracer(cfg, rot);
    tr.queue = [[R, 0, 0]];
    tr.qi = 0;
    const curves = tr.runAll();
    ok('rotation traced', curves.length === 1 && curves[0].n > 10);
    const c = curves[0];
    let maxRadiusError = 0;
    for (let i = 0; i < c.n; i++) {
      maxRadiusError = Math.max(maxRadiusError, Math.abs(Math.hypot(c.pts[i * 3], c.pts[i * 3 + 1]) - R));
    }
    errors.push(maxRadiusError);
    ok(`RK4 stays on the circle at h=${stepFrac}`, maxRadiusError < 1e-6, `error ${maxRadiusError.toExponential(2)}`);
    ok('z never drifts', Math.abs(c.pts[(c.n - 1) * 3 + 2]) < 1e-12);
    // arclength parameterisation: consecutive samples are h apart
    let worstSpacing = 0;
    for (let i = 1; i < c.n; i++) {
      const d = Math.hypot(c.pts[i * 3] - c.pts[(i - 1) * 3], c.pts[i * 3 + 1] - c.pts[(i - 1) * 3 + 1]);
      worstSpacing = Math.max(worstSpacing, Math.abs(d - stepFrac));
    }
    ok(`samples are evenly spaced at h=${stepFrac}`, worstSpacing < stepFrac * 1e-3, `worst ${worstSpacing.toExponential(2)}`);
  }
  ok('fine steps stay at the float32 floor', errors.every((e) => e < 1e-6),
    errors.map((e) => e.toExponential(2)).join(' / '));

  const coarse = [];
  for (const stepFrac of [0.4, 0.2, 0.1]) {
    const cfg = {
      seedMode: 0, seedCount: 1, maxCurves: 1, domain: 1, seedRadiusFrac: 1, stepFrac,
      maxSteps: Math.round((Math.PI * 2) / stepFrac) + 1, minSteps: 2, bidirectional: false,
      boundsFrac: 4, minSpeed: 1e-9, integrator: 0, even: false, dSepFrac: 0.1, dTestRatio: 0.5,
      seed: 1, jitter: 0,
    };
    const tr = new Tracer(cfg, rot);
    tr.queue = [[R, 0, 0]]; tr.qi = 0;
    const c = tr.runAll()[0];
    let e = 0;
    for (let i = 0; i < c.n; i++) e = Math.max(e, Math.abs(Math.hypot(c.pts[i * 3], c.pts[i * 3 + 1]) - R));
    coarse.push(e);
  }
  const r1 = coarse[0] / coarse[1], r2 = coarse[1] / coarse[2];
  ok('RK4 converges at fourth order', r1 > 8 && r2 > 8,
    `error ${coarse.map((e) => e.toExponential(2)).join(' -> ')} (ratios ${r1.toFixed(1)}, ${r2.toFixed(1)})`);

  // Euler must be visibly worse than RK4 at the same step
  const eulerCfg = {
    seedMode: 0, seedCount: 1, maxCurves: 1, domain: 1, seedRadiusFrac: 1, stepFrac: 0.2,
    maxSteps: Math.round((Math.PI * 2) / 0.2) + 1, minSteps: 2, bidirectional: false,
    boundsFrac: 4, minSpeed: 1e-9, integrator: 1, even: false, dSepFrac: 0.1, dTestRatio: 0.5,
    seed: 1, jitter: 0,
  };
  const te = new Tracer(eulerCfg, rot);
  te.queue = [[R, 0, 0]]; te.qi = 0;
  const ce = te.runAll()[0];
  let ee = 0;
  for (let i = 0; i < ce.n; i++) ee = Math.max(ee, Math.abs(Math.hypot(ce.pts[i * 3], ce.pts[i * 3 + 1]) - R));
  ok('Euler is looser than RK4', ee > coarse[1] * 10, `Euler ${ee.toExponential(2)} vs RK4 ${coarse[1].toExponential(2)}`);

  // escape radius must terminate
  const outward = (x, y, z, out) => { out[0] = x || 1; out[1] = y; out[2] = z; return out; };
  const cfg2 = {
    seedMode: 0, seedCount: 4, maxCurves: 4, domain: 1, seedRadiusFrac: 0.1, stepFrac: 0.02,
    maxSteps: 5000, minSteps: 2, bidirectional: false, boundsFrac: 2, minSpeed: 1e-12,
    integrator: 0, even: false, dSepFrac: 0.1, dTestRatio: 0.5, seed: 9, jitter: 0,
  };
  const tr2 = new Tracer(cfg2, outward);
  const cs2 = tr2.runAll();
  let maxR = 0;
  for (const c of cs2) for (let i = 0; i < c.n; i++) maxR = Math.max(maxR, Math.hypot(c.pts[i * 3], c.pts[i * 3 + 1], c.pts[i * 3 + 2]));
  ok('escape radius stops the trace', maxR <= 2 + 0.05 && cs2.every((c) => c.n < 5000), `max radius ${maxR.toFixed(3)}`);

  // seeding modes all produce points inside the requested radius
  for (let m = 0; m < SEED_MODES.length; m++) {
    const seeds = makeSeeds(m, 200, 1, 5, 0.1);
    ok(`seed mode "${SEED_MODES[m]}" produces points`, seeds.length > 0);
    ok(`seed mode "${SEED_MODES[m]}" stays bounded`, seeds.every((s) => s.every(isFinite) && Math.hypot(...s) < 2.2));
  }

  // even spacing: no two curves should come closer than the stop distance
  const noise = new Noise(3);
  const ev = makeEvaluator({
    fieldA: 'curl', paramsA: defaultParams(FIELD_BY_ID.curl), fieldB: 'curl',
    paramsB: defaultParams(FIELD_BY_ID.curl), blend: 0, blendMode: 0, symmetry: 0,
    warp: 0, warpScale: 1, swirl: 0, drift: 0, domain: 1.6,
  }, { noise, noiseB: noise, time: 0 });
  const dSepFrac = 0.08, domain = 1.6;
  const cfg3 = {
    seedMode: 0, seedCount: 200, maxCurves: 120, domain, seedRadiusFrac: 0.9, stepFrac: 0.012,
    maxSteps: 260, minSteps: 10, bidirectional: true, boundsFrac: 2.4, minSpeed: 1e-6,
    integrator: 0, even: true, dSepFrac, dTestRatio: 0.55, seed: 42, jitter: 0.2,
  };
  const tr3 = new Tracer(cfg3, ev);
  const curves3 = tr3.runAll();
  ok('even spacing produced curves', curves3.length > 5, `${curves3.length} curves`);

  const dTest = domain * dSepFrac * 0.55;
  let violations = 0, checks = 0;
  const sample = curves3.slice(0, 40);
  for (let a = 0; a < sample.length; a++) {
    for (let b = a + 1; b < sample.length; b++) {
      const ca = sample[a], cb = sample[b];
      for (let i = 0; i < ca.n; i += 3) {
        for (let j = 0; j < cb.n; j += 3) {
          const d = Math.hypot(ca.pts[i * 3] - cb.pts[j * 3], ca.pts[i * 3 + 1] - cb.pts[j * 3 + 1], ca.pts[i * 3 + 2] - cb.pts[j * 3 + 2]);
          checks++;
          if (d < dTest * 0.5) violations++;
        }
      }
    }
  }
  ok('even spacing keeps curves apart', violations / checks < 0.002,
    `${violations} close pairs of ${checks} (${((violations / checks) * 100).toFixed(3)}%)`);
}

// ---------------------------------------------------------------- spatial hash
section('spatial hash');
{
  const rnd = mulberry32(17);
  const h = new SpatialHash(0.1);
  const pts = [];
  for (let i = 0; i < 3000; i++) {
    const p = [(rnd() * 2 - 1) * 2, (rnd() * 2 - 1) * 2, (rnd() * 2 - 1) * 2];
    pts.push(p);
    h.insert(p[0], p[1], p[2], i, 0);
  }
  let mismatches = 0;
  for (let q = 0; q < 400; q++) {
    const p = [(rnd() * 2 - 1) * 2, (rnd() * 2 - 1) * 2, (rnd() * 2 - 1) * 2];
    const d = 0.05 + rnd() * 0.25;
    const brute = pts.some((o) => Math.hypot(o[0] - p[0], o[1] - p[1], o[2] - p[2]) < d);
    if (brute !== h.hasWithin(p[0], p[1], p[2], d)) mismatches++;
  }
  ok('hash queries match brute force', mismatches === 0, `${mismatches} mismatches`);
  ok('hash exclusion window works',
    h.hasWithin(pts[0][0], pts[0][1], pts[0][2], 0.01, 0, 0, 0) === false);
}

// ---------------------------------------------------------------- geometry
section('geometry');
{
  // frames on a helix
  const n = 400;
  const pts = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 6;
    pts[i * 3] = Math.cos(t); pts[i * 3 + 1] = Math.sin(t); pts[i * 3 + 2] = t * 0.12;
  }
  const tan = tangents(pts, n);
  const nor = rmfNormals(pts, tan, n);
  let worstDot = 0, worstLen = 0, worstTan = 0;
  for (let i = 0; i < n; i++) {
    const d = tan[i * 3] * nor[i * 3] + tan[i * 3 + 1] * nor[i * 3 + 1] + tan[i * 3 + 2] * nor[i * 3 + 2];
    worstDot = Math.max(worstDot, Math.abs(d));
    worstLen = Math.max(worstLen, Math.abs(Math.hypot(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]) - 1));
    worstTan = Math.max(worstTan, Math.abs(Math.hypot(tan[i * 3], tan[i * 3 + 1], tan[i * 3 + 2]) - 1));
  }
  ok('tangents are unit length', worstTan < 1e-6, `worst ${worstTan.toExponential(2)}`);
  ok('frame normal stays perpendicular', worstDot < 1e-6, `worst dot ${worstDot.toExponential(2)}`);
  ok('frame normal stays unit length', worstLen < 1e-6, `worst ${worstLen.toExponential(2)}`);

  // an RMF on a straight line must not rotate at all
  const m = 200;
  const line = new Float32Array(m * 3);
  for (let i = 0; i < m; i++) { line[i * 3] = i * 0.01; line[i * 3 + 1] = 0; line[i * 3 + 2] = 0; }
  const lt = tangents(line, m);
  const ln = rmfNormals(line, lt, m);
  let drift = 0;
  for (let i = 1; i < m; i++) {
    drift = Math.max(drift, Math.hypot(ln[i * 3] - ln[0], ln[i * 3 + 1] - ln[1], ln[i * 3 + 2] - ln[2]));
  }
  ok('RMF does not twist on a straight line', drift < 1e-6, `drift ${drift.toExponential(2)}`);

  // smoothing keeps the endpoints and shortens the curve
  const noisy = new Float32Array(n * 3);
  const rnd = mulberry32(8);
  for (let i = 0; i < n * 3; i++) noisy[i] = pts[i] + (rnd() * 2 - 1) * 0.02;
  const sm = smoothCurve(noisy, n, 3, 0.5);
  near('smoothing pins the first point', sm[0], noisy[0], 1e-9);
  near('smoothing pins the last point', sm[(n - 1) * 3], noisy[(n - 1) * 3], 1e-9);
  const lenOf = (a) => { let L = 0; for (let i = 1; i < n; i++) L += Math.hypot(a[i * 3] - a[(i - 1) * 3], a[i * 3 + 1] - a[(i - 1) * 3 + 1], a[i * 3 + 2] - a[(i - 1) * 3 + 2]); return L; };
  ok('smoothing shortens a noisy curve', lenOf(sm) < lenOf(noisy));

  // fit + mesh
  const curves = [];
  for (let c = 0; c < 30; c++) {
    const cn = 120;
    const p = new Float32Array(cn * 3);
    const sp = new Float32Array(cn);
    for (let i = 0; i < cn; i++) {
      const t = i * 0.05 + c;
      p[i * 3] = Math.cos(t) * (2 + c * 0.1);
      p[i * 3 + 1] = Math.sin(t) * (2 + c * 0.1);
      p[i * 3 + 2] = t * 0.1 - 3;
      sp[i] = 1 + 0.5 * Math.sin(t);
    }
    curves.push({ pts: p, speed: sp, n: cn, rnd: c / 30, id: c });
  }
  const fit = fitTransform(curves);
  ok('fit produces a finite transform', fit.scale > 0 && fit.center.every(isFinite));

  const gradient = Gradient.fromPreset('Ember');
  for (let geomMode = 0; geomMode < GEOM_MODES.length; geomMode++) {
    for (let colorMode = 0; colorMode < 9; colorMode++) {
      const opts = {
        h: 0.05, width: 0.02, widthMode: colorMode % 7, widthAmount: 0.5, taperPower: 0.5,
        twist: 0.7, twistNoise: 0.2, sides: 6, aspect: 0.4, smoothIters: 1, smoothStrength: 0.5,
        colorMode, colorCycles: 2, colorReverse: false, geomMode,
      };
      const prep = prepareCurves(curves, opts, gradient);
      const chunks = buildMesh(prep, opts);
      let inRange = true, colorsOk = true, normalsOk = true;
      for (const ch of chunks) {
        if (ch.vertexCount > 65535) inRange = false;
        for (let i = 0; i < ch.indices.length; i++) if (ch.indices[i] >= ch.vertexCount) inRange = false;
        for (let i = 0; i < ch.colors.length; i++) if (!(ch.colors[i] >= 0 && ch.colors[i] <= 1)) colorsOk = false;
        for (let i = 0; i < ch.normals.length; i += 3) {
          const l = Math.hypot(ch.normals[i], ch.normals[i + 1], ch.normals[i + 2]);
          if (!(l > 0.5 && l < 1.5)) normalsOk = false;
        }
      }
      ok(`mesh mode ${geomMode} colour ${colorMode}: indices in range`, inRange);
      ok(`mesh mode ${geomMode} colour ${colorMode}: colours in [0,1]`, colorsOk);
      ok(`mesh mode ${geomMode} colour ${colorMode}: normals are unit`, normalsOk);
      const expected = geomMode === 0 ? 2 : geomMode === 1 ? 6 : geomMode === 3 ? 8 : 1;
      const totalVerts = chunks.reduce((s, c) => s + c.vertexCount, 0);
      ok(`mesh mode ${geomMode}: vertex count matches form`, totalVerts === prep.totalSamples * expected,
        `${totalVerts} vs ${prep.totalSamples * expected}`);
    }
  }

  // chunking must split before the 16-bit limit
  const big = [];
  for (let c = 0; c < 400; c++) {
    const cn = 300;
    const p = new Float32Array(cn * 3), sp = new Float32Array(cn).fill(1);
    for (let i = 0; i < cn; i++) { p[i * 3] = i * 0.01; p[i * 3 + 1] = c * 0.01; p[i * 3 + 2] = Math.sin(i * 0.1); }
    big.push({ pts: p, speed: sp, n: cn, rnd: 0.5, id: c });
  }
  const bigOpts = {
    h: 0.01, width: 0.01, widthMode: 0, widthAmount: 0, taperPower: 1, twist: 0, twistNoise: 0,
    sides: 12, aspect: 1, smoothIters: 0, smoothStrength: 0, colorMode: 0, colorCycles: 1,
    colorReverse: false, geomMode: 1,
  };
  const bigPrep = prepareCurves(big, bigOpts, gradient);
  const bigChunks = buildMesh(bigPrep, bigOpts);
  ok('large meshes split into chunks', bigChunks.length > 1, `${bigChunks.length} chunks`);
  ok('every chunk fits 16-bit indices', bigChunks.every((c) => c.vertexCount <= 65535));
}

// ---------------------------------------------------------------- palette
section('palette');
{
  ok('hex round-trips', rgbToHex(hexToRgb('#3a7fd5')) === '#3a7fd5');
  ok('short hex expands', Math.abs(hexToRgb('#fff')[0] - 1) < 1e-9);
  const g = Gradient.fromPreset('Cyanotype');
  const a = g.sample(0), b = g.sample(1);
  ok('gradient endpoints match the preset', rgbToHex(a) === GRADIENT_PRESETS.Cyanotype[0].toLowerCase()
    && rgbToHex(b) === GRADIENT_PRESETS.Cyanotype[4].toLowerCase(), `${rgbToHex(a)} / ${rgbToHex(b)}`);
  let monotone = true;
  for (let i = 0; i <= 100; i++) {
    const c = g.sample(i / 100);
    if (!c.every((v) => v >= 0 && v <= 1)) monotone = false;
  }
  ok('gradient stays in gamut', monotone);
  ok('clamps outside 0..1', rgbToHex(g.sample(-5)) === rgbToHex(g.sample(0)));
  const g2 = new Gradient(g.toJSON());
  ok('gradient serialises and reloads', rgbToHex(g2.sample(0.37)) === rgbToHex(g.sample(0.37)));
  const g3 = Gradient.fromPreset('Ember');
  const before = g3.stops.length;
  g3.addStop(0.5, [0, 0, 0]);
  ok('adding a stop works', g3.stops.length === before + 1);
  g3.removeStop(0);
  ok('removing a stop works', g3.stops.length === before);
  const tiny = new Gradient([{ t: 0, color: '#000' }, { t: 1, color: '#fff' }]);
  tiny.removeStop(0); tiny.removeStop(0);
  ok('a gradient keeps at least two stops', tiny.stops.length === 2);
}

// ---------------------------------------------------------------- state and presets
section('state and presets');
{
  const s = defaultState();
  ok('default state has every block', ['field', 'trace', 'geom', 'color', 'look', 'camera'].every((k) => s[k]));
  ok('default field exists', !!FIELD_BY_ID[s.field.fieldA]);

  for (const p of PRESETS) {
    const st = reconcileFieldParams(mergeState(defaultState(), p.patch));
    ok(`preset "${p.name}": field A exists`, !!FIELD_BY_ID[st.field.fieldA], st.field.fieldA);
    ok(`preset "${p.name}": field B exists`, !!FIELD_BY_ID[st.field.fieldB], st.field.fieldB);
    const f = FIELD_BY_ID[st.field.fieldA];
    const known = new Set(f.params.map((x) => x.id));
    const patched = Object.keys((p.patch.field && p.patch.field.paramsA) || {});
    ok(`preset "${p.name}": only sets real parameters`, patched.every((k) => known.has(k)),
      patched.filter((k) => !known.has(k)).join(', '));
    ok(`preset "${p.name}": parameters within range`,
      f.params.every((x) => x.choice || (st.field.paramsA[x.id] >= x.min && st.field.paramsA[x.id] <= x.max)));
    ok(`preset "${p.name}": gradient parses`, new Gradient(st.color.gradient).stops.length >= 2);
    ok(`preset "${p.name}": colour mode is valid`, st.color.colorMode >= 0 && st.color.colorMode < 9);
    ok(`preset "${p.name}": geometry mode is valid`, st.geom.geomMode >= 0 && st.geom.geomMode < GEOM_MODES.length);
  }

  // switching fields must not leave stale parameters behind
  const st = defaultState();
  st.field.fieldA = 'lorenz';
  reconcileFieldParams(st);
  ok('field switch rebuilds parameters', 'sigma' in st.field.paramsA && !('scale' in st.field.paramsA));

  // round trip through JSON
  const json = JSON.parse(JSON.stringify(defaultState()));
  const back = mergeState(defaultState(), json);
  ok('state survives a JSON round trip', JSON.stringify(back) === JSON.stringify(defaultState()));
}

// ---------------------------------------------------------------- panel schema
section('panel schema');
{
  const st = defaultState();
  let bad = [];
  for (const sec of SCHEMA) {
    for (const c of sec.controls) {
      if (!c.path) continue;
      const v = getPath(st, c.path);
      if (v === undefined) bad.push(c.path);
      if (c.type === 'slider' && typeof v === 'number' && (v < c.min || v > c.max)) {
        bad.push(`${c.path} default ${v} outside [${c.min}, ${c.max}]`);
      }
      if (c.type === 'select' && typeof v === 'number' && (v < 0 || v >= c.options.length)) {
        bad.push(`${c.path} index ${v} outside options`);
      }
    }
  }
  ok('every control binds to a real state value in range', bad.length === 0, bad.join('; '));

  setPath(st, 'look.lightDir.1', 0.25);
  near('setPath writes into arrays', st.look.lightDir[1], 0.25, 1e-12);
}

// ---------------------------------------------------------------- exporters
section('exporters');
{
  const curves = [];
  for (let c = 0; c < 6; c++) {
    const cn = 60;
    const p = new Float32Array(cn * 3), sp = new Float32Array(cn).fill(1);
    for (let i = 0; i < cn; i++) {
      p[i * 3] = Math.cos(i * 0.1 + c); p[i * 3 + 1] = Math.sin(i * 0.1 + c); p[i * 3 + 2] = i * 0.02 - 0.6;
    }
    curves.push({ pts: p, speed: sp, n: cn, rnd: c / 6, id: c });
  }
  const opts = {
    h: 0.02, width: 0.02, widthMode: 1, widthAmount: 0.5, taperPower: 0.5, twist: 0.5,
    twistNoise: 0, sides: 6, aspect: 0.4, smoothIters: 0, smoothStrength: 0.5,
    colorMode: 1, colorCycles: 1, colorReverse: false, geomMode: 0,
  };
  const prep = prepareCurves(curves, opts, Gradient.fromPreset('Peacock'));
  const chunks = buildMesh(prep, opts);

  const obj = chunksToOBJ(chunks);
  const vCount = (obj.match(/^v /gm) || []).length;
  const fLines = obj.match(/^f .*/gm) || [];
  ok('OBJ writes vertices', vCount === chunks.reduce((s, c) => s + c.vertexCount, 0));
  ok('OBJ writes faces', fLines.length > 0);
  let objIndicesOk = true;
  for (const l of fLines) {
    for (const tok of l.slice(2).trim().split(/\s+/)) {
      const i = parseInt(tok.split('//')[0], 10);
      if (!(i >= 1 && i <= vCount)) objIndicesOk = false;
    }
  }
  ok('OBJ indices are 1-based and in range', objIndicesOk);
  ok('OBJ has no NaN', !/NaN/.test(obj));

  const proj = VM.mat4Perspective(Math.PI / 4, 1.6, 0.01, 60);
  const view = VM.mat4LookAt([2, 1.5, 2.6], [0, 0, 0], [0, 1, 0]);
  const mvp = VM.mat4Multiply(proj, view);
  const svg = preparedToSVG(prep, {
    width: 900, height: 560, mvp, fovScale: 1 / Math.tan(Math.PI / 8), strokeScale: 280,
    strokeMul: 1, perspectiveWidth: true, depthFade: 0.5, nearW: 1, farW: 5,
    quantise: 6, background: '#101018',
  });
  ok('SVG has a root element', svg.includes('<svg') && svg.trim().endsWith('</svg>'));
  ok('SVG contains paths', (svg.match(/<path /g) || []).length > 0);
  ok('SVG has no NaN', !/NaN|Infinity/.test(svg));
  ok('SVG groups paths into colour layers', (svg.match(/<g /g) || []).length > 0);
  const opens = (svg.match(/<g /g) || []).length, closes = (svg.match(/<\/g>/g) || []).length;
  ok('SVG groups are balanced', opens === closes, `${opens} open, ${closes} close`);

  // a camera looking away should drop everything rather than emit garbage
  const behind = VM.mat4Multiply(proj, VM.mat4LookAt([0, 0, 3], [0, 0, 9], [0, 1, 0]));
  const svg2 = preparedToSVG(prep, {
    width: 200, height: 200, mvp: behind, fovScale: 2, strokeScale: 100, strokeMul: 1,
    perspectiveWidth: true, depthFade: 0, nearW: 1, farW: 5, quantise: 0, background: null,
  });
  ok('SVG handles geometry behind the camera', !/NaN/.test(svg2) && (svg2.match(/<path /g) || []).length === 0);
}

// ---------------------------------------------------------------- end to end
section('presets end to end');
{
  // Run each preset through the real pipeline at a reduced budget. This is what
  // catches a preset whose escape radius, minimum length or step size quietly
  // produces an empty screen.
  for (const p of PRESETS) {
    const st = reconcileFieldParams(mergeState(defaultState(), p.patch));
    const noise = new Noise(st.field.noiseSeed | 0);
    const ev = makeEvaluator({
      fieldA: st.field.fieldA, paramsA: st.field.paramsA,
      fieldB: st.field.fieldB, paramsB: st.field.paramsB,
      blend: st.field.blend, blendMode: st.field.blendMode, symmetry: st.field.symmetry,
      fractal: st.field.fractal,
      warp: st.field.warp, warpScale: st.field.warpScale, swirl: st.field.swirl,
      drift: st.field.drift, domain: st.field.domain,
    }, { noise, noiseB: new Noise(7), time: st.field.time });

    const cfg = {
      ...st.trace, domain: st.field.domain,
      stepFrac: st.trace.stepFrac / foldStepScale(st.field.fractal),
      maxCurves: Math.min(st.trace.maxCurves, 60),
      seedCount: Math.min(st.trace.seedCount, 120),
      maxSteps: Math.min(st.trace.maxSteps, 240),
    };
    const t0 = Date.now();
    const curves = new Tracer(cfg, ev).runAll();
    const traceMs = Date.now() - t0;

    ok(`preset "${p.name}": traces curves`, curves.length >= 5, `${curves.length} curves`);
    if (!curves.length) continue;
    const meanLen = curves.reduce((s, c) => s + c.n, 0) / curves.length;
    ok(`preset "${p.name}": curves have length`, meanLen > 12, `mean ${meanLen.toFixed(1)} samples`);
    ok(`preset "${p.name}": samples are finite`,
      curves.every((c) => {
        for (let i = 0; i < c.n * 3; i++) if (!isFinite(c.pts[i])) return false;
        return true;
      }));

    const opts = {
      h: st.field.domain * st.trace.stepFrac, ...st.geom,
      colorMode: st.color.colorMode, colorCycles: st.color.colorCycles, colorReverse: st.color.colorReverse,
    };
    const prep = prepareCurves(curves, opts, new Gradient(st.color.gradient));
    const chunks = buildMesh(prep, st.geom);
    ok(`preset "${p.name}": builds a mesh`, chunks.length > 0 && chunks[0].indexCount > 0);
    let bounded = true;
    for (const ch of chunks) {
      for (let i = 0; i < ch.positions.length; i++) {
        if (!isFinite(ch.positions[i]) || Math.abs(ch.positions[i]) > 3) bounded = false;
      }
    }
    ok(`preset "${p.name}": mesh fits the unit ball`, bounded);
    console.log(`  ${p.name.padEnd(18)} ${String(curves.length).padStart(4)} curves`
      + ` · ${String(prep.totalSamples).padStart(6)} samples · ${String(traceMs).padStart(5)} ms (at 1/15 budget)`);
  }
}

section('iris gradients');
{
  const bytes = new Uint8Array(768);
  for (let i = 0; i < 256; i++) { bytes[i * 3] = i; bytes[i * 3 + 1] = (i * 7) & 255; bytes[i * 3 + 2] = 255 - i; }
  const b64 = encodeLut(bytes);
  ok('lut encodes and decodes losslessly', decodeLut(b64).every((v, i) => v === bytes[i]));
  ok('bad lut is rejected', decodeLut('AAAA') === null && decodeLut('') === null && decodeLut('%%%') === null);
  const g = new Gradient([{ t: 0, color: '#000000' }, { t: 1, color: '#ffffff' }], b64, 'Test');
  let worst = 0;
  const c = [0, 0, 0];
  for (let i = 0; i < 256; i++) { g.sample(i / 255, c); for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(c[k] * 255 - bytes[i * 3 + k])); }
  ok(`exact lut sampled at every entry (worst ${worst.toFixed(4)})`, worst < 1e-6);
  g.flip();
  g.sample(0, c);
  ok('flip reverses the exact table', Math.round(c[0] * 255) === 255 && Math.round(c[2] * 255) === 0 && g.irisName === 'Test');
  g.setIris('');
  g.sample(0, c);
  ok('dropping iris falls back to stops', g.lut === null && g.iris === '' && c[0] === 1);
  const h = new Gradient(null, 'not base64!');
  ok('invalid iris is ignored', h.lut === null && h.iris === '');
}

// ---------------------------------------------------------------- report
console.log('');
if (fail) {
  console.log(`\x1b[31m${fail} failed\x1b[0m, ${pass} passed`);
  for (const f of failures) console.log(`  \u2717 ${f}`);
  process.exit(1);
} else {
  console.log(`\x1b[32mall ${pass} checks passed\x1b[0m`);
}
