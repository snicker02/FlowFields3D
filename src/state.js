// state.js — one flat, JSON-serialisable object holds everything. Presets,
// .json save/load and the URL hash all round-trip through this, so any new
// control only has to be added here once.

import { FIELD_BY_ID, defaultParams } from './engine/fields.js';
import { GRADIENT_PRESETS } from './engine/palette.js';

export const STATE_VERSION = 1;

export function defaultState() {
  return {
    version: STATE_VERSION,

    field: {
      fieldA: 'curl',
      paramsA: defaultParams(FIELD_BY_ID.curl),
      fieldB: 'shear',
      paramsB: defaultParams(FIELD_BY_ID.shear),
      blend: 0,
      blendMode: 0,           // 0 lerp, 1 add, 2 cross
      symmetry: 0,
      fractal: {
        mode: 0,              // see FOLD_MODES
        iterations: 3,
        scale: 1.2,
        foldLimit: 1,
        minRadius: 0.5,
        fixedRadius: 1,
        offsetX: 1, offsetY: 1, offsetZ: 1,
        spin: 0,
        tumble: 0,
        octaves: 1,           // self-similar summation of the field itself
        lacunarity: 2,
        gain: 0.5,
        octaveSpin: 37,
      },
      image: {
        enabled: false,       // becomes usable once an image is loaded
        projection: 0,        // see PROJECTIONS
        scale: 0.9,           // fraction of the domain the image spans
        offsetU: 0,
        offsetV: 0,
        contrast: 0,
        gamma: 1,
        invert: false,
        seedPower: 1.5,       // how hard luminance biases where seeds land
        seedFloor: 0.05,      // dark areas never go completely empty
      },
      volume: {
        shape: 0,             // see VOLUME_SHAPES
        size: 0.75,           // fraction of the domain
        thickness: 0.25,
        round: 0.1,
        frequency: 4,
        invert: false,
      },
      warp: 0,
      warpScale: 1.2,
      swirl: 0,
      drift: 0,
      domain: 1.6,
      time: 0,
      noiseSeed: 1337,
    },

    trace: {
      seedMode: 0,
      seedCount: 700,
      maxCurves: 900,
      seedRadiusFrac: 0.9,
      stepFrac: 0.012,
      maxSteps: 380,
      minSteps: 14,
      bidirectional: true,
      boundsFrac: 2.4,
      minSpeed: 1e-5,
      integrator: 0,          // 0 RK4, 1 Euler
      even: true,
      dSepFrac: 0.055,
      dTestRatio: 0.55,
      seed: 20260903,
      jitter: 0.2,
    },

    geom: {
      geomMode: 0,            // 0 ribbon, 1 tube, 2 line, 3 box
      caps: true,             // close the ends of tubes and boxes
      width: 0.012,
      widthMode: 1,
      widthAmount: 0.6,
      taperPower: 0.45,
      twist: 0.6,
      twistNoise: 0,
      streamribbon: false,    // let the flow's own vorticity drive the twist
      vorticityGain: 1,
      sides: 6,
      aspect: 0.4,
      smoothIters: 1,
      smoothStrength: 0.5,
    },

    color: {
      colorMode: 0,
      colorCycles: 1,
      colorReverse: false,
      preset: 'Ember',
      gradient: GRADIENT_PRESETS.Ember.map((c, i, a) => ({ t: i / (a.length - 1), color: c })),
      iris: '',               // exact Iris-library gradient (base64 RGB×256), '' when unused
      irisName: '',
    },

    look: {
      bgTop: '#0d1017',
      bgBottom: '#04050a',
      vignette: 0.55,
      lightDir: [0.4, 0.75, 0.55],
      lightColor: '#fff2df',
      skyColor: '#8fb6ff',
      groundColor: '#2a1c2e',
      ambient: 0.55,
      specular: 0.35,
      shininess: 28,
      rim: 0.35,
      fogColor: '#05070c',
      fogDensity: 0.35,
      fogBegin: 0,            // 0..1 across the scene's own depth, not world units
      flowFreq: 3,
      flowStrength: 0,
      flowSpeed: 0.35,
      flowPhase: 0,
      opacity: 1,
      exposure: 1.05,
      renderMode: 0,          // 0 shaded, 1 additive, 2 flat
      cull: false,
      autoRotate: 0,
      travelMode: 0,          // 0 off, 1 comet, 2 dashes, 3 wipe
      travelLength: 0.25,
      travelSpeed: 0.25,
      travelPhase: 0,
      travelSoft: 0.6,

      travelStagger: 1,
      travelCount: 4,
      travelGlow: 0.8,
      // Strand shading. A streamline ribbon is a fibre, so it wants a fibre's
      // highlight: along the tangent, not around the normal.
      strand: 0.8,
      strandExp: 48,
      strandShift: 0.12,
      strandSheen: 0.6,
      strandDiffuse: 0.5,

      // Occlusion measured from the geometry at build time.
      occlusion: 0.75,
      occlusionRadius: 0.06,   // fraction of the fitted unit ball
      occlusionStrength: 1,

      // Progressive refinement. Off by default: it changes how the viewport
      // behaves, and an existing preset should look like it always did.
      rtEnabled: false,
      rtSamples: 192,
      rtAperture: 0,          // 0 = pinhole, no defocus
      rtFocus: 0,             // 0 = focus on whatever the camera orbits
      rtSunShadow: true,
      rtSunSoftness: 1.5,     // the sun's angular radius, in degrees
      rtSkyLight: true,
      rtShadowSize: 1024,
      rtBias: 0.0025,

      // Atmosphere and environment.
      envMode: 0,             // 0 the old vertical gradient, 1 the sky model
      skyZenith: '#2a4a86',
      skyHorizon: '#b8cde0',
      skyGround: '#1a1510',
      sunColor: '#fff0d6',
      sunSize: 1.5,
      sunIntensity: 6,
      haze: 0.35,
      inscatter: 0.6,
      toneMap: 0,             // 0 none, 1 filmic, 2 Reinhard
      outExposure: 1,

      dither: true,           // stochastic cutout for every translucency
      sortDepth: true,
      material: 0,            // 0 satin, 1 mirror, 2 glass
      texMode: 0,             // 0 none, 1 bands, 2 stripes, 3 checker, 4 weave, 5 dots, 6 grain, 7 hatch
      texScale: 12,
      texRepeat: 3,
      texAmount: 0.5,
      texSoft: 0.35,
      videoFormat: 'auto',    // auto | mp4 | webm-vp9 | webm-vp8
      videoSeconds: 8,
      videoFps: 30,
      videoTurns: 1,          // camera revolutions across the clip
      videoFlowCycles: 2,     // flow-highlight cycles across the clip
      videoTravelCycles: 1,   // travel loops across the clip
      videoQuality: 16,       // Mbit/s
      exportSize: 1,          // index into EXPORT_SIZES
      exportWidth: 6000,
      exportHeight: 4000,
      supersample: 2,
    },

    camera: { yaw: 0.75, pitch: 0.3, dist: 3.2, fov: 42, target: [0, 0, 0] },
    home: null,               // the camera the picture was picked with, for Reset view
  };
}

/** Deep merge that never introduces keys the defaults do not have. */
export function mergeState(base, patch) {
  if (!patch || typeof patch !== 'object') return base;
  for (const k of Object.keys(patch)) {
    const v = patch[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) {
      mergeState(base[k], v);
    } else if (v !== undefined) {
      base[k] = Array.isArray(v) ? v.slice() : v;
    }
  }
  return base;
}

/** Ensure params objects match the currently selected fields. */
export function reconcileFieldParams(state) {
  for (const slot of ['A', 'B']) {
    const f = FIELD_BY_ID[state.field['field' + slot]];
    if (!f) { state.field['field' + slot] = 'curl'; }
    const field = FIELD_BY_ID[state.field['field' + slot]];
    const cur = state.field['params' + slot] || {};
    const next = defaultParams(field);
    for (const k of Object.keys(next)) if (typeof cur[k] === 'number') next[k] = cur[k];
    state.field['params' + slot] = next;
  }
  return state;
}
