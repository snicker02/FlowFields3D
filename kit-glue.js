/* Flow Fields 3D on snicker-kit, the shared snicker02 desktop controls (its own copy in kit/, with the Simple / My setup / Full setups). The toolbar
   ("Start") and every panel section become kit sections: floating palettes on desktop, tabs on phones. The kit
   turns their sliders, toggles and lists into compact fields that drive the original inputs.
   MIT License, Copyright (c) 2026 Brad Stefanov (snicker02) */
const $ = (id) => document.getElementById(id);
// shared by the kit glue files: fit a rendered canvas to the size picked in the kit's Export panel and save it
function skFit(src, w, h, smooth) {
  if (src.width === w && src.height === h) return src;
  let cur = src, cw = src.width, ch = src.height;
  if (smooth !== false) {
    while (cw / 2 >= w && ch / 2 >= h) {
      const t = document.createElement('canvas'); t.width = Math.round(cw / 2); t.height = Math.round(ch / 2);
      const g = t.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, t.width, t.height);
      cur = t; cw = t.width; ch = t.height;
    }
  }
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const g = out.getContext('2d'); g.imageSmoothingEnabled = smooth !== false; g.imageSmoothingQuality = 'high';
  g.drawImage(cur, 0, 0, w, h);
  return out;
}
function skSave(canvas, o, base) {
  return new Promise((res, rej) => canvas.toBlob((b) => {
    if (!b) { rej(new Error('encode failed')); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = base + '.' + o.ext;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); res();
  }, o.mime, o.quality));
}

function start() {
  if (!window.SnickerKit) {
    document.body.insertAdjacentHTML('afterbegin', '<p style="position:relative;z-index:999;padding:30px;font:15px system-ui;color:#ddd;background:#111;margin:0">The controls (kit/snicker-kit.js) did not load.</p>');
    return;
  }
  const F = window.ff3dKit;
  // the kit's top bar and Export menu take over PNG, Image, Shelf and the PNG size fields
  const park = document.createElement('div'); park.hidden = true; document.body.append(park);
  park.append($('png'), $('image'), $('shelfBtn'), $('regen'), $('apply'));   // Retrace and Apply go to the top bar below
  const rowOf = (path) => { const r = [...document.querySelectorAll('#panel .row.control')].find((r) => (r.querySelector('label') || {}).textContent === path); return r; };
  ['PNG size', 'Custom width', 'Custom height'].forEach((t) => { const r = rowOf(t); if (r) park.append(r); });
  const startEl = document.createElement('div');
  startEl.append(...$('toolbar').children, $('credit'));
  $('stage').append($('status'));
  const ICONS = [[/^field|second field/i, 'curve'], [/image/i, 'crop'], [/volume/i, 'shape'], [/fractal/i, 'sparkle'], [/streamline/i, 'curve'], [/ribbon/i, 'layers'],
    [/colou?r/i, 'color'], [/light|atmosphere/i, 'light'], [/material|strand/i, 'detail'], [/ray/i, 'render'], [/export/i, 'save'], [/video/i, 'anim'], [/motion|camera/i, 'camera']];
  const sections = [{ id: 'ff-start', title: 'Start', icon: 'preset', el: startEl },
    ...[...document.querySelectorAll('#panel > details.section')].map((d) => {
      const t = d.querySelector('summary').textContent.trim();
      return { id: 'ff-' + t.toLowerCase().replace(/[^a-z0-9]+/g, '-'), title: t, icon: (ICONS.find(([re]) => re.test(t)) || [0, 'dot'])[1], el: d.querySelector('.section-body') };
    })];
  // what Simple and My setup show: fields carry their own names (src/ui/panel.js), button rows theirs (index.html)
  const B = F.pic.btn, on = 'On the picture', TOP = 'Top bar';
  const levels = {
    simple: ['top.undo', 'top.export', 'bar.looks', 'bar.more', 'bar.evolve', 'bar.surprise', 'bar.play', 'bar.view'],
    labels: { export: 'Save' },
    save: async () => {
      const v = F.size(), vw = v.w || v[0], vh = v.h || v[1], k = 2880 / Math.max(vw, vh), w = Math.round(vw * k), h = Math.round(vh * k); kit.toast('Saving…'); await new Promise((r) => setTimeout(r, 60));
      try { await skSave(skFit(await F.exportCanvas(w, h), w, h), { ext: 'png', mime: 'image/png' }, 'flowfield'); kit.toast('Saved ' + w + ' × ' + h); } catch (e) { console.error(e); kit.toast('Saving did not work: ' + e.message); }
    },
    items: [
      { id: 'bar.looks', label: 'Looks', group: on, tip: 'Every preset as a picture', els: [B.looks] },
      { id: 'bar.more', label: 'More like this', group: on, tip: 'Eight variations to pick from', els: [B.more] },
      { id: 'bar.evolve', label: 'Evolve', group: on, tip: 'Change it a little', els: [B.evolve] },
      { id: 'bar.surprise', label: 'Surprise me', group: on, tip: 'A brand-new picture', els: [B.surprise] },
      { id: 'bar.play', label: 'Play and pause', group: on, tip: 'Turns it slowly', els: [B.play] },
      { id: 'bar.view', label: 'Reset view', group: on, tip: 'Shows once you have moved', els: [B.view] },
      { id: 'status', label: 'Curves, samples and timing', group: on, tip: 'In the corner', els: [$('status')] },
      { id: 'top.regen', label: 'Retrace', group: TOP, tip: 'The same settings with new dice', els: [$('regen')] }
    ],
    note: false,   // every preset sets dozens of values: "hidden in use" would always be on
    onChange: () => F.shown()
  };
  const kit = window.SnickerKit.create({
    app: 'Flow Fields 3D', levels, version: '2.1.0',
    viewer: $('stage'),
    sections,
    presets: false,
    history: { undo: () => F.undo(), redo: () => F.redo(), state: () => ({ undo: F.canUndo(), redo: F.canRedo() }), keys: false },
    actions: {
      open: () => $('imagefile').click(),
      random: () => $('shuffle').click(),
      reset: () => { if (confirm('Start again from the first preset?')) F.reset(); },
      shelf: window.SnickerShelf ? () => $('shelfBtn').click() : null
    },
    export: {
      formats: ['png', 'jpg', 'webp'], maxSize: 16384,
      source: () => F.size(),
      run: async (o) => {
        try { const c = await F.exportCanvas(o.w, o.h); await skSave(skFit(c, o.w, o.h), o, 'flowfield'); kit.toast('Saved ' + o.w + ' × ' + o.h); }
        catch (e) { kit.toast('Export failed: ' + e.message); }
      }
    },
    keys: [['Drag', 'Orbit'], ['Shift-drag', 'Pan'], ['Scroll', 'Zoom'], ['R', 'Retrace (new seed)'], ['Space', 'Shuffle'], ['Enter', 'Apply held changes'], ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo']],
    about: 'Traces streamlines through 3D vector fields and extrudes them into ribbons and tubes. Start holds presets, Retrace, SVG, OBJ, Video and settings files. Trace and geometry edits wait for Apply when Confirm changes is on. Created with help from Claude AI.'
  });
  window.__kit = kit;
  kit.addTop($('apply'));
  kit.addTop($('regen'));
  $('sidebar').hidden = true; $('show').hidden = true;
  new ResizeObserver(() => F.invalidate()).observe($('stage'));
  kit.syncHistory(); F.shown();
}
(function wait(n) { if (window.ff3dKit || n > 400) start(); else setTimeout(() => wait(n + 1), 25); })(0);
