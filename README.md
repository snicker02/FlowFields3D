# Flow Fields 3D

Traces streamlines through three-dimensional vector fields and extrudes them
into shaded ribbons, tubes or lines. It is the spatial counterpart to
[FlowFieldsPlotter](https://snicker02.github.io/FlowFieldsPlotter/) — the same
even-spacing, seeding and pen-layer ideas, applied to fields that curl through
a volume instead of across a page.

WebGL1, ES modules, no dependencies, no build step.

## Running it

Because it uses ES modules, opening `index.html` from the filesystem will not
work — browsers refuse module loads over `file://`. Serve the folder:

```sh
python3 -m http.server 8000     # or: npm run serve
```

then open `http://localhost:8000`. On GitHub Pages it works as-is: push the
repo, enable Pages on the branch root, done.

## Simple, My setup and Full

Three buttons at the top choose how much of Flow Fields 3D you see. They never change the picture.

- **Simple** (the first visit starts here) always has the same few buttons: **Looks** (every preset
  as a picture), **More like this** (eight variations to pick from), **Evolve** (a small change),
  **Surprise me** (a brand-new picture), **Reset view** once you have moved, **Save**, **Undo** and
  **Redo**, plus the theme, shelf, fullscreen and help buttons. Changes never wait for Apply here.
- **My setup** starts as a copy of Simple. Press **Add or remove** and tick the settings you want.
- **Full** has everything described below. **Looks as pictures** and the **Mutation grid** are under Start.

## The pipeline

```
analytic vector field
  → symmetry fold, domain warp, second-field blend, swirl and drift
  → RK4 unit-speed integration (optionally evenly spaced)
  → auto-fit into the unit ball
  → rotation-minimising frames
  → ribbon / tube / line extrusion, coloured per sample
  → chunked 16-bit draw calls
```

Integration is **unit-speed**: the step is a distance along the curve rather
than a step in time, so samples come out evenly spaced no matter how fast the
field runs there. That is exactly what extrusion wants, and it is why fast and
slow regions get the same ribbon quality. The raw speed is kept per sample for
colour and width.

Frames come from the double-reflection method (Wang et al. 2008), not from
Frenet frames. Frenet frames flip 180° through an inflection point, which puts
a visible crease in a ribbon; rotation-minimising frames do not.

After tracing, everything is fitted into the unit ball. That is why the Lorenz
attractor (span ≈ 60) and the gyroid (span ≈ 1) can share one camera, one set
of light settings and one ribbon width.

## Phones and confirm mode

**Confirm changes before applying** (in the toolbar / *Start* tab, on by default): retracing
thousands of streamlines on every slider step is slow, above all on a phone. With it on,
trace- and geometry-level edits wait for **⏎ Apply changes** (or Enter); colour, light and
camera stay live, and Retrace, Shuffle and presets act at once. The choice is remembered.

**Desktop and phones share one set of controls (2.0.0, snicker-kit).** On desktop a section
rail on the left opens *Start* (preset, Retrace, Shuffle, SVG, OBJ, Video, settings files) and
each panel section as a floating palette over the view; fields can be starred to a strip at the
bottom. The top bar holds Theme, Open (image), Export (any width × height, PNG/JPG/WebP, rendered
in tiles with the Export section's supersample), Undo/Redo, Random (Shuffle), Reset (first
preset), Apply, Retrace and the Shelf. On a phone the kit docks the view at the top (left in
landscape) with one tab per section under it. One finger orbits, two fingers pan, pinch zooms.

## Changelog

- **2.1.0** — **Simple, My setup and Full**: three buttons at the top choose how much of the app you see, from a few big buttons to every setting.
  - **Looks** shows every preset as a picture, **More like this** and **Evolve** change what you have, and **Surprise me** makes a brand-new picture.
  - Full gains the mutation grid (3 × 3 or 4 × 4, any strength).
  - Fix: the buttons are no longer yellow with hard-to-read white text, Undo covers Retrace, and tall phone views no longer cut the picture off at the sides.
  - The Aurora preset no longer burns out to white.
- **2.0.1** — Survives GPU context loss: the renderer rebuilds, re-uploads the ribbons and any image texture, and restarts refinement when the browser restores the context (common on phones after switching apps).
- **2.0.0** — Shared desktop controls (snicker-kit); the app's own phone tabs (`src/ui/tabs.js`)
  are replaced by the kit's. Long labels get full-width fields. Export menu replaces the PNG
  button and the PNG size fields (the `p` key still uses them).

## Fields

26 of them, each with its own parameters:

| Group | Fields |
| --- | --- |
| Noise | Curl noise, Curl noise on shells, Kraichnan turbulence, Image contours |
| Analytic | ABC flow, Taylor–Green vortex, Helical shear, Double gyre |
| Attractor | Lorenz, Rössler, Thomas, Aizawa, Halvorsen, Dadras, Chen–Lee, Sprott linz-F, Four-wing |
| Topology | Hopf fibration, Vortex filaments, Spherical harmonic swirl, Inversive swirl |
| Physical | Magnetic dipoles, Orbital wells, Toroidal flux surfaces |
| Lattice | Minimal-surface flow (gyroid, Schwarz P, diamond, Neovius), Surface flow |

Curl noise is the curl of an fBm vector potential, so it is divergence free and
streamlines neither bunch up nor thin out. Vortex filaments evaluate a
regularised Biot–Savart integral over rings, torus knots, helices, linked rings
or a random tangle — it is the slowest field here and the one worth the wait.

**Kraichnan turbulence** is a sum of random Fourier modes with every amplitude
perpendicular to its own wavevector. That makes the divergence exactly zero by
construction — ∇·(A cos(k·x)) = −(A·k) sin(k·x), which vanishes when A ⊥ k —
rather than approximately zero via a curl taken by finite differences. Log-uniform
wavenumbers give every octave the same mode count, and the spectral slope is a
slider. Eddies nested at every scale, not noise smoothed at one frequency.

**Toroidal flux surfaces** has no velocity component along the minor radius, so
that radius is conserved and every streamline stays on its own torus. A rational
ratio of toroidal to poloidal winding closes into a loop; an irrational one
wanders the surface forever and fills it densely. One slider takes you from a few
rings to a solid shell of thread, and the shear term varies the winding across
the surfaces.

**Surface flow** projects curl noise onto the tangent plane of a distance field
so the streamlines hug a surface rather than filling the volume. The projection
alone is not enough — integration error accumulates off the surface and the
curves peel away — so a term proportional to the distance pulls them back. That
is what "stick" is: at 0 the worst drift is 0.094, at 3 it is 0.034.

**Image contours** samples a loaded picture's luminance, takes the gradient in a
chosen plane and turns it 90°, so streamlines follow the contours of a
photograph. Climbing the gradient instead runs straight up the brightness. With
no image loaded it degrades to a plain drift rather than an error.

A second field can be mixed in by interpolation, addition or **cross product**;
the cross product makes streamlines run along the intersection of the two
flows, which is where a lot of the weaving comes from.

Ten symmetry modes fold the domain — mirror, octant, octahedral, tetrahedral,
3/5/6-fold rotation, sphere inversion. Folds accumulate an orthogonal matrix and
map the velocity back through its transpose, so a folded field is genuinely
equivariant rather than just mirrored-looking.

## Fractalize

Two different senses of the word, on separate controls, usable together.

**Fold** applies an iterated map to the sample point before the field is read:
Amazing Box, Sierpinski, Menger cross, kaleidoscopic IFS, or an Apollonian
lattice-and-inversion. Every operation used is a *similarity* — reflection,
rotation, uniform scale, sphere inversion — so the Jacobian of the whole fold is
a scaled orthogonal matrix, and the velocity pulls back exactly as `Mᵀv`. That
matters: it means a streamline traced in world space is the exact preimage of a
streamline of the unfolded field, rather than something that merely looks
folded. The tests check this directly, by stepping the world point along `Mᵀu`
and confirming the folded point moves along `u` (worst case 1 − cos ≈ 3e-10).

Every fold is also continuous — box folds reflect at the plane they test, sphere
folds match from both sides — so streamlines bend at fold surfaces but never
jump. The fixed iteration count is what buys that; escape-time iteration would
tear the field along the escape boundary.

One deliberate deviation: a true Mandelbox adds the *original* point each
iteration, which makes the Jacobian `s·J + I` — not a similarity, and the clean
pullback is lost. This uses a constant offset instead, the Amazing Box form.

Raising iterations or fold scale puts the structure at `scale^iterations` of its
usual size, so the step size is divided by the same factor automatically
(capped at 16×). Without that, turning up "iterations" makes the picture worse
rather than finer — the tracer strides straight past the detail it just created.
Expect shorter streamlines from the fold presets: folding brings distant curves
into the same neighbourhood, so the even-spacing test retires them sooner.

**Octaves** sums the field over self-similar scales instead,
`v(p) = Σ aⁱ Rᵢᵀ f(bⁱ Rᵢ p)`. Each term is a rotated, scaled pullback, so a
divergence-free field stays divergence free — verified against ABC flow, whose
divergence is analytically zero. It costs one field evaluation per octave, which
on curl noise is the most expensive thing in the app.

## Controls

Drag to orbit, wheel to zoom, shift-drag or right-drag to pan, pinch on touch.

| Key | |
| --- | --- |
| `R` | retrace |
| `Space` | shuffle (new seed and a nudge to the parameters) |
| `H` | hide the panel |
| `P` | save a PNG |

The panel is grouped as Field, Fractal, Second field, Streamlines, Ribbons,
Colour, Light and air, Motion and camera. Ribbons offer 7 width modes and 9 colour
modes (along the curve, per curve, speed, curvature, height, depth, radius,
direction, random), driven by a gradient you can edit — drag stops, click to
add, double-click to remove, or start from one of 10 presets.

Work is split into three levels so the app only redoes what changed: **draw**
(uniforms only), **geom** (re-extrude the same curves), **trace** (re-integrate).
Tracing runs in time slices from the animation loop, so the UI stays live and
you get a progress bar. While a slider is being dragged the tracer drops to a
draft budget and snaps back on release.

Two animations, both free. The **flow pulse** is a travelling highlight computed
in the fragment shader. **Travel** goes further and reveals only a moving window
of each curve — comet, dashes, or a wipe that draws the curve and repeats. A
streamline is the path a particle takes through the field, so walking a window
along it is not a decoration: it is the motion the field describes. Controls for
trail length, speed, dash count, per-curve stagger, tail softness and head glow.

Both cost one uniform per frame, because the geometry never changes and nothing
re-traces.

Travel is a *cutout*, not a transparency: the window is fully opaque through its
middle and the shader discards everything outside it, so only the tail edge is
partial. That distinction turned out to matter. Treating travel like glass —
giving up depth writes — meant a curve's own far side painted over its near side
in index order, and per-curve sorting cannot help there, because the overlap is
inside a single curve. On a coiled tube it showed as fine combing wherever the
tube crossed itself. Keeping depth writes on fixed that and revealed the other half of the problem:
a half-transparent fringe that writes depth hides whatever is behind it, which
showed as hard bars once the tail got long. Splitting it into an opaque core
pass and a blended fringe pass fixed that, and left a third: a closed form
blending through its own far wall. Back-face culling looked like the answer and
was worse — the side quads are non-planar wherever the frame rotates, so seen
nearly edge-on one of each quad's two triangles faces away and gets culled while
its twin survives, sawtoothing the whole form.

Three fixes, three new artifacts, all from the same root cause: a blended tail
is order-dependent, and no amount of sorting fixes overlap *within* one curve.

So nothing is blended at all by default. **Dithered transparency** keeps or
drops each fragment whole against an interleaved-gradient-noise threshold — a
stochastic cutout. Every surviving fragment is opaque, so depth writes stay on
and nothing depends on draw order: no self-overlap, no sorting, no culling, no
passes. It applies to the travel tail, to glass, and to any opacity below 1;
translucency dissolves into a stipple that resolves to a smooth result under
antialiasing, and cleanly at export resolutions where supersampling is doing the
work anyway. Turning it off restores the blended paths, which are slightly
smoother at 1x and carry the ordering caveats above.

Additive is the exception and never needed any of this: adding is commutative,
so its result does not depend on draw order. It gives up depth writes on
purpose.


What is *not* animated is field evolution. Several fields take `time`, but
changing it re-integrates every streamline, which is a frame-sequence job rather
than a realtime one.

## Iris gradients

Under the palette editor, **Iris…** opens the shared
[Iris](https://snicker02.github.io/Iris/) gradient library and **🎲 Iris** rolls a
random one. A picked gradient is used exactly — all 256 entries, stored in the
state, saves and undo — and shows as `Iris · name` in the palette select; its
stops are a reduced, editable copy, and editing any stop drops back to plain
stops (Flip keeps it exact). **Save to Iris** puts the current palette into the
library for the other apps. Since 0.5.0.

## Images

Load an image with the **Image** button. It is read once and used two ways.

**As a field.** The image is projected into the volume — on a plane in XY, XZ or
YZ, or wrapped spherically or cylindrically — and its luminance read back at any
3D point. That scalar drives where seeds land (Seed bias), how wide a ribbon is
(width mode "By image"), and where a sample sits on the gradient (colour mode
"Image luminance"). This is the 3D counterpart of the image-driven density in
the 2D plotter. Coverage, offset, contrast, gamma and invert frame it, and
because coverage is a fraction of the domain, the same settings frame the same
way whatever field is loaded.

Seed weighting has a **minimum density** floor, and it matters: at zero, dark
regions get no seeds at all, so the picture loses its darks entirely rather than
rendering them sparsely. Acceptance is decided by hashing the seed position
rather than by a running generator, so the same image gives the same seeds every
trace instead of reshuffling on each rebuild.

**As a texture.** Set Texture to "Loaded image" and it wraps along and across
the ribbon. It is redrawn onto a power-of-two canvas first, because WebGL1 only
wraps and mipmaps power-of-two textures and most drivers express that by
sampling black rather than by complaining.

## Undo

Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y to redo. Sixty steps.

Snapshots are serialised state rather than shallow copies — the state is nested,
and a shared sub-object would let an edit reach back and rewrite its own
history. Changes are coalesced on a short timer, so dragging a slider is one
undo step rather than two hundred. Shuffle, presets and loading a file all push
a step, which is the point: shuffle is meant to be pressed carelessly.

## Confinement volumes

A signed distance field decides where streamlines may exist: sphere, box,
rounded box, cylinder, torus, capsule, octahedron, cone, and gyroid or Schwarz
shells. Seeds outside are rejected, candidate seeds from the even-spacing pass
are filtered, and a curve stops at the surface. Sizes are fractions of the field
domain, so a volume means the same thing whichever field is loaded, and
inverting gives the exact complement — flow around a shape rather than inside
it.

These are distance *estimates*, not exact distances. That is fine here: the
tracer only ever asks for the sign. The tests confirm no sample of any traced
curve sits outside its volume, for every shape.

Thin shells reject most seeds, so seeding oversamples and retries rather than
returning a nearly empty scene.

## Materials and texture

Three materials. **Satin** is the original hemisphere-ambient shading.
**Mirror** reflects the view vector into the same sky/ground environment the
ambient term already uses, tinted by the ribbon colour, with a Fresnel-weighted
falloff to raw environment at grazing angles. **Glass** keeps a dimmed
transmitted term, adds the environment weighted by Fresnel, and drives its own
alpha from the same term so faces are transparent and edges are not.

There is no cube map and no scene sampling — a WebGL1 single pass has neither.
The environment is analytic, which is why it costs nothing and why it will not
show you one ribbon reflected in another. The reflection is taken back into
world space (by multiplying the reflection vector on the *right* by the normal
matrix, which transposes it) so the mirror stays put while you orbit, rather
than sliding around like a matcap.

One bug worth recording, because it looked like a rendering problem and was not:
each curve's index range was recorded *before* the chunk-overflow check, so the
first curve in every chunk after the first stored an offset belonging to the
previous chunk and a negative length. The depth sort then skipped those indices
and wrote a short buffer, leaving the tail as degenerate triangles — thin gaps
cutting across the ribbons, visible only once transparency turned sorting on. On
the old code an 80-curve tube scene left 358,200 indices unwritten. The tests now
force several chunks in every form and check the ranges tile each one exactly.

Transparent draws — glass, additive, or any opacity below 1 — are sorted back
to front by curve. Curves, not triangles: a per-triangle sort is the correct
answer and far too slow per frame, while no sort at all lets overlapping glass
ribbons pick a winner arbitrarily. Sorting whole curves fixes the case that
actually shows, one ribbon in front of another, and leaves a single curve's
self-overlap to the depth buffer. The sort key is quantised so a slow orbit does
not rebuild index buffers every frame, and it can be switched off.

Seven procedural textures — cross bands, lengthwise stripes, checker, weave,
dots, grain, diagonal hatch — with controls for repeats along and across,
depth, and edge softness. They need a coordinate across the form as well as
along it, so vertices now carry three parameters instead of two: arclength, a
per-curve random, and an edge-to-edge coordinate that also wraps a tube or box.
The per-curve random offsets each pattern so neighbouring ribbons do not line up
into one sheet.

Every pattern is built from sines and `smoothstep` rather than `step` and
`fwidth`. Derivatives need `GL_OES_standard_derivatives`, which WebGL1 does not
promise, and a hard step on a ribbon a few pixels wide aliases into noise.

## Fog

Fog is measured from the **near edge of the subject**, not from the world
origin. The geometry is always auto-fitted into the unit ball, so that edge sits
at (camera distance − 1) whichever field is loaded and however far out the
camera is.

This was wrong at first and worth recording. An absolute start distance meant
the nearest ribbon already carried fog — at the default camera, 14.8% before the
depth cue even began, so most of the effect was a flat wash and only 23
percentage points were left to read as distance. Worse, it meant something
different at every zoom: at a camera distance of 1.2 the start sat beyond the
front half of the scene entirely, so that half clamped to zero fog and the back
reached 19%. Pushing the density slider made the whole image milky instead of
making the back recede.

`fogBegin` is now a fraction of the scene's own two-unit depth: 0 starts the
fade exactly at the front of the subject, 1 pushes it past the back and switches
fog off. The front is unfogged at every zoom level and the same settings give
the same picture whether the camera is at 1.2 or at 12 — both are tested.

One thing no amount of fog maths fixes: if the fog colour matches the
background and both are near-black, fog reads as *dimming*, not as atmosphere.
Distance fading to the background colour is physically right, but it only looks
like haze when the fog is lighter than the things it is hiding. For visible
atmosphere, set the fog colour lighter than the ribbons, or turn on the sky
model, where the in-scatter term already tints the haze toward the sun.

## Strand shading

A streamline ribbon is a fibre, and a fibre's highlight runs **along its
length**, not around a surface normal — the normal of a thin strand is barely
defined in the direction that matters, which is why Blinn-Phong makes these read
as plastic tubing. Kajiya-Kay replaces the half-vector term with one built from
the tangent, and it is the reason hair and brushed metal look like hair and
brushed metal.

Vertices now carry the curve direction, so the shading has a tangent to work
with. There are two lobes: a tight primary, and a second shifted the other way
and tinted by the strand's own colour, which is the cheap stand-in for light
that entered the fibre and came back out. Strand diffuse is brightest side-on to
the light, the way a cylinder actually scatters, and it does not collapse where
the normal is unreliable. Anisotropy at 0 restores the old Blinn-Phong exactly.

## Occlusion

Measured from the geometry, not from a shadow map or from the screen.

A shadow map is the wrong instrument for this scene, and trying it is what made
the first ray-tracing pass look worse rather than better. At a 1024 map over the
unit ball each texel is about 0.0025 across, and these ribbons are 0.006 to
0.012 wide — two to five texels. Geometry that thin cannot shadow itself
coherently; jittering the light just turns the failure into flicker that
averages to mush.

But the tracer already knows where every strand is. So every sample is dropped
into a uniform grid and each one asks how crowded its neighbourhood is, with a
smooth falloff so occlusion does not jump as a neighbour crosses the radius. The
result is exact for filaments, free at render time, and has no noise to converge
away. A curve's own neighbours are excluded out to a few samples, or the measure
would be reporting the integration step size.

Both sides are thinned — a fixed budget of occluders and of probe points, with
the values interpolated between probes — which keeps it near a second whatever
the scene size, against six and rising if every sample is tested against every
other. The output is normalised against the densest point in the scene, so a
setting means the same thing at 200 curves or 4000, and so the thinning cannot
change what it looks like.

The cost is in memory: vertices now carry a tangent and an occlusion value, so
they are 64 bytes rather than 48. The practical ceiling moves from about 3
million vertices to about 2.3 million.

## Progressive refinement

The geometry here is a mesh of millions of triangles, so it is rasterised, not
ray traced — and that turns out not to be what matters. What makes a ray traced
image look the way it does is mostly that lighting, lens and anti-aliasing are
all *integrals*, estimated by averaging many randomised samples rather than
approximated in one pass. That part transfers exactly, and it is what
**Progressive refinement** does: one sample per frame, folded into a running
mean, restarting whenever anything changes.

Each sample jitters four things independently:

- **The pixel**, by a sub-pixel offset. Averaged, this is exact anti-aliasing of
  every edge in the image rather than a post-process guess.
- **The lens**, across an aperture, re-aiming at the focus plane each time. This
  is a real thin lens: everything at the focus distance stays put while
  everything else smears, so the defocus converges instead of being blurred, and
  near and far objects occlude each other correctly inside the blur.
- **The sun**, inside its own angular radius. The penumbra width comes from the
  sun's size, not from a filter kernel.
- **The sky**, one direction per sample, uniformly over the sphere. The cosine
  and the factor of four are the estimator, and it averages to exactly 1 for an
  unoccluded white sky — the same value as the hemisphere ambient term it
  replaces — so turning it on changes the occlusion, not the overall level.

Visibility comes from a shadow map rather than a cast ray, which is the one
place the analogy stops. Because the scene is auto-fitted into the unit ball
before it is drawn, that map's orthographic box is always the same known size:
no cascades, no frustum fitting, nothing to get wrong. Front faces are culled
while rendering it, so a closed tube's far wall is the depth that gets compared
against — which is most of what stops a ribbon shadowing itself into stripes.

The sample sequence is Halton, indexed by sample number alone. That makes a
given sample identical on every machine and, more usefully, identical in every
tile of a big export, so a refined export has no visible seams. Accumulation is
a running mean weighted 1/(n+1) rather than a sum, which keeps the buffer in
range without needing a float render target — WebGL1 cannot promise one. An
8-bit buffer quantises that increment to nothing once n gets large, so the
accumulator dithers; without it the image stops converging in flat areas and
bands instead.

Tone mapping happens once at the end, after accumulation, so highlights are
averaged in linear light and compressed once rather than clipped per sample.

Refinement is off by default, and while anything is animating it restarts every
frame — it is for still images.

A caution learned the hard way: on dense filament scenes, **sky light and sun
shadows are usually not the parts worth turning on**. The sky estimator takes
one direction per sample for the whole scene, so about half the samples
contribute nothing to any given normal, and in a tangle almost everything is
occluded anyway — it converges slowly toward a darker, muddier image. The
anti-aliasing and the depth of field are the parts that earn their place here.
For occlusion, use the baked measure above; it is better suited and instant.

## Atmosphere and environment

**Sky model**: zenith, horizon and ground colours, a sun disc with a soft limb
and a forward-scattering halo, and a haze control that widens the horizon band.
One function, pasted into both programs, so the sky the background draws, the
sky a mirror reflects, and the sky that lights the geometry are the same thing
rather than three that drift apart. The background rebuilds a view ray per pixel
from the camera basis, which keeps it correct when a big export is rendered one
tile at a time.

Fog gains **sun in-scatter** when the sky is on: haze looking toward the sun is
brighter and takes the sun's colour, which is what gives distance depth instead
of a flat wash.

The old flat gradient is still there and is still the default, so every existing
preset looks exactly as it did.

## Export

- **PNG** — at any size up to 300 megapixels, through the same render path as
  the screen. Sizes include 4K through 12K, square 4096/8192, A3, A2 and
  16 x 20in at 300 dpi, plus a custom width and height. Anything larger than one
  tile is rendered in pieces and composited, because a 12K frame is 75
  megapixels before supersampling and no WebGL context will hand that over in
  one buffer. Each tile is drawn through its own slice of the *same* frustum, so
  the camera never moves between them and the seams are exact. The background
  gradient and vignette are told which part of the picture they are covering, or
  they would restart in every tile. Supersampling (1-4x) is applied on top and
  resolved per tile.
- **SVG** — projected vector output with painter ordering, perspective stroke
  width, depth fade, and colour-quantised pen layers carrying `inkscape:label`
- **OBJ** — the extruded mesh
- **Video** — a looping turntable, MP4 (H.264) or WebM (VP9/VP8), with controls
  for length, frame rate, camera turns, flow cycles and bitrate. Frames are
  stepped by hand through `captureStream(0)` and `requestFrame()` rather than
  sampled off a wall clock, so one rendered frame becomes exactly one video
  frame and a slow scene produces a smooth clip instead of a stuttering one. The
  animation clock is the frame index, so the same settings give the same clip on
  any machine, and a whole number of turns and cycles means the last frame lands
  where the first began.

  MP4 in MediaRecorder is recent and not universal — Chrome has it, Firefox does
  not. Asking for a format the browser will not encode reports that and names
  what it does offer, rather than quietly handing back a WebM with an .mp4
  extension. Field evolution is not animated: changing `time` needs a full
  retrace per frame, which is a frame-sequence job rather than a realtime one.

- **JSON** — the full state, to reload later

SVG and the shaded view are generated from the same prepared-curve stage, so
they cannot disagree about what is on screen.

## Checks

```sh
npm run check      # or: bash tools/check.sh
```

Three gates:

1. every source file parses, including the DOM-only ones
2. `tools/test.mjs` — 2400+ assertions with no browser: divergence of the curl
   noise, RK4 convergence order, equivariance of the symmetry and fractal
   folds,
   orthonormality of the frames, spatial hash against brute force, index bounds
   and chunking for every geometry × colour mode, SVG well-formedness, and every
   preset run end to end through the real pipeline
3. `tools/glsl.py` — compiles and links the shaders on a headless OpenGL ES 2.0
   context, which is the same profile WebGL1 exposes. Needs `pip install
   PyOpenGL` and Mesa; skipped with a note if they are missing. A deliberately
   broken shader is included, and the run fails if the driver accepts it.

## Parallel tracing

Streamlines are independent, so the seeds are dealt out across
`hardwareConcurrency - 1` workers (capped at eight). Each worker rebuilds the
*same* evaluator from the same serialised config and takes every Nth seed, which
makes the parallel result identical to the single-threaded one rather than
merely similar.

Two things are deliberately not sharded. Even spacing is sequential by
construction — its whole mechanism is a shared spatial hash that every curve
reads and writes as it goes, plus candidate seeds spawned from finished curves —
so it falls back to the time-sliced tracer on the main thread. And traces under
64 seeds are not worth the message round trip.

Closures cannot cross to a worker, so the volume test and the image seed
weighting are sent as config and rebuilt on the other side; the image goes over
as its raw luminance rather than being decoded twice. If module workers are
unavailable — opening the page over `file://`, mostly — the first failure falls
back permanently for the session rather than retrying every trace.

## Performance

Trace times on a slow headless CPU, at full preset budgets: most land between
0.1 and 3.5 seconds, with vortex filaments the outlier because Biot–Savart is
O(curves × samples × segments). Geometry rebuilds are 0.1–0.9 s. If you push the
curve count and step count up, the numbers scale about linearly; the progress
bar will tell you what you have asked for.

Big exports are the other place to be careful: 12K at 4x supersample renders
1.2 billion pixels of geometry and takes a while, with a progress bar per tile.
The status line reports the finished file size.

Memory is the other budget. A tube at 6 sides costs six vertices per sample, and
vertices carry position, normal, colour and parameters. Around 3 million
vertices is where an ordinary GPU starts to complain — the status bar reports
the count.

## License

MIT — see [LICENSE](LICENSE).

---

Created with help from Claude AI.

## Shared image shelf

The **⇄ Shelf** button opens the image shelf shared by all apps on [snicker02.github.io](https://snicker02.github.io/#shelf). It stores images in this browser only (IndexedDB), and every app on the site can read the same shelf.

- **Save current** puts the current view on the shelf.
- **Send to ↗** opens another app in a new tab with the image already loaded.
- **Load here** brings a shelf image into this app to drive density, colour or texture, the same as the Image button. Opening the app with `?shelf=<id>` does the same on start, which is how Send to works.

The shelf code lives in [`snicker02.github.io/shared/bridge.js`](https://github.com/snicker02/snicker02.github.io/blob/main/shared/bridge.js). If it can't load (for example when you're offline), the app works as before and the button is hidden.

## UI themes & export file names

- **Theme picker** (the ◐ button, bottom-left; a tab on the view edge on phones): Default, Dark, Grey, Midnight, Light, Sepia, Contrast. The choice is shared by every snicker02 app, so you only pick it once.
- **Image and video exports** are named `Flow Fields 3D YYMMDDHHmm.<ext>` (png, jpg, webm, mp4…); a second export in the same minute gets ` 2` added.
- Both come from the shared `snicker-ui.js`.
