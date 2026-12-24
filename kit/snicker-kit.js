/*!
 * snicker-kit.js v0.6.0+setups.4 — shared desktop control system for Brad Stefanov (snicker02) apps
 * Flow Fields 3D's copy: the shared kit 0.6.0 plus the Simple / My setup / Full setups (opts.levels). Only Flow Fields 3D loads it;
 * changes to the shared kit on snicker02.github.io have to be brought over by hand.
 * MIT License — Copyright (c) 2026 Brad Stefanov (snicker02)
 *
 * Desktop: standard top bar, a section rail, floating palettes that fade while a value is
 * dragged, compact scrub fields, a strip of starred settings on the view, and search.
 * Phones: the existing standard (docked view, tabs underneath, one section at a time).
 *
 *   const kit = SnickerKit.create({
 *     app: 'Deigma', version: '0.1.0', viewer: canvas,
 *     sections: [{ id, title, icon, params: [ {id, label, value, min, max, step, int, log, wrap, unit},
 *                                             {id, label, value: true},                 // toggle
 *                                             {id, label, value, options: [...]},       // choice
 *                                             {id, label, value: '#rrggbb'},            // color
 *                                             {id, label, type: 'gradient', value: null}, // Iris gradient {name, stops:[[t,'#hex']]}
 *                                             {id, label, run(kit)},                    // button
 *                                             {type: 'group', label} ] }],
 *     actions: { open, random, reset, shelf },
 *     export: { render(w, h, mime, quality) -> Promise<Blob>, maxSize },   // standard Export panel in the top bar
 *     presets: [{ name, values }],
 *     onChange(id, value, values) {},
 *     credit: 'Created with help from Claude AI'   // the line under the rail's buttons; false hides it
 *   });
 *   kit.values  kit.get(id)  kit.set(id, v)  kit.setAll(obj)  kit.commit()  kit.randomize([sectionIds])
 *   kit.reset()  kit.toast(msg)  kit.view  kit.openSection(id)  kit.setSectionHidden(id, bool)  kit.exportNow()
 *   SnickerKit.gradLut(value, n) -> Uint8ClampedArray RGBA for a gradient value
 *
 * App-built sections (lists that change, like Campfire's variations):
 *   { id, title, icon, build(grid, kit) { grid.append(kit.field(def, get, set), kit.block({...}), ...) } }
 *   kit.field(def, get, set)  a cell bound to the app's own data (not in presets/undo; the app keeps those)
 *   kit.block({ title, sub, tools: [{icon|text, tip, run, on, disabled}], folded, onFold, menu })  a header row
 *   kit.rebuild(sectionId)   re-run build() after the app's data changed shape
 *   opts.state = { get(), set(obj) }   the app's own data, so Undo/Redo and presets cover it too (call kit.commit() after a change)
 *
 * Converting an existing app (v0.4): hand the kit the app's own panel markup instead of a schema.
 *   sections: [{ id, title, icon, el: existingElement }]
 *   Every range, checkbox, select and color input inside becomes a kit field that drives the original input
 *   (it sets .value / clicks it and fires 'input' then 'change'), so the app's own code keeps working.
 *   Labels come from the row's <label> or .lab, values from its .val (span or input), or data-label / data-unit.
 *   data-sk="keep" on an input, or on any element around inputs, leaves them as they are.
 *   Buttons, text boxes and file buttons that share a row with a control move beside its new field; data-sk="acc" (or opts.accessory, a CSS
 *   selector) puts one inside the field instead, e.g. a small per-field toggle. Inputs the app adds later are converted too.
 *   opts.history = { undo(), redo(), state() -> {undo, redo} }   the app's own undo (kit.syncHistory() after it changes)
 *   opts.presets: [{ name, values } | { name, run() }];  opts.presetFiles: false hides save/load;  opts.presetIn(json) -> values
 *   export: { run(o) } instead of render (the app saves the file itself; o = {w, h, ext, mime, quality, size});
 *           The panel is always width × height + a preset list. aspect: number | () => number links width and height;
 *           square: [512, 1024, ...] square sizes (aspect 1);  source: () => [w, h] the picture's own size (full / 50% / 2× ...);
 *           extra: [{ label, run(o) }] more buttons in the panel;  defaults: { fmt: 'jpg', q: 0.9 }
 *   opts.levels = {   three setups in the top bar: Simple (fixed list) · My setup (the user's own list) · Full (everything)
 *     simple: ['controlId' | 'paramId' | 'itemId' | 'top.open' ...],   // what Simple shows; the first visit opens in Simple.
 *                                // Theme, Shelf, Fullscreen and Help are always there, so don't list them
 *     items: [{ id, label, group, tip, els: [element, ...] }],         // things outside the sections, e.g. tools on the view
 *     labels: { open: 'Choose picture', export: 'Save' },              // top-bar names while in Simple
 *     save(kit),                 // what the Export button does in Simple (default: export with the last settings)
 *     ignore: ['controlId'],     // never reported as "hidden but changed" (e.g. set by a simpler control)
 *     same: { controlId: 'itemId' },   // a control and a tool that do the same thing: showing either is enough
 *     note: false,               // no "hidden in use" button (apps whose presets set most values)
 *     onReset(), onChange(level) }
 *     Inside a section: every field is an item; data-item="id" data-item-label="..." makes any other block one;
 *     data-with="id id" shows a note only while one of those is shown (other notes show once the whole section does).
 *     data-tip on a control is its one-line description in the list. Hiding never changes a value.
 *     Top bar ids: top.open presets export undo random reset search shelf full help theme.
 *   kit.level  kit.setLevel('simple'|'my'|'full')  kit.itemShown(id)
 *   kit.addTop(button)   put one of the app's own buttons (e.g. Apply) in the top bar, after Reset
 *   A section's own heading (first h2 / h3 / summary) is hidden: the palette title replaces it. <details> stay open.
 */
(function () {
  'use strict';
  if (window.SnickerKit) return;
  var VERSION = '0.6.0+setups.4';
  var PHONE_Q = '(max-width: 760px), (max-height: 500px) and (orientation: landscape)';

  var ICONS = {
    shape: '<path d="M8 1.8l5.4 3.1v6.2L8 14.2l-5.4-3.1V4.9z"/>',
    warp: '<path d="M1.5 5.5c2.6-3 4.6 2.6 7 0s4.4-1 6 0M1.5 10.5c2.6-3 4.6 2.6 7 0s4.4-1 6 0"/>',
    color: '<circle cx="6" cy="6.2" r="3.6"/><circle cx="10" cy="6.2" r="3.6"/><circle cx="8" cy="10" r="3.6"/>',
    light: '<circle cx="8" cy="8" r="2.8"/><path d="M8 1.5v1.8M8 12.7v1.8M1.5 8h1.8M12.7 8h1.8M3.4 3.4l1.3 1.3M11.3 11.3l1.3 1.3M3.4 12.6l1.3-1.3M11.3 4.7l1.3-1.3"/>',
    camera: '<rect x="1.5" y="4.5" width="13" height="9" rx="1.6"/><circle cx="8" cy="9" r="2.4"/><path d="M5.6 4.5l1-2h2.8l1 2"/>',
    post: '<rect x="2" y="2" width="12" height="12" rx="2"/><path d="M2 10.5l3.5-3 3 2.4L11 7.5l3 3"/>',
    anim: '<circle cx="8" cy="8" r="6.2"/><path d="M6.6 5.4v5.2l4.1-2.6z"/>',
    render: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.2"/><path d="M2.5 6.5h11M6.5 6.5v7"/>',
    open: '<path d="M1.8 4.2V13h12.4V5.8H8.2L6.6 4.2z"/>',
    preset: '<path d="M4.2 2h7.6v12L8 11.2 4.2 14z"/>',
    export: '<path d="M8 2v8.2M4.6 6.8L8 10.2l3.4-3.4M2.5 11.8v2h11v-2"/>',
    undo: '<path d="M5 3.2L2 6.2l3 3"/><path d="M2.4 6.2H9.5a3.9 3.9 0 010 7.8H6.5"/>',
    redo: '<path d="M11 3.2l3 3-3 3"/><path d="M13.6 6.2H6.5a3.9 3.9 0 000 7.8h3"/>',
    random: '<rect x="2" y="2" width="12" height="12" rx="2.6"/><circle cx="5.4" cy="5.4" r=".9" fill="currentColor"/><circle cx="8" cy="8" r=".9" fill="currentColor"/><circle cx="10.6" cy="10.6" r=".9" fill="currentColor"/>',
    reset: '<path d="M3 8.2a5 5 0 105-5.2H5.2"/><path d="M6.8 1.2L4.8 3l2 1.9"/>',
    shelf: '<path d="M1.8 5.5h12.4M1.8 11.5h12.4M3.2 5.5v8M12.8 5.5v8M5 5.5V2.5h3v3"/>',
    full: '<path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"/>',
    help: '<circle cx="8" cy="8" r="6.2"/><path d="M6.2 6.2a1.9 1.9 0 113.1 1.5c-.7.5-1.3.8-1.3 1.8"/><circle cx="8" cy="11.7" r=".6" fill="currentColor"/>',
    popout: '<path d="M9 2.5h4.5V7"/><path d="M13.5 2.5L7.5 8.5"/><path d="M11.5 9.5v3.2a.8.8 0 0 1-.8.8H3.3a.8.8 0 0 1-.8-.8V5.3a.8.8 0 0 1 .8-.8h3.2"/>',
    pin: '<path d="M5.8 2h4.4l-.6 4 2.6 2.6H3.8L6.4 6z"/><path d="M8 8.6V14"/>',
    close: '<path d="M4 4l8 8M12 4l-8 8"/>',
    star: '<path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"/>',
    search: '<circle cx="7" cy="7" r="4.6"/><path d="M10.4 10.4L14 14"/>',
    strip: '<rect x="1.5" y="9.5" width="13" height="4.5" rx="1"/><path d="M1.5 2.5h13M1.5 6h13" opacity=".5"/>',
    up: '<path d="M8 13.5v-11M4 6.5l4-4 4 4"/>',
    swap: '<path d="M2.5 5.5h10.5L10.5 3M13.5 10.5H3L5.5 13"/>',
    tidy: '<rect x="1.5" y="2.5" width="5.5" height="5.5" rx="1"/><rect x="9" y="2.5" width="5.5" height="5.5" rx="1"/><rect x="1.5" y="10" width="13" height="3.5" rx="1"/>',
    ghost: '<path d="M3.5 14V7a4.5 4.5 0 019 0v7l-1.5-1.3L9.5 14 8 12.7 6.5 14 5 12.7z"/><circle cx="6.3" cy="7.3" r=".7" fill="currentColor"/><circle cx="9.7" cy="7.3" r=".7" fill="currentColor"/>',
    closeall: '<rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/><path d="M6 6l4 4M10 6l-4 4"/>',
    crop: '<path d="M4 1.5V12h10.5M1.5 4H12v10.5"/>',
    curve: '<path d="M2.5 13.5C7 13.5 7 2.5 13.5 2.5"/><path d="M2 14h12M2 14V2" opacity=".4"/>',
    brush: '<path d="M10 2.5l3.5 3.5-6 6-3.5-3.5z"/><path d="M4 9l-2 5 5-2"/>',
    heal: '<rect x="1.8" y="5.5" width="12.4" height="5" rx="2.5" transform="rotate(-45 8 8)"/><path d="M6.8 8h2.4M8 6.8v2.4"/>',
    sparkle: '<path d="M8 1.5l1.6 4.9 4.9 1.6-4.9 1.6L8 14.5l-1.6-4.9L1.5 8l4.9-1.6z"/>',
    layers: '<path d="M8 2l6 3-6 3-6-3z"/><path d="M2 8l6 3 6-3M2 11l6 3 6-3"/>',
    lens: '<circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="2.5"/>',
    batch: '<rect x="4.5" y="1.5" width="10" height="10" rx="1.2"/><path d="M1.5 4.5v10h10"/>',
    bw: '<circle cx="8" cy="8" r="6"/><path d="M8 2a6 6 0 010 12z" fill="currentColor"/>',
    detail: '<circle cx="6.5" cy="6.5" r="4.5"/><path d="M10 10l4.5 4.5M4.5 6.5h4M6.5 4.5v4"/>',
    rail: '<rect x="1.8" y="2.5" width="12.4" height="11" rx="1.6"/><path d="M5.8 2.5v11"/>',
    chev: '<path d="M4 6l4 4 4-4"/>',
    plus: '<path d="M8 3v10M3 8h10"/>',
    dot: '<circle cx="8" cy="8" r="2.2"/>'
  };
  function icon(n, cls) { return '<svg class="sk-i' + (cls ? ' ' + cls : '') + '" viewBox="0 0 16 16" aria-hidden="true">' + (ICONS[n] || ICONS.dot) + '</svg>'; }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function load(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function loadRaw(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function saveRaw(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function typing(t) {
    t = t || document.activeElement; if (!t) return false;
    if (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable) return true;
    return t.tagName === 'INPUT' && !/^(range|checkbox|radio|button|color|file)$/.test(t.type);
  }
  function hex3(c) { return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]; }
  // gradient value {name, stops: [[t, '#rrggbb'], ...]} -> RGBA bytes, linear between stops in sRGB
  function gradLut(v, n) {
    n = n || 256;
    var s = (v && v.stops && v.stops.length) ? v.stops.slice().sort(function (a, b) { return a[0] - b[0]; }) : [[0, '#000000'], [1, '#ffffff']];
    var c = s.map(function (x) { return hex3(x[1]); }), out = new Uint8ClampedArray(n * 4), j = 0, L = s.length - 1;
    for (var i = 0; i < n; i++) {
      var t = n > 1 ? i / (n - 1) : 0, col;
      while (j < L && t > s[j + 1][0]) j++;
      if (t <= s[0][0]) col = c[0];
      else if (j >= L) col = c[L];
      else {
        var f = (t - s[j][0]) / ((s[j + 1][0] - s[j][0]) || 1), a = c[j], b = c[j + 1];
        col = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
      }
      out[i * 4] = col[0]; out[i * 4 + 1] = col[1]; out[i * 4 + 2] = col[2]; out[i * 4 + 3] = 255;
    }
    return out;
  }
  var SIZE_PRESETS = [
    ['16:9', [[3840, 2160, '4K'], [2560, 1440, 'QHD'], [1920, 1080, 'Full HD'], [1600, 900], [1280, 720, 'HD'], [960, 540], [640, 360]]],
    ['16:10', [[2560, 1600], [1920, 1200], [1440, 900], [1280, 800]]],
    ['4:3', [[1600, 1200], [1024, 768], [800, 600], [640, 480]]],
    ['3:2', [[1800, 1200], [1200, 800]]],
    ['1:1', [[4096, 4096], [2048, 2048], [1080, 1080], [1024, 1024], [800, 800], [512, 512]]],
    ['4:5 portrait', [[1080, 1350], [800, 1000]]],
    ['9:16 portrait', [[1080, 1920], [720, 1280]]],
    ['21:9', [[2560, 1080]]]
  ];
  var isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');
  var MOD = isMac ? '⌘' : 'Ctrl+';

  /* ================= parameters ================= */
  function Param(def, sec) {
    this.def = def; this.id = def.id; this.sec = sec; this.views = [];
    this.type = def.type || (def.run ? 'button' : def.options ? 'choice' : typeof def.value === 'boolean' ? 'toggle'
      : (typeof def.value === 'string' && def.value.charAt(0) === '#') ? 'color' : 'num');
    if (this.type === 'choice') {
      this.opts = def.options.map(function (o) { return typeof o === 'object' ? { v: o.value, l: String(o.label != null ? o.label : o.value) } : { v: o, l: String(o) }; });
    }
    if (this.type === 'num') {
      this.min = def.min != null ? def.min : 0; this.max = def.max != null ? def.max : 1;
      this.step = def.step || (def.int ? 1 : (this.max - this.min) / 1000);
      this.sdec = def.int ? 0 : Math.max(0, Math.min(10, Math.ceil(-Math.log(this.step) / Math.LN10 - 1e-9)));
      this.dec = def.dec != null ? def.dec : Math.min(4, this.sdec);
    }
    this.dflt = this.coerce(def.value);
    this.value = this.dflt;
  }
  Param.prototype.norm = function (v) {
    if (this.def.log) return Math.log(v / this.min) / Math.log(this.max / this.min);
    return (v - this.min) / (this.max - this.min);
  };
  Param.prototype.denorm = function (n) {
    return this.def.log ? this.min * Math.pow(this.max / this.min, n) : this.min + n * (this.max - this.min);
  };
  Param.prototype.coerce = function (v) {
    switch (this.type) {
      case 'num':
        v = +v; if (!isFinite(v)) return this.value != null ? this.value : this.min;
        if (!this.def.soft) v = clamp(v, this.min, this.max);
        if (this.def.int) return Math.round(v);
        return +(Math.round(v / this.step) * this.step).toFixed(this.sdec);
      case 'toggle': return !!v;
      case 'choice':
        for (var i = 0; i < this.opts.length; i++) if (this.opts[i].v === v || String(this.opts[i].v) === String(v)) return this.opts[i].v;
        return this.value != null ? this.value : this.opts[0].v;
      case 'color':
        v = String(v); if (/^#[0-9a-f]{3}$/i.test(v)) v = '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
        return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : (this.value || '#000000');
      case 'gradient':
        if (!v || !v.stops || !v.stops.length) return null;
        var st2 = v.stops.filter(function (x) { return x && isFinite(+x[0]) && /^#[0-9a-f]{6}$/i.test(x[1]); })
          .map(function (x) { return [clamp(+(+x[0]).toFixed(4), 0, 1), x[1].toLowerCase()]; });
        return st2.length ? { name: String(v.name || 'gradient'), stops: st2 } : null;
      default: return v;
    }
  };
  Param.prototype.fmt = function (v) {
    if (v == null) v = this.value;
    if (this.type === 'num') return (this.def.fmt ? this.def.fmt(v) : v.toFixed(this.dec)) + (this.def.unit || '');
    if (this.type === 'choice') { for (var i = 0; i < this.opts.length; i++) if (this.opts[i].v === v) return this.opts[i].l; }
    if (this.type === 'gradient') return v ? v.name : 'none';
    return String(v);
  };
  Param.prototype.render = function () {
    this.views = this.views.filter(function (w) { return w.el.isConnected; });
    for (var i = 0; i < this.views.length; i++) this.views[i].update();
  };

  /* ================= kit ================= */
  function create(opts) {
    opts = opts || {};
    var meta = document.querySelector('meta[name="application-name"]');
    var app = opts.app || (meta && meta.content) || document.title || 'App';
    var slug = app.replace(/\s+/g, '');
    var KEY = slug + '.kit', TABKEY = slug + '.tab', SPLITKEY = slug + '.split';
    var A = opts.actions || {};
    var st = load(KEY, null) || {};
    st.open = st.open || {}; st.pos = st.pos || {}; st.stars = st.stars || [];
    if (st.strip == null) st.strip = true;
    if (st.ghost == null) st.ghost = true;
    function persist() { save(KEY, st); }

    var params = {}, order = [], values = {}, secs = [], secById = {};
    var kit = { version: VERSION, values: values, params: params };
    var zTop = 20;

    /* ---------- frame ---------- */
    document.body.classList.add('sk');
    var top = el('header', 'sk-top');
    var main = el('div', 'sk-main');
    var rail = el('nav', 'sk-rail');
    var stage = el('div', 'sk-stage');
    var view = el('div', 'sk-view');
    var pals = el('div', 'sk-pals');
    var strip = el('div', 'sk-strip');
    var tabbar = el('div', 'sk-tabbar');
    var panel = el('div', 'sk-panel');
    // phone splitter between the view and the tools: drag it, or tap an arrow to snap
    var split = el('div', 'sk-split',
      '<button type="button" class="sk-sp-btn sk-sp-less" data-d="-1" aria-label="Bigger tools"><svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg></button>' +
      '<span class="sk-sp-grip" aria-hidden="true"></span>' +
      '<button type="button" class="sk-sp-btn sk-sp-more" data-d="1" aria-label="Bigger view"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button>');
    split.setAttribute('role', 'separator');
    stage.appendChild(view); stage.appendChild(pals); stage.appendChild(strip);
    main.appendChild(rail); main.appendChild(stage); main.appendChild(split); main.appendChild(tabbar); main.appendChild(panel);
    document.body.insertBefore(main, document.body.firstChild);
    document.body.insertBefore(top, main);
    if (opts.viewer) view.appendChild(opts.viewer);
    kit.view = view; kit.stage = stage;


    /* ---------- setups: Simple · My setup · Full ---------- */
    // Simple shows the app's fixed list, My setup the user's own (it starts as a copy of Simple), Full everything.
    // They only hide and show things: values, the picture and the app's state never change.
    var L = opts.levels || null, topItems = [], lvPick = null, lvT = 0;
    // every app's Simple has the theme picker, shelf, fullscreen and help, whether or not its list names them
    var lvSimple = L ? ['top.theme', 'top.shelf', 'top.full', 'top.help'].reduce(function (a, id) { return a.indexOf(id) < 0 ? a.concat(id) : a; }, L.simple) : [];
    if (L) kit.level = /^(simple|my|full)$/.test(st.level) ? st.level : 'simple';
    if (kit.level === 'my' && !Array.isArray(st.my)) kit.level = 'simple';
    function lvOn() { return L ? kit.level : 'full'; }
    function lvKey(id) { var a = aById && aById[id]; return a && a.ctrl.dataset.lv ? a.ctrl.dataset.lv : String(id).replace(/^a\./, ''); }   // data-lv: a steadier name than the kit's own
    function lvShown(id) { var v = lvOn(); return v === 'full' || (v === 'simple' ? lvSimple : st.my).indexOf(lvKey(id)) >= 0; }
    kit.itemShown = lvShown;
    function topItem(id, label) { topItems.push({ id: 'top.' + id, label: label, group: 'Top bar', els: Array.prototype.slice.call(arguments, 2) }); }
    function lvItems() {
      var out = (L.items || []).map(function (x) { return { id: x.id, label: x.label, group: x.group || 'On the picture', tip: x.tip || '', els: x.els || [] }; });
      secs.forEach(function (S) {
        var g = S.def.title;
        if (S.build) { out.push({ id: 'sec.' + S.id, label: 'All of ' + g, group: g, sec: S, els: [S.body] }); return; }
        S.params.forEach(function (p) {
          out.push({ id: p.id, label: p.def.label, tip: p.def.tip || p.grp || '', group: g, sec: S, p: p, els: Array.prototype.slice.call(S.body.querySelectorAll('[data-id="' + p.id + '"]')) });
        });
        adopted.forEach(function (a) {
          if (S.body.contains(a.cell) && !a.cell.closest('[data-item]')) out.push({ id: lvKey(a.id), label: a.lab || a.ctrl.title, tip: a.ctrl.dataset.tip || a.ctrl.title || '', group: g, sec: S, a: a, gone: a.cell.hidden, els: [a.cell] });
        });
        S.body.querySelectorAll('[data-item]').forEach(function (n) { out.push({ id: n.dataset.item, label: n.dataset.itemLabel || txt(n), tip: n.dataset.tip || '', group: g, sec: S, els: [n] }); });
      });
      return out.concat(topItems.filter(function (x) { return x.els.some(function (n) { return n && !n.hidden; }); }));
    }
    function off(n, v) { if (n.classList.contains('sk-lv-off') !== v) n.classList.toggle('sk-lv-off', v); }
    function lvApply() {
      if (!L) return;
      var items = lvItems(), any = false, num = 0;
      items.forEach(function (it) { it.on = lvShown(it.id); it.els.forEach(function (n) { if (n) off(n, !it.on); }); });
      secs.forEach(function (S) {
        var mine = items.filter(function (it) { return it.sec === S; }), on = mine.filter(function (it) { return it.on; });
        var all = lvOn() === 'full' || (mine.length > 0 && on.length === mine.length);
        S.lvOff = lvOn() !== 'full' && !on.length;
        if (!S.build) Array.prototype.forEach.call(S.body.children, function (n) {
          if (mine.some(function (it) { return it.els.indexOf(n) >= 0; })) return;
          var inside = mine.filter(function (it) { return n.contains(it.els[0]); });
          off(n, inside.length ? !inside.some(function (it) { return it.on; }) : n.dataset.with ? !n.dataset.with.split(/\s+/).some(lvShown) : !all);
        });
        if (!S.build) S.body.querySelectorAll('[data-with]').forEach(function (n) { if (n.parentNode !== S.body) off(n, !all && !n.dataset.with.split(/\s+/).some(lvShown)); });   // notes and headings deeper in
        S.hidden = !!S.appHide || S.lvOff; S.rail.hidden = S.tab.hidden = S.hidden;
        if (!S.hidden) { any = true; num++; }
        var kb = S.rail.querySelector('.sk-kbd'); if (kb) kb.textContent = S.hidden || num > 9 ? '' : num;
        if (S.hidden && popped(S)) popIn(S, false, true);
      });
      var b = document.body.classList;
      b.toggle('sk-simple', lvOn() === 'simple'); b.toggle('sk-mysetup', lvOn() === 'my'); b.toggle('sk-nosecs', !any);
      if (b.contains('tabbed')) { if (!secs.some(function (S) { return !S.hidden && S.psec.classList.contains('tabon'); })) showTab(null); }
      else secs.forEach(function (S) {
        if (popped(S)) return;
        var show = !!st.open[S.id] && !S.hidden, was = !S.pal.hidden;
        S.pal.hidden = !show;
        if (show) { fit(S); var q0 = was ? { x: S.pal.offsetLeft, y: S.pal.offsetTop } : st.pos[S.id] || autoPos(S); place(S, q0.x, q0.y); }
      });
      lvChanged();
    }
    function lvSoon() { if (!L) return; clearTimeout(lvT); lvT = setTimeout(lvApply, 0); }
    kit.setLevel = function (v, byUser) {
      if (!L || !/^(simple|my|full)$/.test(v)) return;
      var first = v === 'my' && !Array.isArray(st.my);
      if (first) st.my = lvSimple.slice();
      if (typeof closeXp === 'function') closeXp();
      closeMenu(); closeResults();
      kit.level = st.level = v; persist();
      lvBar.querySelectorAll('button').forEach(function (b) { var on = b.dataset.lv === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      topItems.forEach(function (x) {   // Simple's own, plainer names
        var nm = L.labels && L.labels[x.id.slice(4)], sp = x.els[0] && x.els[0].querySelector(':scope > span');
        if (nm && sp) { sp.textContent = v === 'simple' ? nm : x.label; if (v === 'simple') x.els[0].setAttribute('aria-label', nm); else x.els[0].removeAttribute('aria-label'); }
      });
      if (v !== 'my') lvPicker(false);
      lvApply(); if (stripReady) buildStrip();
      if (first && byUser) lvPicker(true);
      if (L.onChange) L.onChange(v);
      setTimeout(function () { dispatchEvent(new Event('resize')); }, 0);   // the view got wider or narrower
    };
    function lvSave() { if (L.save) L.save(kit); else kit.exportNow(); }
    function lvPut(ids, on) {
      ids.forEach(function (id) { var i = st.my.indexOf(id); if (on && i < 0) st.my.push(id); else if (!on && i >= 0) st.my.splice(i, 1); });
      persist(); lvApply(); buildStrip();
    }
    // the list of every setting, with a tick for the ones My setup shows
    function lvPicker(want) {
      if (lvPick && want !== true) { lvPick.remove(); lvPick = null; return; }
      if (want === false || lvPick) return;
      lvPick = el('div', 'sk-lvp', '<div class="sk-pal-head">' + icon('plus') + '<span class="sk-pal-t">My setup</span><button class="sk-ib sk-x" type="button" title="Close (Esc)">' + icon('close') + '</button></div>' +
        '<div class="sk-lvp-top"><p>Tick what you want to see. Hiding a setting never changes your picture.</p><input type="search" placeholder="Find a setting" aria-label="Find a setting" spellcheck="false"></div>' +
        '<div class="sk-lvp-list"></div><div class="sk-lvp-foot"><button type="button" data-a="simple">Start over from Simple</button><button type="button" data-a="done" class="go">Done</button></div>');
      lvPick.setAttribute('role', 'dialog'); lvPick.setAttribute('aria-label', 'Choose the settings in My setup');
      var list = lvPick.querySelector('.sk-lvp-list'), find = lvPick.querySelector('input');
      function fill() {
        list.innerHTML = '';
        var groups = [], by = {}, words = find.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        lvItems().forEach(function (it) {
          if (it.gone || !it.label || (words.length && !matches(it.label + ' ' + it.group + ' ' + it.tip, words))) return;
          if (!by[it.group]) { by[it.group] = []; groups.push(it.group); }
          by[it.group].push(it);
        });
        if (!groups.length) list.appendChild(el('p', 'sk-lvp-none', 'No setting matches that.'));
        groups.forEach(function (g) {
          var its = by[g], ids = its.map(function (x) { return x.id; }), n = ids.filter(function (id) { return st.my.indexOf(id) >= 0; }).length;
          var h = el('label', 'sk-lvp-g', '<input type="checkbox"><b>' + esc(g) + '</b><span>' + n + ' of ' + ids.length + '</span>'), c = h.firstChild;
          c.checked = n === ids.length; c.indeterminate = n > 0 && n < ids.length;
          c.addEventListener('change', function () { lvPut(ids, c.checked); refill(); });
          list.appendChild(h);
          its.forEach(function (it) {
            var r = el('label', 'sk-lvp-i', '<input type="checkbox"><span>' + esc(it.label) + (it.tip ? '<small>' + esc(it.tip) + '</small>' : '') + '</span>');
            r.firstChild.checked = st.my.indexOf(it.id) >= 0; r.firstChild.dataset.key = it.id;
            r.firstChild.addEventListener('change', function () { lvPut([it.id], this.checked); refill(it.id); });
            list.appendChild(r);
          });
        });
      }
      function refill(id) {   // keep the place and the keyboard focus
        var y = list.scrollTop; fill(); list.scrollTop = y;
        var f = id && Array.prototype.filter.call(list.querySelectorAll('input'), function (i) { return i.dataset.key === id; })[0]; if (f) f.focus({ preventScroll: true });
      }
      find.addEventListener('input', function () { fill(); });
      lvPick.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); lvPicker(false); } });
      lvPick.querySelector('.sk-x').onclick = lvPick.querySelector('[data-a=done]').onclick = function () { lvPicker(false); };
      lvPick.querySelector('[data-a=simple]').onclick = function () { st.my = lvSimple.slice(); lvPut([], true); refill(); };
      fill(); document.body.appendChild(lvPick);
    }
    // right-click a field: hide it (My setup), or add it to / take it out of My setup (Full)
    if (L) document.addEventListener('contextmenu', function (e) {
      var c = e.target.closest && e.target.closest('.sk-pal .sk-cell, .sk-panel .sk-cell'); if (!c || lvOn() === 'simple') return;
      var it = lvItems().filter(function (x) { return x.els.indexOf(c) >= 0; })[0]; if (!it) return;
      e.preventDefault();
      var full = lvOn() === 'full', my = Array.isArray(st.my) ? st.my : null, inMy = (my || lvSimple).indexOf(it.id) >= 0;
      menu(c, [{ head: it.label }, { icon: inMy ? 'close' : 'plus', label: full ? (inMy ? 'Remove from My setup' : 'Add to My setup') : 'Hide this setting', run: function () {
        if (!my) st.my = lvSimple.slice();
        lvPut([it.id], !inMy); kit.toast(full ? (inMy ? 'Removed from My setup' : 'Added to My setup') : 'Hidden. “Add or remove” brings it back');
      } }]);
    });
    // a hidden setting still counts: say so when one isn't at its default
    function dfltOf(c) {
      if (c.type === 'checkbox') return c.defaultChecked;
      if (c.tagName === 'SELECT') { for (var i = 0; i < c.options.length; i++) if (c.options[i].defaultSelected) return c.options[i].value; return c.options.length ? c.options[0].value : ''; }
      return c.defaultValue;
    }
    function curOf(c) { return c.type === 'checkbox' ? c.checked : c.value; }
    function lvHiddenChanged() {
      if (!L || L.note === false || lvOn() === 'full') return [];
      return lvItems().filter(function (it) {
        if (it.gone || lvShown(it.id) || (L.same && L.same[it.id] && lvShown(L.same[it.id])) || (L.ignore || []).indexOf(it.id) >= 0) return false;
        if (it.a) return !it.a.ctrl.disabled && curOf(it.a.ctrl) !== dfltOf(it.a.ctrl);
        return !!it.p && it.p.type !== 'button' && !same(it.p.value, it.p.dflt);
      });
    }
    function lvChanged() {
      if (!lvNote) return;
      var n = lvHiddenChanged().length; if (lvNote.hidden !== !n) lvNote.hidden = !n;
      var t = n + ' hidden in use'; if (n && lvNote.textContent !== t) { lvNote.textContent = t; lvNote.title = 'Settings changed earlier still count while hidden. Click to see or reset them.'; }
    }
    function lvNoteMenu() {
      var ch = lvHiddenChanged(); if (!ch.length) return lvChanged();
      menu(lvNote, [{ head: 'Hidden, but still in use' }].concat(ch.map(function (it) { return { icon: 'dot', label: it.label, run: function () { kit.setLevel('full', true); if (it.a || it.p) revealCell(it.sec, it.els[0]); } }; }),
        ['-', { icon: 'reset', label: 'Reset these to normal', run: function () {
          ch.forEach(function (it) {
            if (it.p) { kit.set(it.p.id, it.p.dflt); return; }
            var c = it.a.ctrl, d = dfltOf(c);
            if (c.type === 'checkbox') { if (c.checked !== d) c.click(); }
            else { c.value = d; c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true })); }
            it.a.sync();
          });
          kit.commit(); if (L.onReset) L.onReset(); lvChanged();
        } }, { icon: 'layers', label: 'Show every setting', run: function () { kit.setLevel('full', true); } }]));
    }
    if (L && L.note !== false) setInterval(lvChanged, 600);

    /* ---------- change plumbing ---------- */
    function fire(p) { if (opts.onChange) opts.onChange(p.id, p.value, values); }
    kit.get = function (id) { return params[id] ? params[id].value : undefined; };
    kit.set = function (id, v, o) {
      var p = params[id]; if (!p || p.type === 'button') return;
      v = p.coerce(v); if (same(v, p.value)) return;
      p.value = v; p.render();
      if (p.internal) { if (p.onSet) p.onSet(v); return; }
      values[id] = v;
      if (!(o && o.silent)) fire(p);
    };
    kit.setAll = function (obj, o) {
      for (var id in obj) if (params[id] && !params[id].internal) kit.set(id, obj[id], o);
      if (obj.__app && opts.state) {
        var cur = JSON.stringify(opts.state.get());
        if (cur !== JSON.stringify(obj.__app)) {
          opts.state.set(JSON.parse(JSON.stringify(obj.__app)));
          secs.forEach(function (S) { if (S.build) kit.rebuild(S.id); });
          if (opts.onChange) opts.onChange('__app', null, values);
        }
      } if (!(o && o.nocommit)) kit.commit(); };

    /* ---------- history ---------- */
    function snapshot() {
      var s = {}; order.forEach(function (p) { if (p.type !== 'button') s[p.id] = p.value; });
      if (opts.state) s.__app = JSON.parse(JSON.stringify(opts.state.get()));
      return s;
    }
    var hist = [], hi = -1, undoB, redoB;
    kit.commit = function () {
      if (document.body.classList.contains('sk-scrubbing')) return;   // one history step per drag: it commits when the drag ends
      var s = snapshot(); if (hi >= 0 && same(s, hist[hi])) return;
      hist = hist.slice(0, hi + 1); hist.push(s); if (hist.length > 300) hist.shift(); hi = hist.length - 1; syncUndo();
    };
    function syncUndo() { if (H) return kit.syncHistory(); if (undoB) undoB.disabled = hi <= 0; if (redoB) redoB.disabled = hi >= hist.length - 1; }
    kit.undo = function () { if (H) { H.undo(); kit.syncHistory(); return; } if (hi > 0) { hi--; kit.setAll(hist[hi], { nocommit: true }); syncUndo(); } };
    kit.redo = function () { if (H) { H.redo(); kit.syncHistory(); return; } if (hi < hist.length - 1) { hi++; kit.setAll(hist[hi], { nocommit: true }); syncUndo(); } };
    kit.resetHistory = function () { hist = [snapshot()]; hi = 0; syncUndo(); };
    var H = opts.history || null;
    kit.syncHistory = function () { if (!H) return syncUndo(); var s = H.state ? H.state() : { undo: true, redo: true }; if (undoB) undoB.disabled = !s.undo; if (redoB) redoB.disabled = !s.redo; };
    var wheelT = 0;
    function commitSoon(p) { clearTimeout(wheelT); wheelT = setTimeout(function () { if (p) endEdit(p); else kit.commit(); }, 350); }
    function endEdit(p) { if (p && p.onEnd) p.onEnd(); kit.commit(); }

    kit.gradLut = gradLut;
    kit.reset = function () { order.forEach(function (p) { if (p.type !== 'button') kit.set(p.id, p.dflt); }); kit.commit(); if (A.reset) A.reset(kit); };
    kit.randomize = function (secIds) {
      secs.forEach(function (S) {
        if (secIds && secIds.indexOf(S.id) < 0) return;
        S.params.forEach(function (p) {
          if (p.def.norand || p.type === 'button') return;
          if (p.type === 'num') kit.set(p.id, p.denorm(Math.random()));
          else if (p.type === 'choice') kit.set(p.id, p.opts[Math.floor(Math.random() * p.opts.length)].v);
          else if (p.type === 'color') kit.set(p.id, '#' + ('00000' + Math.floor(Math.random() * 0x1000000).toString(16)).slice(-6));
          else if (p.type === 'toggle' && p.def.rand) kit.set(p.id, Math.random() < 0.5);
        });
      });
      kit.commit();
    };

    /* ---------- ghosting ---------- */
    function ghost(cell, on) {
      document.body.classList.toggle('sk-scrubbing', on);
      cell.classList.toggle('sk-live', on);
      var row = cell.closest('.sk-rrow'); if (row) row.classList.toggle('sk-has-live', on);
      var box = cell.closest('.sk-pal, .sk-results');
      if (box) box.classList.toggle('sk-ghost', on && st.ghost);
    }

    /* ---------- cells (one parameter, any number of views) ---------- */
    function starBtn() { return '<button class="sk-star" type="button" tabindex="-1" title="Star: keep this setting on the strip at the bottom of the view">' + icon('star') + '</button>'; }
    function makeCell(p) {
      var d = p.def, c, w = { el: null, update: function () {} };
      var tip = d.tip ? d.tip : '';
      if (p.type === 'num') {
        c = el('div', 'sk-cell sk-num', '<span class="sk-fill"></span>' + starBtn() + '<span class="sk-lab">' + esc(d.label) + '</span><span class="sk-val"></span>');
        c.title = (tip ? tip + '\n' : '') + d.label + '  —  drag ↔ (Shift fine, ' + MOD.replace('+', '') + ' coarse) · click to type · double-click to reset · wheel to nudge';
        var fill = c.firstChild, val = c.lastChild, zeroN = (p.min < 0 && p.max > 0 && !d.log) ? p.norm(0) : null;
        w.update = function () {
          var n = clamp(p.norm(p.value), 0, 1);
          if (zeroN != null) { var a = Math.min(n, zeroN), b = Math.max(n, zeroN); fill.style.left = a * 100 + '%'; fill.style.width = (b - a) * 100 + '%'; fill.classList.toggle('neg', n < zeroN); }
          else { fill.style.left = '0'; fill.style.width = n * 100 + '%'; }
          val.textContent = p.fmt();
        };
        bindScrub(c, p);
      } else if (p.type === 'toggle') {
        c = el('div', 'sk-cell sk-tog', starBtn() + '<span class="sk-lab">' + esc(d.label) + '</span><span class="sk-dot"></span>');
        c.title = tip || d.label;
        c.addEventListener('click', function (e) { if (e.target.closest('.sk-star')) return; kit.set(p.id, !p.value); kit.commit(); });
        w.update = function () { c.classList.toggle('is-on', !!p.value); };
      } else if (p.type === 'choice') {
        var total = p.opts.reduce(function (s, o) { return s + o.l.length; }, 0);
        if (!d.dropdown && p.opts.length <= 5 && total <= (d.wide ? 30 : 12)) {
          c = el('div', 'sk-cell sk-segc', starBtn() + '<span class="sk-lab">' + esc(d.label) + '</span><span class="sk-seg"></span>');
          var seg = c.lastChild;
          p.opts.forEach(function (o, i) {
            var b = el('button', '', esc(o.l)); b.type = 'button'; b.tabIndex = -1;
            b.addEventListener('click', function () { kit.set(p.id, p.opts[i].v); kit.commit(); });
            seg.appendChild(b);
          });
          w.update = function () { for (var i = 0; i < p.opts.length; i++) seg.children[i].classList.toggle('on', p.opts[i].v === p.value); };
        } else {
          c = el('div', 'sk-cell sk-pick', starBtn() + '<span class="sk-lab">' + esc(d.label) + '</span><span class="sk-val"></span>' + icon('chev', 'sk-chev'));
          var sel = el('select', 'sk-sel'); sel.tabIndex = -1;
          p.opts.forEach(function (o, i) { var op = el('option', '', esc(o.l)); op.value = i; sel.appendChild(op); });
          sel.addEventListener('change', function () { kit.set(p.id, p.opts[+sel.value].v); kit.commit(); sel.blur(); });
          c.appendChild(sel);
          var pv = c.querySelector('.sk-val');
          w.update = function () { pv.textContent = p.fmt(); for (var i = 0; i < p.opts.length; i++) if (p.opts[i].v === p.value) sel.value = i; };
        }
        c.title = tip || d.label;
        if (d.wide) c.classList.add('wide');
      } else if (p.type === 'color') {
        c = el('div', 'sk-cell sk-colc', starBtn() + '<span class="sk-lab">' + esc(d.label) + '</span><span class="sk-sw" data-theme-keep></span>');
        var inp = el('input', 'sk-colin'); inp.type = 'color'; inp.tabIndex = -1; c.appendChild(inp);
        var sw = c.querySelector('.sk-sw');
        inp.addEventListener('input', function () { kit.set(p.id, inp.value); });
        inp.addEventListener('change', function () { kit.set(p.id, inp.value); kit.commit(); });
        w.update = function () { sw.style.background = p.value; c.title = (tip ? tip + '\n' : '') + d.label + '  ' + p.value; if (inp.value !== p.value) inp.value = p.value; };
      } else if (p.type === 'gradient') {
        c = el('div', 'sk-cell sk-gradc wide', starBtn() + '<span class="sk-lab">' + esc(d.label) + '</span>' +
          '<span class="sk-gwrap" title="Pick from Iris"><canvas class="sk-gstrip" width="256" height="1"></canvas></span>' +
          '<button class="sk-gbtn" type="button" title="Pick from your Iris gradient library and the gradient packs">Iris…</button>' +
          '<button class="sk-ib sk-grand" type="button" title="Random Iris gradient">' + icon('random') + '</button>' +
          '<button class="sk-ib sk-grev" type="button" title="Reverse">' + icon('swap') + '</button>' +
          '<button class="sk-ib sk-gclr" type="button" title="' + esc(d.clearTip || 'No gradient') + '">' + icon('close') + '</button>');
        var gw = c.querySelector('.sk-gwrap'), gcv = c.querySelector('canvas');
        var SG = function () { return window.SnickerGradients; };
        function take(rec, how) {
          if (!rec) return;
          var sg = SG(), stops = sg.stops(rec, 24).map(function (x) { return [+(+x.t).toFixed(4), String(x.c).toLowerCase()]; });
          kit.set(p.id, { name: String(rec.name || 'gradient').replace(/_/g, ' '), stops: stops }); kit.commit();
          kit.toast((how === 'random' ? 'Random: ' : '') + rec.name + (rec.collection ? ' — ' + rec.collection : ''));
        }
        function pick() { var sg = SG(); if (!sg) return kit.toast('Iris loads from snicker02.github.io; it isn’t reachable here'); sg.pick({ title: d.label }).then(function (r) { take(r, 'pick'); }, function (e) { kit.toast(e.message); }); }
        gw.addEventListener('click', pick);
        c.querySelector('.sk-gbtn').addEventListener('click', pick);
        c.querySelector('.sk-grand').addEventListener('click', function () { var sg = SG(); if (!sg) return pick(); sg.random().then(function (r) { take(r, 'random'); }, function (e) { kit.toast(e.message); }); });
        c.querySelector('.sk-grev').addEventListener('click', function () { if (!p.value) return; kit.set(p.id, { name: p.value.name, stops: p.value.stops.map(function (x) { return [+(1 - x[0]).toFixed(4), x[1]]; }).reverse() }); kit.commit(); });
        c.querySelector('.sk-gclr').addEventListener('click', function () { kit.set(p.id, null); kit.commit(); });
        w.update = function () {
          gw.classList.toggle('empty', !p.value);
          c.classList.toggle('no-iris', !SG());
          var g = gcv.getContext('2d'), im = g.createImageData(256, 1); im.data.set(gradLut(p.value, 256)); g.putImageData(im, 0, 0);
          gw.title = p.value ? p.value.name + ' — click to pick another' : 'Pick a gradient from Iris';
        };
        c.title = tip || d.label;
      } else {
        c = el('div', 'sk-cell sk-btn', (d.icon ? icon(d.icon) : '') + '<span>' + esc(d.label) + '</span>');
        c.title = tip || d.label;
        c.addEventListener('click', function () { d.run(kit); });
        if (d.wide) c.classList.add('wide');
      }
      if (d.wide && p.type !== 'choice' && p.type !== 'button') c.classList.add('wide');
      c.dataset.id = p.id;
      if (p.internal && !p.adopt) { var s0 = c.querySelector('.sk-star'); if (s0) s0.remove(); c.classList.add('sk-nostar'); }
      var star = c.querySelector('.sk-star');
      if (star) {
        star.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
        star.addEventListener('click', function (e) { e.stopPropagation(); toggleStar(p.id); });
      }
      var base = w.update;
      w.update = function () { base(); c.classList.toggle('sk-starred', st.stars.indexOf(p.id) >= 0); };
      w.el = c; p.views.push(w); w.update();
      return c;
    }

    function bindScrub(c, p) {
      var clickT = 0;
      c.addEventListener('pointerdown', function (e) {
        if (e.button !== 0 || e.target.closest('.sk-star, .sk-edit')) return;
        var touch = e.pointerType === 'touch';
        if (!touch) e.preventDefault();
        var x0 = e.clientX, y0 = e.clientY, lastX = e.clientX, moved = false, dead = false, n = p.norm(p.value), id = e.pointerId;
        try { c.setPointerCapture(id); } catch (er) {}
        function mv(ev) {
          if (ev.pointerId !== id || dead) return;
          if (!moved) {
            var dx = Math.abs(ev.clientX - x0), dy = Math.abs(ev.clientY - y0);
            if (touch && dy > dx && dy > 6) { dead = true; return; }
            if (dx < 4) return;
            moved = true; lastX = ev.clientX; ghost(c, true);
          }
          var k = (ev.shiftKey ? 0.1 : (ev.ctrlKey || ev.metaKey || ev.altKey) ? 5 : 1) / Math.max(220, c.offsetWidth * 1.6);
          n += (ev.clientX - lastX) * k; lastX = ev.clientX;
          if (p.def.wrap) n -= Math.floor(n); else n = clamp(n, 0, 1);
          kit.set(p.id, p.denorm(n));
        }
        function up(ev) {
          if (ev.pointerId !== id) return;
          c.removeEventListener('pointermove', mv); c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up);
          if (moved) { ghost(c, false); endEdit(p); return; }
          if (ev.type !== 'pointerup' || dead) return;
          if (clickT) { clearTimeout(clickT); clickT = 0; kit.set(p.id, p.adopt ? p.adoptDefault() : p.dflt); endEdit(p); }
          else clickT = setTimeout(function () { clickT = 0; edit(c, p); }, 240);
        }
        c.addEventListener('pointermove', mv); c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
      });
      c.addEventListener('wheel', function (e) {
        if (c.querySelector('.sk-edit')) return;
        e.preventDefault();
        var dir = e.deltaY < 0 ? 1 : -1, v;
        if (p.def.int) v = p.value + dir * ((e.ctrlKey || e.metaKey) ? 5 : 1);
        else {
          var dn = e.shiftKey ? 0.002 : (e.ctrlKey || e.metaKey || e.altKey) ? 0.1 : 0.01, n2 = p.norm(p.value) + dir * dn;
          if (p.def.wrap) n2 -= Math.floor(n2);
          v = p.denorm(n2); if (p.coerce(v) === p.value) v = p.value + dir * p.step;
        }
        kit.set(p.id, v); commitSoon(p);
      }, { passive: false });
    }

    function edit(c, p) {
      if (c.querySelector('.sk-edit')) return;
      var inp = el('input', 'sk-edit'); inp.type = 'text'; inp.inputMode = 'decimal'; inp.spellcheck = false;
      inp.value = p.adopt ? p.adopt.value : p.value.toFixed(p.dec); c.appendChild(inp); inp.focus(); inp.select();
      var done = false;
      function finish(ok) {
        if (done) return; done = true;
        if (ok) { var v = parseFloat(inp.value.replace(',', '.')); if (isFinite(v)) { kit.set(p.id, v); endEdit(p); } }
        inp.remove();
      }
      inp.addEventListener('keydown', function (e) {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false);
        else if (e.key === 'Tab') { e.preventDefault(); finish(true); var cells = Array.prototype.slice.call(c.parentNode.querySelectorAll('.sk-num')); var nx = cells[cells.indexOf(c) + (e.shiftKey ? -1 : 1)]; if (nx) edit(nx, params[nx.dataset.id]); }
      });
      inp.addEventListener('blur', function () { finish(true); });
      inp.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    }

    /* ---------- app-built content ---------- */
    var curSec = null, dynN = 0;
    kit.field = function (def, get, set) {
      def = Object.assign({}, def); def.id = '_f' + (++dynN);
      var p = new Param(def, curSec); p.internal = true; p.value = p.coerce(get()); p.onSet = function (v) { set(v); };
      params[p.id] = p; if (curSec) curSec.dyn.push(p.id);
      var c = makeCell(p); if (def.accent) c.classList.add('sk-accent');
      return c;
    };
    kit.block = function (o) {
      var b = el('div', 'sk-block' + (o.folded ? ' folded' : ''));
      var fold = el('button', 'sk-ib sk-fold', icon('chev')); fold.type = 'button'; fold.title = o.folded ? 'Show its settings' : 'Hide its settings';
      fold.onclick = function () { if (o.onFold) o.onFold(!o.folded); };
      var t = el(o.menu ? 'button' : 'span', 'sk-btitle', '<b>' + esc(o.title) + '</b>' + (o.menu ? icon('chev', 'sk-chev') : ''));
      if (o.menu) { t.type = 'button'; t.title = o.menuTip || ''; t.onclick = function () { o.menu(t); }; }
      if (o.onFold) b.appendChild(fold); else b.classList.add('nofold');
      b.appendChild(t);
      if (o.sub) b.appendChild(el('span', 'sk-bsub', esc(o.sub)));
      b.appendChild(el('span', 'sk-sp'));
      (o.tools || []).forEach(function (tl) {
        var x;
        if (tl.seg) {
          x = el('span', 'sk-seg sk-bseg');
          tl.seg.forEach(function (s) { var sb = el('button', s.on ? 'on' : '', esc(s.label)); sb.type = 'button'; sb.title = s.tip || ''; sb.onclick = s.run; x.appendChild(sb); });
        } else {
          x = el('button', 'sk-ib' + (tl.on ? ' on' : ''), tl.icon ? icon(tl.icon) : esc(tl.text)); x.type = 'button'; x.title = tl.tip || '';
          x.disabled = !!tl.disabled; x.onclick = tl.run;
        }
        b.appendChild(x);
      });
      b.addEventListener('dblclick', function (e) { if (!e.target.closest('button') && o.onFold) o.onFold(!o.folded); });
      return b;
    };
    kit.rebuild = function (id) {
      var S = secById[id]; if (!S || !S.build) return;
      S.build();
      if (st.open[id] && !S.pal.hidden && !document.body.classList.contains('tabbed')) { fit(S); place(S, S.pal.offsetLeft, S.pal.offsetTop); }
    };
    kit.menu = function (btn, items) { menu(btn, items); };

    /* ---------- adopting an existing app's panel markup ---------- */
    var ROWEXTRA = 'button, textarea, input[type=text], input[type=search], input[type=number], input[type=url], input:not([type]), label[for]';
    var stripReady = false, stripT = 0, aById = {}, aSecN = {}, adopted = [], ROWSEL = '.row, .ctrl, .ctl, .swatchrow, .row2 > div, .sk-row', CTRL = 'input[type=range], input[type=checkbox], select, input[type=color]';
    function txt(n) { return n ? String(n.textContent || '').replace(/\s+/g, ' ').trim() : ''; }
    function labTxt(n) { if (!n) return ''; var c = n.cloneNode(true); [].forEach.call(c.querySelectorAll('.val, .value, output, button'), function (x) { x.remove(); }); return txt(c); }
    function labelOf(ctrl, row) {
      if (ctrl.dataset.label) return ctrl.dataset.label;
      if (ctrl.type === 'checkbox') { var lb = ctrl.closest('label'); if (lb) return txt(lb); }
      if (ctrl.id) { var f = document.querySelector('label[for="' + ctrl.id + '"]'); if (f) return txt(f); }
      // a label placed right before the control names it (… <label>Bg</label><input type=color>)
      var ps = ctrl.previousElementSibling;
      if (ps && ps.tagName === 'LABEL' && !ps.querySelector('input, select') && labTxt(ps)) return labTxt(ps);
      // <label>Space<select>…</select></label> (as the row, or inside one): the label's own text
      var wl = ctrl.parentElement && ctrl.parentElement.tagName === 'LABEL' ? ctrl.parentElement : (row && row.tagName === 'LABEL' ? row : null);
      if (wl) {
        var own = [].filter.call(wl.childNodes, function (n) { return n.nodeType === 3; }).map(function (n) { return n.textContent; }).join(' ').replace(/\s+/g, ' ').trim();
        if (own) return own;
      }
      if (row) {
        var l = row.querySelector('.lab, .lbl, label:not(:has(input)):not(:has(select))'); if (l && labTxt(l)) return labTxt(l);
        // otherwise the first bit of text in the row that is not the value or a control
        var all = row.querySelectorAll('span, div, b, strong, em, p');
        for (var i = 0; i < all.length; i++) {
          var e = all[i];
          if (e.classList.contains('val') || e.querySelector('input, select, button, canvas, .val') || e.closest('.val')) continue;
          var t = txt(e); if (t) return t;
        }
      }
      return ctrl.title || ctrl.getAttribute('aria-label') || '';
    }
    function rowOf(ctrl, root) {
      if (ctrl.type === 'checkbox') { var lb = ctrl.closest('label'); if (lb && root.contains(lb)) return lb; }
      var r = ctrl.closest(ROWSEL);
      if (r && root.contains(r) && r !== root) return r;
      // no known row class: a small wrapper that holds just this control and its label / readout counts as its row
      // (e.g. <div class="sl"><label>Hue</label><input type=range><output></output></div>, or <label>Space<select></select></label>)
      var p = ctrl.parentElement;
      if (p && p !== root && root.contains(p) && p.children.length <= 4 && p.querySelectorAll(CTRL).length === 1 &&
          (p.tagName === 'LABEL' || p.querySelector('label, output, .val, .lbl'))) return p;
      return null;
    }
    // a stable id per adopted control (its own id, else its place in the section), so stars survive reloads
    function adoptKey(ctrl) {
      var k;
      if (ctrl.id) k = 'a.' + ctrl.id;
      else { var sid = curSec ? curSec.id : 'x'; aSecN[sid] = (aSecN[sid] || 0) + 1; k = 'a.' + sid + '.' + aSecN[sid]; }
      var k0 = k, n = 1;
      while (aById[k] && aById[k].cell.isConnected) k = k0 + '~' + (++n);
      return k;
    }
    function adoptCtrl(ctrl, row, lab) {
      var c, p, sync, key = adoptKey(ctrl);
      ctrl.dataset.skDone = '1';
      if (ctrl.type === 'range') {
        // a value shown inside the label (e.g. <b id="xV">) is not part of the label
        var vEl0 = (row && row.querySelector('.val, output, input[type=number]')) || (ctrl.id && document.getElementById(ctrl.id + 'V'));
        var vT = vEl0 ? txt(vEl0) : '';
        if (vT && lab.slice(-vT.length) === vT) lab = lab.slice(0, -vT.length).trim();
        var mn = parseFloat(ctrl.min), mx = parseFloat(ctrl.max), stp = parseFloat(ctrl.step);
        if (!isFinite(mn)) mn = 0; if (!isFinite(mx)) mx = 100; if (!isFinite(stp) || !(stp > 0)) stp = 1;
        var valEl = (row && row.querySelector('.val, output, input[type=number]')) || (ctrl.id && document.getElementById(ctrl.id + 'V')) || null;
        p = new Param({ id: key, label: lab, min: mn, max: mx, step: stp, int: stp >= 1 && Math.round(stp) === stp, soft: false,
          fmt: function (v) { var t = valEl ? (valEl.tagName === 'INPUT' ? valEl.value : txt(valEl)) : ''; return t !== '' ? t : String(+(+v).toFixed(4)) + (ctrl.dataset.unit || ''); } }, curSec);
        p.internal = true; p.adopt = ctrl; p.value = p.coerce(+ctrl.value);
        p.adoptDefault = function () { return +ctrl.defaultValue; };
        p.onSet = function (v) { ctrl.value = v; ctrl.dispatchEvent(new Event('input', { bubbles: true })); };
        p.onEnd = function () { ctrl.dispatchEvent(new Event('change', { bubbles: true })); };
        params[p.id] = p;
        c = makeCell(p);
        sync = function () { var v = +ctrl.value; if (v !== p.value) p.value = v; p.render(); };
      } else if (ctrl.type === 'checkbox') {
        c = el('div', 'sk-cell sk-tog', starBtn() + '<span class="sk-lab">' + esc(lab) + '</span><span class="sk-dot"></span>');
        c.addEventListener('click', function (e) { if (e.target.closest('.sk-star')) return; if (!ctrl.disabled) ctrl.click(); sync(); kit.commit(); });
        sync = function () { c.classList.toggle('is-on', ctrl.checked); c.classList.toggle('sk-off', ctrl.disabled); };
      } else if (ctrl.tagName === 'SELECT') {
        c = el('div', 'sk-cell sk-pick', starBtn() + '<span class="sk-lab">' + esc(lab) + '</span><span class="sk-val"></span>' + icon('chev', 'sk-chev'));
        if (!lab) c.querySelector('.sk-lab').style.flex = '0 0 0';
        ctrl.classList.add('sk-sel'); c.appendChild(ctrl);
        var sv = c.querySelector('.sk-val');
        ctrl.addEventListener('change', function () { sync(); kit.commit(); });
        // a list whose label and longest choice won't fit in half a palette gets the full width, so neither is cut off
        var nOpt = -1, fitWide = function () {
          if (ctrl.options.length === nOpt) return; nOpt = ctrl.options.length;
          var longest = 0; for (var i = 0; i < nOpt; i++) longest = Math.max(longest, txt(ctrl.options[i]).length);
          var want = lab.length + longest > 18;
          if (c.classList.contains('sk-autowide') !== want) { c.classList.toggle('sk-autowide', want); c.classList.toggle('wide', want || c.dataset.skWide === '1'); refitSoon(); }
        };
        var labEl = c.querySelector('.sk-lab');
        sync = function () {
          var o = ctrl.options[ctrl.selectedIndex]; sv.textContent = o ? txt(o) : ''; c.classList.toggle('sk-off', ctrl.disabled); fitWide();
          // narrower palettes too: once shown, a field whose label or choice is actually cut off widens
          if (!c.classList.contains('wide') && c.offsetParent && lab && (labEl.scrollWidth > labEl.clientWidth + 1 || sv.scrollWidth > sv.clientWidth + 1)) {
            c.classList.add('wide', 'sk-autowide'); refitSoon();
          }
        };
      } else {
        c = el('div', 'sk-cell sk-colc', starBtn() + '<span class="sk-lab">' + esc(lab) + '</span><span class="sk-sw" data-theme-keep></span>');
        ctrl.classList.add('sk-colin'); c.appendChild(ctrl);
        var sw = c.querySelector('.sk-sw');
        ctrl.addEventListener('input', function () { sync(); });
        sync = function () { sw.style.background = ctrl.value; c.title = lab + '  ' + ctrl.value; };
      }
      if (ctrl.dataset.wide !== undefined || (row && row.dataset.wide !== undefined)) { c.classList.add('wide'); c.dataset.skWide = '1'; }
      c.classList.add('sk-adoptcell');
      var a = { id: key, cell: c, ctrl: ctrl, row: row, p: p || null, lab: lab, sec: curSec, mirrors: [], sync: function () {
        sync();
        var hide = !!(row && (row.style.display === 'none' || row.hidden)) || (ctrl.type === 'range' && ctrl.style.display === 'none');
        if (c.hidden !== hide) { c.hidden = hide; refitSoon(); }
        var mh = hide || !!(a.sec && a.sec.hidden);
        a.mirrors.forEach(function (m) { m.sync(); if (m.el.hidden !== mh) m.el.hidden = mh; });
        c.classList.toggle('sk-starred', st.stars.indexOf(key) >= 0);
      } };
      if (!p) {
        var sb = c.querySelector('.sk-star');
        sb.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
        sb.addEventListener('click', function (e) { e.stopPropagation(); e.preventDefault(); toggleStar(key); });
      }
      c.dataset.skKey = key;
      aById[key] = a;
      if (stripReady && st.stars.indexOf(key) >= 0) { clearTimeout(stripT); stripT = setTimeout(buildStrip, 40); }
      adopted.push(a);
      c._skAdopt = a;
      return c;
    }
    function adoptIn(root) {
      var list = root.querySelectorAll(CTRL), done = [];
      for (var i = 0; i < list.length; i++) {
        var ctrl = list[i];
        if (ctrl.dataset.skDone || ctrl.dataset.sk === 'keep' || ctrl.closest('.sk-cell') || ctrl.closest('[data-sk="keep"]')) continue;
        var row = rowOf(ctrl, root);
        if (row && done.indexOf(row) >= 0) continue;
        var group = row ? Array.prototype.filter.call(row.querySelectorAll(CTRL), function (x) { return !x.dataset.skDone && x.dataset.sk !== 'keep' && !x.closest('[data-sk="keep"]'); }) : [ctrl];
        if (row) done.push(row);
        var rl = row ? labelOf(ctrl, row) : labelOf(ctrl, null);
        var anchor = row || ctrl, par = anchor.parentNode, mark = document.createComment('sk'), lastCell = null;
        par.insertBefore(mark, anchor);   // the control may move into its cell, so insert before a fixed marker
        // fields already made inside this row (e.g. its on/off toggle, adopted on its own label) move out with it
        if (row) [].forEach.call(row.querySelectorAll('.sk-cell'), function (c) { par.insertBefore(c, mark); });
        group.forEach(function (x, j) {
          var lab = j === 0 ? rl : (x.dataset.label || labelOf(x, null) || (x.type === 'range' ? 'Amount' : ''));
          if (x.type === 'checkbox' && row && row.tagName !== 'LABEL') lab = x.dataset.label || txt(x.closest('label')) || lab;
          var cell = adoptCtrl(x, row, lab);
          par.insertBefore(cell, mark); lastCell = cell;
          cell._skAdopt.sync();
          if (par !== root && !par.classList.contains('sk-grid')) par.classList.add('sk-subgrid');
        });
        // buttons that shared the row (e.g. "Base colour [■] [Base coat]") move beside the new fields
        // (a button marked data-sk="acc" is an accessory of the field instead, e.g. a small toggle: it goes inside the cell)
        if (row) {
          var rb = Array.prototype.filter.call(row.querySelectorAll(ROWEXTRA), function (b) {
            if (b.closest('.sk-cell') || b.closest('[data-sk="keep"]') || b.classList.contains('val')) return false;   // .val = the control's own readout
            if (b.type === 'number' && row.querySelector('input[type=range]')) return false;   // a slider's number box is its readout (the field edits it)
            if (b.tagName === 'LABEL') { var f = document.getElementById(b.htmlFor); return !!(f && f.type === 'file'); }   // a file button
            return true;
          });
          var isAcc = function (b) { return b.dataset.sk === 'acc' || !!(opts.accessory && b.matches(opts.accessory)); };
          var acc = rb.filter(isAcc); rb = rb.filter(function (b) { return !isAcc(b); });
          if (acc.length && lastCell) acc.forEach(function (b) {
            b.classList.add('sk-acc'); b.addEventListener('pointerdown', function (e) { e.stopPropagation(); }); lastCell.appendChild(b);
          });
          if (rb.length) { var br = el('div', 'sk-btnrow'); rb.forEach(function (b) { br.appendChild(b); }); par.insertBefore(br, mark); }
        }
        par.removeChild(mark);
        if (row) row.classList.add('sk-adopted'); else if (ctrl.type === 'range' || ctrl.type === 'checkbox') ctrl.classList.add('sk-adopted');
      }
    }
    var refitT = 0;
    function refitSoon() { clearTimeout(refitT); refitT = setTimeout(function () { secs.forEach(function (S) { if (st.open[S.id] && !S.pal.hidden && !document.body.classList.contains('tabbed')) { fit(S); place(S, S.pal.offsetLeft, S.pal.offsetTop); } }); }, 60); }
    kit.refit = refitSoon;
    function syncIn(root) { adopted.forEach(function (a) { if (root.contains(a.cell)) a.sync(); }); }
    kit.adopt = function (root) {
      root.classList.add('sk-legacy');
      adoptIn(root);
      ['change', 'click', 'input'].forEach(function (ev) { root.addEventListener(ev, function () { setTimeout(function () { syncIn(root); }, 0); }); });
      var t = 0;
      new MutationObserver(function () { clearTimeout(t); t = setTimeout(function () { adoptIn(root); lvSoon(); refitSoon(); }, 30); }).observe(root, { childList: true, subtree: true });
    };
    setInterval(function () {
      adopted = adopted.filter(function (a) { if (a.cell.isConnected) return true; if (a.cell.dataset.id && params[a.cell.dataset.id] === a.p) delete params[a.cell.dataset.id]; if (aById[a.id] === a) delete aById[a.id]; return false; });
      for (var i = 0; i < adopted.length; i++) {
        var pal = adopted[i].cell.closest('.sk-pal, .sk-sec');
        if (!adopted[i].mirrors.length && pal && (pal.hidden || (pal.classList.contains('sk-sec') && !pal.classList.contains('tabon')))) continue;
        adopted[i].sync();
      }
    }, 150);

    /* ---------- sections: palette (desktop) + tab section (phone) ---------- */
    (opts.sections || []).forEach(function (sd, i) {
      var S = { def: sd, id: sd.id, i: i, params: [] }, grpEl = null;
      S.body = sd.el ? sd.el : el('div', 'sk-grid');
      if (sd.el && sd.el.tagName === 'DETAILS') { sd.el.open = true; sd.el.addEventListener('toggle', function () { if (!sd.el.open) sd.el.open = true; }); }
      if (sd.el) { S.body.classList.add('sk-grid'); curSec = S; S.dyn = []; kit.adopt(S.body); curSec = null; }
      if (sd.build) { S.dyn = []; S.build = function () { S.dyn.forEach(function (id) { delete params[id]; }); S.dyn = []; S.body.innerHTML = ''; curSec = S; sd.build(S.body, kit); curSec = null; }; }
      (sd.params || []).forEach(function (pd) {
        if (pd.type === 'group') { grpEl = S.body.appendChild(el('div', 'sk-grp', esc(pd.label))); grpEl.dataset.with = ''; return; }   // (in My setup a heading shows with any setting under it)
        var p = new Param(pd, S); params[p.id] = p; values[p.id] = p.value; S.params.push(p); order.push(p);
        if (grpEl) { p.grp = grpEl.textContent; grpEl.dataset.with = (grpEl.dataset.with + ' ' + p.id).trim(); }
        S.body.appendChild(makeCell(p));
      });
      S.pal = el('div', 'sk-pal', '<div class="sk-pal-head">' + icon(sd.icon) + '<span class="sk-pal-t">' + esc(sd.title) + '</span>' +
        '<button class="sk-ib sk-popbtn" type="button" title="Pop out into its own window (move it to another screen)">' + icon('popout') + '</button>' +
        '<button class="sk-ib sk-pin" type="button" title="Pin this palette: it stays open when you open another section">' + icon('pin') + '</button>' +
        '<button class="sk-ib sk-x" type="button" title="Close (Esc)">' + icon('close') + '</button></div><div class="sk-pal-body"></div>');
      S.pal.hidden = true; S.pal.dataset.sec = sd.id;
      S.palBody = S.pal.lastChild; S.palBody.appendChild(S.body);
      if (window.ResizeObserver) new ResizeObserver(function () { refitSoon(); }).observe(S.body);   // contents that grow later (lists, loaded pictures) still fit
      pals.appendChild(S.pal);
      S.rail = el('button', 'sk-ri', icon(sd.icon) + '<span>' + esc(sd.title) + '</span>' + (i < 9 ? '<kbd class="sk-kbd">' + (i + 1) + '</kbd>' : ''));
      S.rail.type = 'button';
      S.rail.title = sd.title + (i < 9 ? '  (' + (i + 1) + ')' : '') + ' — Shift+click opens it alongside the others';
      S.rail.addEventListener('click', function (e) { toggleSection(S, e.shiftKey); });
      S.psec = el('div', 'sk-sec'); S.psec.dataset.sec = sd.id;
      panel.appendChild(S.psec);
      S.tab = el('button', '', esc(sd.title)); S.tab.type = 'button';
      S.tab.addEventListener('click', function () { showTab(S.id); splitRevealTools(); });
      tabbar.appendChild(S.tab);
      bindPalette(S);
      secs.push(S); secById[S.id] = S;
    });

    secs.forEach(function (S) { if (S.build) S.build(); });

    /* rail */
    rail.appendChild(el('div', 'sk-rh', 'Sections'));
    secs.forEach(function (S) { rail.appendChild(S.rail); });
    var foot = el('div', 'sk-rail-foot');
    function footBtn(ic, label, tip, fn) { var b = el('button', 'sk-ri', icon(ic) + '<span>' + label + '</span>'); b.type = 'button'; b.title = tip; b.onclick = fn; foot.appendChild(b); return b; }
    var stripB = footBtn('strip', 'Starred strip', 'Show the strip of starred settings on the view', function () { st.strip = !st.strip; persist(); buildStrip(); syncFoot(); });
    stripB.insertAdjacentHTML('beforeend', '<i class="sk-sw-on"></i>');
    var ghostB = footBtn('ghost', 'Fade on drag', 'Palettes fade out while you drag a value so the view shows through', function () { st.ghost = !st.ghost; persist(); syncFoot(); });
    ghostB.insertAdjacentHTML('beforeend', '<i class="sk-sw-on"></i>');
    footBtn('tidy', 'Arrange palettes', 'Line up every open palette side by side along the top of the view, so none overlap', tidy);
    footBtn('closeall', 'Close all', 'Close every palette, pinned ones too', function () { secs.forEach(function (S) { if (st.open[S.id]) closeSection(S); }); });
    var textRow = el('div', 'sk-ri sk-textsize', '<span class="sk-ts-l" title="Text size of the controls">Text</span>');
    var tMinus = el('button', 'sk-ts-b', 'A−'), textVal = el('span', 'sk-ts-v', '100%'), tPlus = el('button', 'sk-ts-b', 'A+');
    tMinus.type = tPlus.type = 'button'; tMinus.title = 'Smaller text in the controls'; tPlus.title = 'Larger text in the controls';
    textVal.title = 'Back to normal size'; textVal.onclick = function () { setText(1); };
    tMinus.onclick = function () { stepText(-1); }; tPlus.onclick = function () { stepText(1); };
    textRow.appendChild(tMinus); textRow.appendChild(textVal); textRow.appendChild(tPlus); foot.appendChild(textRow);
    // every app's credit line, under the rail's buttons (opts.credit: false hides it, a string replaces it)
    if (opts.credit !== false) foot.appendChild(el('div', 'sk-credit', esc(typeof opts.credit === 'string' ? opts.credit : 'Created with help from Claude AI')));
    rail.appendChild(foot);
    function syncFoot() { stripB.classList.toggle('sel', !!st.strip); ghostB.classList.toggle('sel', !!st.ghost); }

    function syncRail() {
      secs.forEach(function (S) {
        var o = st.open[S.id];
        S.rail.classList.toggle('on', !!o); S.rail.classList.toggle('pinned', !!(o && o.pin));
        S.pal.querySelector('.sk-pin').classList.toggle('on', !!(o && o.pin));
        S.pal.classList.toggle('fold', !!(o && o.fold));
      });
    }
    function front(S) { S.pal.style.zIndex = ++zTop; }
    function stageBox() { return { w: stage.clientWidth, h: stage.clientHeight }; }

    function popped(S) { return !!(pops && S && pops[S.id]); }   // pops is set further down; early calls see none
    function fit(S) {
      if (popped(S)) return;
      var b = stageBox(), cols = S.def.cols || 2;
      S.pal.classList.remove('overflow'); S.palBody.style.maxHeight = '';
      for (; ; cols++) {
        S.pal.style.setProperty('--cols', cols); S.body.style.setProperty('--cols', cols);
        if (S.pal.offsetHeight <= b.h - 16 || cols >= 4 || S.pal.offsetWidth + 160 > b.w) break;
      }
      if (S.pal.offsetHeight > b.h - 16) {
        // too tall for the view: the body scrolls. The body is zoomed by Text size, so its max-height is in zoomed units.
        var head = S.pal.getBoundingClientRect().height - S.palBody.getBoundingClientRect().height;
        S.pal.classList.add('overflow');
        S.palBody.style.maxHeight = Math.max(80, (b.h - 16 - head) / (+st.ui || 1)) + 'px';
      }
    }
    function clampPos(S, x, y) {
      var b = stageBox();
      return { x: clamp(x, 0, Math.max(0, b.w - S.pal.offsetWidth)), y: clamp(y, 0, Math.max(0, b.h - Math.min(S.pal.offsetHeight, b.h))) };
    }
    function place(S, x, y) { var q = clampPos(S, x, y); S.pal.style.left = q.x + 'px'; S.pal.style.top = q.y + 'px'; st.pos[S.id] = q; }
    function autoPos(S) {
      var b = stageBox(), w = S.pal.offsetWidth, x = 10;
      var others = secs.filter(function (o) { return o !== S && st.open[o.id]; })
        .map(function (o) { return o.pal.offsetLeft + o.pal.offsetWidth; }).sort(function (a, c) { return a - c; });
      if (others.length) { x = others[others.length - 1] + 8; if (x + w > b.w) x = 10 + others.length * 22; }
      return { x: x, y: 10 + (x + w > b.w ? others.length * 22 : 0) };
    }

    // does palette S at position p cover much of another open palette?
    function overlaps(S, p) {
      var w = S.pal.offsetWidth, h = S.pal.offsetHeight;
      return secs.some(function (o) {
        if (o === S || !st.open[o.id] || o.pal.hidden) return false;
        var ox = Math.max(0, Math.min(p.x + w, o.pal.offsetLeft + o.pal.offsetWidth) - Math.max(p.x, o.pal.offsetLeft));
        var oy = Math.max(0, Math.min(p.y + h, o.pal.offsetTop + o.pal.offsetHeight) - Math.max(p.y, o.pal.offsetTop));
        return ox * oy > 0.15 * Math.min(w * h, o.pal.offsetWidth * o.pal.offsetHeight);
      });
    }
    function openSection(S, additive, slot) {
      if (document.body.classList.contains('tabbed')) { showTab(S.id); return; }
      if (popped(S)) { try { pops[S.id].win.focus(); } catch (e) {} return; }
      var reuse = slot || null;
      if (!additive) secs.forEach(function (o) {
        if (o !== S && st.open[o.id] && !st.open[o.id].pin && !popped(o)) { if (!reuse) reuse = st.pos[o.id]; closeSection(o, true); }
      });
      if (!st.open[S.id]) st.open[S.id] = { pin: false, fold: false };
      S.pal.hidden = false; adopted.forEach(function (a) { if (S.body.contains(a.cell)) a.sync(); }); syncRail(); fit(S); front(S);
      var p = st.pos[S.id] || reuse;
      if (!p || overlaps(S, p)) p = autoPos(S);
      place(S, p.x, p.y); persist();
    }
    function closeSection(S) { if (popped(S)) popIn(S, false, true); delete st.open[S.id]; S.pal.hidden = true; syncRail(); persist(); }
    function toggleSection(S, additive) { if (st.open[S.id] && !document.body.classList.contains('tabbed')) closeSection(S); else openSection(S, additive); }
    kit.openSection = function (id, additive) { if (secById[id]) openSection(secById[id], additive); };

    function tidy() {
      var x = 10, y = 10, rowH = 0, b = stageBox();
      secs.forEach(function (S) {
        if (!st.open[S.id] || S.pal.hidden) return;
        fit(S);
        var w = S.pal.offsetWidth;
        if (x > 10 && x + w > b.w) { x = 10; y += rowH + 8; rowH = 0; }
        place(S, x, y); x += w + 8; rowH = Math.max(rowH, S.pal.offsetHeight);
      });
      persist();
    }

    function bindPalette(S) {
      var head = S.pal.firstChild;
      S.pal.addEventListener('pointerdown', function () { front(S); }, true);
      head.querySelector('.sk-x').addEventListener('click', function () { closeSection(S); });
      head.querySelector('.sk-popbtn').addEventListener('click', function () { popOut(S); });
      head.querySelector('.sk-pin').addEventListener('click', function () { var o = st.open[S.id]; if (o) { o.pin = !o.pin; syncRail(); persist(); } });
      head.addEventListener('dblclick', function (e) { if (e.target.closest('.sk-ib')) return; var o = st.open[S.id]; if (o) { o.fold = !o.fold; syncRail(); if (!o.fold) fit(S); place(S, S.pal.offsetLeft, S.pal.offsetTop); persist(); } });
      head.addEventListener('pointerdown', function (e) {
        if (e.button !== 0 || e.target.closest('.sk-ib')) return;
        e.preventDefault();
        var id = e.pointerId, ox = e.clientX - S.pal.offsetLeft, oy = e.clientY - S.pal.offsetTop;
        try { head.setPointerCapture(id); } catch (er) {}
        function mv(ev) { if (ev.pointerId === id) place(S, ev.clientX - ox, ev.clientY - oy); }
        function up(ev) { if (ev.pointerId !== id) return; head.removeEventListener('pointermove', mv); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up); persist(); }
        head.addEventListener('pointermove', mv); head.addEventListener('pointerup', up); head.addEventListener('pointercancel', up);
      });
    }

    /* ---------- pop-out windows (desktop): a section in its own browser window, e.g. on a second screen ---------- */
    // The section's own elements move into the window and keep working: the app's code still holds them, the kit's
    // fields drive the original controls, and lookups by id or selector on the main page also search the windows.
    var pops = {};
    var popShim = false;
    function shimLookups() {
      if (popShim) return; popShim = true;
      var gid = document.getElementById, qs = document.querySelector, qsa = document.querySelectorAll;
      function wins() { return Object.keys(pops).map(function (k) { return pops[k].win.document; }); }
      document.getElementById = function (id) {
        var r = gid.call(document, id); if (r) return r;
        var ds = wins(); for (var i = 0; i < ds.length; i++) { r = ds[i].getElementById(id); if (r) return r; }
        return null;
      };
      document.querySelector = function (s) {
        var r = qs.call(document, s); if (r) return r;
        var ds = wins(); for (var i = 0; i < ds.length; i++) { r = ds[i].querySelector(s); if (r) return r; }
        return null;
      };
      document.querySelectorAll = function (s) {
        var ds = wins(), first = qsa.call(document, s); if (!ds.length) return first;
        var out = Array.prototype.slice.call(first);
        ds.forEach(function (d) { out = out.concat(Array.prototype.slice.call(d.querySelectorAll(s))); });
        out.item = function (i) { return out[i] || null; };
        return out;
      };
    }
    function popStyles(d) {
      var old = d.getElementById('sk-pop-css'); if (old) old.remove();
      var css = '', links = [];
      Array.prototype.forEach.call(document.styleSheets, function (sh) {
        try { Array.prototype.forEach.call(sh.cssRules, function (r) { css += r.cssText + '\n'; }); }
        catch (e) { if (sh.href) links.push(sh.href); }
      });
      d.head.querySelectorAll('[data-sk-pop]').forEach(function (l) { l.remove(); });
      var s = d.createElement('style'); s.id = 'sk-pop-css'; s.textContent = css + POPCSS; d.head.appendChild(s);
      // sheets from another origin can't be read here: fetch their text (falling back to a link), placed before the rest
      links.forEach(function (h) {
        var holder = d.createElement('style'); holder.setAttribute('data-sk-pop', ''); d.head.insertBefore(holder, s);
        fetch(h).then(function (r) { if (!r.ok) throw 0; return r.text(); }).then(function (t) { holder.textContent = t; }, function () {
          var l = d.createElement('link'); l.rel = 'stylesheet'; l.href = h; l.setAttribute('data-sk-pop', ''); d.head.insertBefore(l, holder);
        });
      });
      var de = document.documentElement, pe = d.documentElement;
      pe.className = de.className; pe.setAttribute('style', de.getAttribute('style') || '');
      Array.prototype.forEach.call(de.attributes, function (a) { if (/^data-/.test(a.name)) pe.setAttribute(a.name, a.value); });
      d.body.className = document.body.className.replace(/\btabbed\b/, '') + ' sk-popwin';
    }
    var POPCSS = 'html,body{margin:0;height:100%;background:var(--sk-bg,#111)}body.sk-popwin{overflow:hidden;display:flex;flex-direction:column}' +
      '.sk-popwin .sk-pal.sk-popped{position:static;display:flex;flex-direction:column;width:auto!important;max-width:none;height:100%;border-radius:0;border:0;box-shadow:none;animation:none}' +
      '.sk-popwin .sk-popped>.sk-pal-head{cursor:default}' +
      '.sk-popwin .sk-popped>.sk-pal-body{flex:1;overflow:auto;max-height:none!important}';
    function popCols(S, p) {   // as many columns as the window holds
      var colw = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sk-col-w')) || 150;
      var cols = Math.max(1, Math.min(6, Math.floor((p.win.innerWidth - 24) / (colw * (+st.ui || 1)))));
      S.body.style.setProperty('--cols', cols); p.shell.style.setProperty('--cols', cols);
    }
    function popOut(S) {
      if (pops[S.id]) { try { pops[S.id].win.focus(); } catch (e) {} return; }
      var r = S.pal.getBoundingClientRect();
      var w = Math.round(Math.max(300, r.width + 16)), h = Math.round(Math.min(Math.max(240, r.height + 40), (screen.availHeight || 900) - 80));
      var x = Math.round((window.screenX || 0) + r.right + 20), y = Math.round((window.screenY || 0) + Math.max(60, r.top));
      var win = window.open('', 'skpop_' + String(app).replace(/\W+/g, '') + '_' + S.id, 'popup=yes,width=' + w + ',height=' + h + ',left=' + x + ',top=' + y);
      if (!win) { kit.toast('The browser blocked the window — allow pop-ups for this site, then try again'); return; }
      var d = win.document;
      d.open(); d.write('<!doctype html><html><head><meta charset="utf-8"><base href="' + esc(location.href) + '"><title></title></head><body></body></html>'); d.close();
      d.title = S.def.title + ' — ' + app;
      shimLookups();
      var shell = d.createElement('div'); shell.className = 'sk-pal sk-popped';
      shell.innerHTML = '<div class="sk-pal-head">' + icon(S.def.icon) + '<span class="sk-pal-t">' + esc(S.def.title) + '</span>' +
        '<button class="sk-ib sk-popback" type="button" title="Put it back in the main window">' + icon('popout') + '</button></div><div class="sk-pal-body"></div>';
      var body = shell.lastChild;
      var p = { win: win, shell: shell, body: body };
      pops[S.id] = p;
      popStyles(d);
      d.body.appendChild(shell);
      body.appendChild(S.body);   // the same elements, now in the new window
      popCols(S, p);
      shell.querySelector('.sk-popback').addEventListener('click', function () { popIn(S, false); });
      win.addEventListener('resize', function () { popCols(S, p); });
      win.addEventListener('pagehide', function () { if (pops[S.id] === p) popIn(S, true); });
      // the main window's shortcuts (undo, keys 1–9 …) work from the pop-out too
      d.addEventListener('keydown', function (e) {
        if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
        var ev = new KeyboardEvent('keydown', { key: e.key, code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey, bubbles: true, cancelable: true });
        if (!document.dispatchEvent(ev)) e.preventDefault();
      });
      if (!st.open[S.id]) st.open[S.id] = { pin: true, fold: false };
      S.pal.hidden = true; S.rail.classList.add('sk-popped-ri'); syncRail(); persist();
      adopted.forEach(function (a) { if (S.body.contains(a.cell)) a.sync(); });
    }
    // closed: the window is already going; keepClosed: the section closes instead of returning to a palette
    function popIn(S, closed, keepClosed) {
      var p = pops[S.id]; if (!p) return;
      delete pops[S.id];
      S.body.style.removeProperty('--cols');
      S.palBody.appendChild(S.body);
      S.rail.classList.remove('sk-popped-ri');
      if (!closed) try { p.win.close(); } catch (e) {}
      if (keepClosed || !st.open[S.id]) { S.pal.hidden = true; syncRail(); return; }
      openSection(S, true);
    }
    kit.popOut = function (id) { if (secById[id]) popOut(secById[id]); };
    addEventListener('pagehide', function () { Object.keys(pops).forEach(function (k) { try { pops[k].win.close(); } catch (e) {} }); });
    // theme and text size follow into the windows
    function popRestyle() { if (!pops) return; Object.keys(pops).forEach(function (k) { popStyles(pops[k].win.document); popCols(secById[k], pops[k]); }); }
    addEventListener('snicker-theme', function () { setTimeout(popRestyle, 30); });

    kit.setSectionHidden = function (id, hide) {
      var S = secById[id]; if (!S) return;
      S.appHide = !!hide; hide = S.hidden = S.appHide || !!S.lvOff; S.rail.hidden = S.hidden; S.tab.hidden = S.hidden;
      adopted.forEach(function (a) { if (a.sec === S && a.mirrors.length) a.sync(); });
      if (hide && st.open[id]) closeSection(S);
      if (hide && document.body.classList.contains('tabbed') && S.psec.classList.contains('tabon')) showTab(null);
    };

    /* ---------- phone tabs ---------- */
    function showTab(id) {
      var S = secById[id];
      if (!S || S.hidden) S = secs.filter(function (o) { return !o.hidden; })[0];
      if (!S) return;
      secs.forEach(function (o) { o.psec.classList.toggle('tabon', o === S); o.tab.classList.toggle('on', o === S); });
      saveRaw(TABKEY, S.id);
      S.tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    /* ---------- starred strip ---------- */
    function toggleStar(id) {
      var i = st.stars.indexOf(id);
      if (i >= 0) st.stars.splice(i, 1); else st.stars.push(id);
      persist(); buildStrip(); if (params[id]) params[id].render();
      if (aById[id]) aById[id].sync();
    }
    // a strip copy of an adopted toggle, list or color; it drives the app's own control
    function mirrorCell(a) {
      var ctrl = a.ctrl, c, sync, m;
      if (ctrl.type === 'checkbox') {
        c = el('div', 'sk-cell sk-tog', starBtn() + '<span class="sk-lab">' + esc(a.lab || (a.sec && a.sec.def.title) || '') + '</span><span class="sk-dot"></span>');
        c.addEventListener('click', function (e) { if (e.target.closest('.sk-star')) return; if (!ctrl.disabled) ctrl.click(); a.sync(); kit.commit(); });
        sync = function () { c.classList.toggle('is-on', ctrl.checked); c.classList.toggle('sk-off', ctrl.disabled); };
      } else if (ctrl.tagName === 'SELECT') {
        c = el('div', 'sk-cell sk-pick', starBtn() + '<span class="sk-lab">' + esc(a.lab || (a.sec && a.sec.def.title) || '') + '</span><span class="sk-val"></span>' + icon('chev', 'sk-chev'));
        var sel = document.createElement('select'); sel.className = 'sk-sel'; sel.innerHTML = ctrl.innerHTML; c.appendChild(sel);
        var sv = c.querySelector('.sk-val');
        sel.addEventListener('change', function () { ctrl.value = sel.value; ctrl.dispatchEvent(new Event('change', { bubbles: true })); a.sync(); kit.commit(); });
        sync = function () { if (sel.options.length !== ctrl.options.length) sel.innerHTML = ctrl.innerHTML; sel.value = ctrl.value; var o = ctrl.options[ctrl.selectedIndex]; sv.textContent = o ? txt(o) : ''; c.classList.toggle('sk-off', ctrl.disabled); };
      } else {
        c = el('div', 'sk-cell sk-colc', starBtn() + '<span class="sk-lab">' + esc(a.lab || (a.sec && a.sec.def.title) || '') + '</span><span class="sk-sw" data-theme-keep></span>');
        var ci = document.createElement('input'); ci.type = 'color'; ci.className = 'sk-colin'; c.appendChild(ci);
        var sw = c.querySelector('.sk-sw');
        ci.addEventListener('input', function () { ctrl.value = ci.value; ctrl.dispatchEvent(new Event('input', { bubbles: true })); a.sync(); });
        ci.addEventListener('change', function () { ctrl.dispatchEvent(new Event('change', { bubbles: true })); kit.commit(); });
        sync = function () { if (document.activeElement !== ci) ci.value = ctrl.value; sw.style.background = ctrl.value; };
      }
      c.classList.add('sk-starred');
      var sb = c.querySelector('.sk-star');
      sb.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      sb.addEventListener('click', function (e) { e.stopPropagation(); e.preventDefault(); toggleStar(a.id); });
      m = { el: c, sync: sync }; a.mirrors.push(m); sync();
      return c;
    }
    function buildStrip() {
      var can = order.some(function (p) { return p.type !== 'button'; }) || adopted.length > 0;
      adopted.forEach(function (a) { a.mirrors = []; });
      stripB.hidden = !can;
      strip.innerHTML = ''; strip.hidden = !st.strip || !can;
      var ids = st.stars.filter(function (id) { return (params[id] || aById[id]) && lvShown(id); });
      if (!ids.length && lvOn() !== 'full') { strip.hidden = true; return; }
      if (!ids.length) { strip.appendChild(el('div', 'sk-strip-hint', icon('star') + 'Star a setting (☆ at the left of any field) to keep it here on the view')); return; }
      ids.forEach(function (id) {
        var a = aById[id], c, sec;
        if (a && !a.p) { c = mirrorCell(a); sec = a.sec; c.title = a.lab; }
        else { c = makeCell(params[id]); sec = params[id].sec; if (a) a.mirrors.push({ el: c, sync: function () {} }); }
        if (sec && sec.def) c.title = sec.def.title + ' › ' + (c.title || '');
        strip.appendChild(c);
        if (a) c.hidden = a.cell.hidden || !!(a.sec && a.sec.hidden);
      });
    }

    /* ---------- sideways scrolling (narrow windows) ---------- */
    function hscroll(bar) {
      function edges() {
        var max = bar.scrollWidth - bar.clientWidth;
        bar.classList.toggle('sk-more-l', max > 1 && bar.scrollLeft > 1);
        bar.classList.toggle('sk-more-r', max > 1 && bar.scrollLeft < max - 1);
      }
      bar.addEventListener('wheel', function (e) {   // a mouse wheel scrolls it sideways
        if (bar.scrollWidth <= bar.clientWidth + 1 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
        if (e.target.closest && e.target.closest('.sk-q, .sk-results, select')) return;
        bar.scrollLeft += e.deltaY; e.preventDefault();
      }, { passive: false });
      var drag = null;   // drag it with the mouse; a drag doesn't click what it started on
      bar.addEventListener('pointerdown', function (e) {
        if (e.pointerType !== 'mouse' || e.button !== 0 || bar.scrollWidth <= bar.clientWidth + 1 || e.target.closest('.sk-q, input, select')) return;
        drag = { x: e.clientX, s: bar.scrollLeft, moved: false };
      });
      addEventListener('pointermove', function (e) {
        if (!drag) return;
        var dx = e.clientX - drag.x;
        if (!drag.moved && Math.abs(dx) > 5) drag.moved = true;
        if (drag.moved) bar.scrollLeft = drag.s - dx;
      });
      addEventListener('pointerup', function () {
        if (drag && drag.moved) bar.addEventListener('click', function stop(ev) { ev.stopPropagation(); ev.preventDefault(); }, { capture: true, once: true });
        drag = null;
      });
      bar.addEventListener('scroll', edges);
      addEventListener('resize', edges);
      if (window.ResizeObserver) new ResizeObserver(edges).observe(bar);
      setTimeout(edges, 0);
    }
    hscroll(top); hscroll(tabbar);

    /* ---------- top bar ---------- */
    var menuEl = null;
    function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
    function menu(btn, items) {
      if (menuEl && menuEl._btn === btn) { closeMenu(); return; }
      closeMenu();
      var m = el('div', 'sk-menu'); m._btn = btn;
      items.forEach(function (it) {
        if (it === '-') { m.appendChild(el('div', 'sk-md')); return; }
        if (it.head) { m.appendChild(el('div', 'sk-mh', esc(it.head))); return; }
        var b = el('button', 'sk-mi', (it.icon ? icon(it.icon) : '') + '<span>' + esc(it.label) + '</span>' + (it.key ? '<kbd>' + esc(it.key) + '</kbd>' : ''));
        b.type = 'button'; b.onclick = function () { closeMenu(); it.run(); };
        m.appendChild(b);
      });
      document.body.appendChild(m);
      var r = btn.getBoundingClientRect();
      m.style.top = (r.bottom + 4) + 'px';
      m.style.maxHeight = Math.max(120, innerHeight - r.bottom - 12) + 'px'; m.style.overflowY = 'auto';   // long menus (big text) scroll
      m.style.left = Math.min(r.left, innerWidth - m.offsetWidth - 6) + 'px';
      menuEl = m;
    }
    document.addEventListener('pointerdown', function (e) { if (menuEl && !menuEl.contains(e.target) && e.target.closest('.sk-tb') !== menuEl._btn) closeMenu(); }, true);

    function tb(ic, label, tip, fn, menuBtn) {
      var b = el('button', 'sk-tb' + (label ? '' : ' sk-icon-only'), icon(ic) + (label ? '<span>' + esc(label) + '</span>' : '') + (menuBtn ? icon('chev', 'sk-chev') : ''));
      b.type = 'button'; b.title = tip; b.addEventListener('click', function () { fn(b); });
      top.appendChild(b); return b;
    }
    function sep() { top.appendChild(el('div', 'sk-sep')); }

    // hide / show the left sections bar (remembered per app); while it's hidden a Sections menu in the top bar opens palettes
    var railB = tb('rail', '', 'Hide or show the sections bar on the left', function () { setRail(st.rail === false); });
    railB.classList.add('sk-railbtn');
    top.appendChild(el('div', 'sk-brand', '<span class="sk-app">' + esc(app) + '</span>' + (opts.version ? '<span class="sk-ver">v' + esc(opts.version) + '</span>' : '')));
    var lvBar = null, lvEdit = null, lvNote = null;
    if (L) {
      lvBar = el('div', 'sk-lv'); lvBar.setAttribute('role', 'group'); lvBar.setAttribute('aria-label', 'Which settings to show');
      [['simple', 'Simple', 'Just the basics'], ['my', 'My setup', 'Only the settings you picked'], ['full', 'Full', 'Every setting']].forEach(function (x) {
        var b = el('button', '', x[1]); b.type = 'button'; b.title = x[2]; b.dataset.lv = x[0];
        b.addEventListener('click', function () { kit.setLevel(x[0], true); }); lvBar.appendChild(b);
      });
      top.appendChild(lvBar);
      lvEdit = tb('plus', 'Add or remove', 'Choose which settings My setup shows', function () { lvPicker(); });
      lvEdit.classList.add('sk-lvedit');
      lvNote = el('button', 'sk-lvnote'); lvNote.type = 'button'; lvNote.hidden = true; lvNote.addEventListener('click', function () { lvNoteMenu(); });
      top.appendChild(lvNote);
    }
    var themeSlot = el('span', 'sk-theme'); themeSlot.setAttribute('data-snicker-theme', ''); themeSlot.title = 'UI theme'; top.appendChild(themeSlot);
    // snicker-ui builds its picker when the page loads; if that came before the kit, it floats at the bottom-left. Move it here.
    function adoptTheme() {
      var r = document.getElementById('snicker-theme');
      if (r && r.parentElement !== themeSlot) { r.classList.add('slot'); themeSlot.appendChild(r); }
    }
    adoptTheme();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(adoptTheme, 0); });
    addEventListener('load', adoptTheme);
    // snicker-ui's theme menu hangs below its button; the top bar scrolls sideways (and so clips), so pin the menu to the page
    function placeTheme() {
      var m = themeSlot.querySelector('.menu'), b = themeSlot.querySelector('button');
      if (!m || !b) return;
      var r = b.getBoundingClientRect();
      m.style.position = 'fixed'; m.style.top = (r.bottom + 4) + 'px'; m.style.left = Math.max(6, r.left) + 'px'; m.style.bottom = 'auto'; m.style.zIndex = 80;
    }
    // snicker-ui stops its button's click, so watch for its "open" class. While the menu is open the top bar sits
    // above the palettes (they climb in z as they're brought forward), or the menu would open behind them.
    function themeOpen() { var r = themeSlot.querySelector('#snicker-theme'); return !!(r && r.classList.contains('open')); }
    function syncTheme() { if (themeOpen()) { placeTheme(); top.classList.add('sk-top-front'); } else top.classList.remove('sk-top-front'); }
    if (window.MutationObserver) new MutationObserver(syncTheme).observe(themeSlot, { attributes: true, attributeFilter: ['class'], subtree: true, childList: true });
    themeSlot.addEventListener('click', function () { setTimeout(syncTheme, 0); }, true);
    top.addEventListener('scroll', placeTheme);
    var secMenuB = tb('layers', 'Sections', 'Open a section (the sections bar is hidden)', function (b) {
      var items = secs.filter(function (S) { return !S.hidden; }).map(function (S, i) {
        return { icon: S.def.icon, label: S.def.title + (st.open[S.id] ? '  ✓' : ''), key: i < 9 ? String(i + 1) : '', run: function () { toggleSection(S, true); } };
      });
      items.push('-', { icon: 'rail', label: 'Show the sections bar', run: function () { setRail(true); } },
        { icon: 'tidy', label: 'Arrange palettes', run: tidy },
        { icon: 'closeall', label: 'Close all palettes', run: function () { secs.forEach(function (S) { if (st.open[S.id]) closeSection(S); }); } },
        '-', { head: 'Text size ' + Math.round(uiScale() * 100) + '%' },
        { icon: 'up', label: 'Larger text', run: function () { stepText(1); } },
        { icon: 'dot', label: 'Normal text', run: function () { setText(1); } },
        { icon: 'chev', label: 'Smaller text', run: function () { stepText(-1); } });
      menu(b, items);
    }, true);
    secMenuB.classList.add('sk-secmenu');
    function setRail(on) {
      st.rail = on ? true : false; persist();
      document.body.classList.toggle('sk-norail', !on);
      railB.classList.toggle('sel', !on);
      railB.title = on ? 'Hide the sections bar on the left' : 'Show the sections bar on the left';
      setTimeout(function () { dispatchEvent(new Event('resize')); }, 0);   // the view got wider or narrower
    }
    // UI text size: everything the kit draws (top bar, rail, palettes, menus, strip, tabs) scales together; the picture doesn't
    var TEXT_STEPS = [0.85, 1, 1.15, 1.3, 1.5, 1.75];
    function uiScale() { return +st.ui || 1; }
    function setText(v) {
      st.ui = v; persist();
      document.documentElement.style.setProperty('--sk-ui', v);
      if (typeof textVal !== 'undefined' && textVal) textVal.textContent = Math.round(v * 100) + '%';
      setTimeout(function () { dispatchEvent(new Event('resize')); placeResults && placeResults(); refitSoon(); popRestyle(); }, 0);
    }
    function stepText(d) {
      var v = uiScale(), i = 0;
      for (var j = 0; j < TEXT_STEPS.length; j++) if (Math.abs(TEXT_STEPS[j] - v) < Math.abs(TEXT_STEPS[i] - v)) i = j;
      setText(TEXT_STEPS[Math.max(0, Math.min(TEXT_STEPS.length - 1, i + d))]);
    }
    setText(uiScale()); setRail(st.rail !== false);   // the saved text size and sections-bar state
    sep();
    // File group: Open · Presets · Export
    if (A.open) topItem('open', 'Open', tb('open', 'Open', 'Open a file', function () { A.open(kit); }));
    var fileIn = el('input'); fileIn.type = 'file'; fileIn.accept = '.json,application/json'; fileIn.hidden = true; document.body.appendChild(fileIn);
    fileIn.addEventListener('change', function () {
      var f = fileIn.files[0]; if (!f) return;
      f.text().then(function (t) {
        try { var j = JSON.parse(t); kit.setAll(opts.presetIn ? opts.presetIn(j) : (j.values || j)); kit.toast('Preset loaded'); } catch (e) { kit.toast('Not a preset file'); }
      });
      fileIn.value = '';
    });
    if (opts.presets !== false && !(opts.presetFiles === false && !(opts.presets && opts.presets.length))) {
      var presetB = tb('preset', 'Presets', 'Built-in presets, save and load your own', function (b) {
        var items = [];
        if (opts.presets && opts.presets.length) {
          items.push({ head: 'Built-in' });
          opts.presets.forEach(function (pr) { items.push({ label: pr.name, run: function () { if (pr.run) { pr.run(kit); kit.commit(); } else { kit.reset(); kit.setAll(pr.values); } } }); });
          if (opts.presetFiles !== false) items.push('-');
        }
        if (opts.presetFiles !== false) {
          items.push({ icon: 'export', label: 'Save preset to file', run: savePreset });
          items.push({ icon: 'open', label: 'Load preset from file', run: function () { fileIn.click(); } });
        }
        menu(b, items);
      }, true);
      topItem('presets', 'Presets', presetB);
    }
    function savePreset() {
      var blob = new Blob([JSON.stringify({ app: app, version: opts.version, values: snapshot() }, null, 1)], { type: 'application/json' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = app + ' preset.json'; a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    }
    if (opts.export) topItem('export', 'Export', tb('export', 'Export', 'Export: size, format and quality (E exports right away)', function (b) { if (lvOn() === 'simple') lvSave(); else exportPanel(b); }, true));
    else if (A.export) {
      if (typeof A.export === 'function') topItem('export', 'Export', tb('export', 'Export', 'Export the image', function () { A.export(kit); }));
      else topItem('export', 'Export', tb('export', 'Export', 'Export', function (b) { menu(b, A.export.map(function (x) { return { icon: x.icon || 'export', label: x.label, key: x.key, run: function () { x.run(kit); } }; })); }, true));
    }
    sep();
    // Edit group: Undo · Redo
    undoB = tb('undo', '', 'Undo (' + MOD + 'Z)', kit.undo);
    redoB = tb('redo', '', 'Redo (' + MOD + 'Shift+Z)', kit.redo);
    topItem('undo', 'Undo and redo', undoB, redoB);
    sep();
    // Generate group: Random · Reset
    if (A.random) topItem('random', 'Random', tb('random', 'Random', 'Randomize', function () { A.random(kit); }));
    var resetB = tb('reset', 'Reset', 'Reset every setting to its default', function () { kit.reset(); });
    topItem('reset', 'Reset', resetB);
    var appSlot = el('div', 'sk-appslot'); top.appendChild(appSlot);
    kit.addTop = function (node) { node.classList.add('sk-tb'); appSlot.appendChild(node); return node; };
    top.appendChild(el('div', 'sk-fill-space'));
    // Search
    var sbox = el('div', 'sk-search', icon('search') + '<input class="sk-q" type="search" placeholder="Find a setting" spellcheck="false" aria-label="Find a setting"><kbd class="sk-kbd">/</kbd>');
    top.appendChild(sbox); topItem('search', 'Find a setting', sbox);
    top.appendChild(el('div', 'sk-fill-space'));
    // View group: Shelf · Fullscreen · Theme · Help
    if (A.shelf) kit.shelfButton = tb('shelf', 'Shelf', 'Send to / take from the shared shelf', function (b) { A.shelf(kit, b); });
    if (A.shelf) topItem('shelf', 'Shelf', kit.shelfButton);
    if (A.open) kit.openButton = top.querySelector('.sk-tb');
    topItem('full', 'Fullscreen', tb('full', '', 'Fullscreen (F)', toggleFull));
    topItem('help', 'Help and shortcuts', tb('help', '', 'Help and shortcuts (?)', help));
    topItem('theme', 'Theme', themeSlot);

    function toggleFull() {
      if (document.fullscreenElement) document.exitFullscreen(); else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {});
    }

    /* ---------- standard Export panel ---------- */
    // Always width × height plus a preset list (Campfire's). Apps with a fixed shape pass export.aspect (or source /
    // square): then width and height stay linked and the presets keep that shape.
    var E = opts.export || null, xpEl = null, X = null, xP = {}, xBusy = false;
    function internal(def, onSet) { var p = new Param(def, null); p.internal = true; p.onSet = onSet; params[p.id] = p; return p; }
    function viewSize(m) { return [Math.max(16, Math.round(stage.clientWidth * m)), Math.max(16, Math.round(stage.clientHeight * m))]; }
    function srcSize() { var s = E.source ? E.source() : null; return s && s[0] ? s : null; }
    function aspect() {
      if (E.aspect != null) { var a = typeof E.aspect === 'function' ? E.aspect() : E.aspect; if (a > 0) return a; }
      if (E.square) return 1;
      var s = srcSize(); return s ? s[0] / s[1] : (E.source ? null : null);
    }
    var LONG = [8192, 6144, 4096, 3840, 3200, 2560, 2048, 1920, 1600, 1280, 1024, 800, 640, 512];
    function longList() { var mx = E.maxSize || 16384; return (E.square ? E.square.slice().sort(function (a, b) { return b - a; }) : LONG).filter(function (n) { return n <= mx; }); }
    function byLong(n) { var a = aspect() || 1; return a >= 1 ? [n, Math.max(1, Math.round(n / a))] : [Math.max(1, Math.round(n * a)), n]; }
    function defaultSrc() { return E.source ? 'src1' : E.square ? 'long:' + E.square[Math.min(1, E.square.length - 1)] : E.aspect != null ? 'long:1920' : 'view2'; }
    function validSrc(s) {
      if (!s) return false;
      if (s === 'custom') return true;
      if (/^src/.test(s)) return !!E.source;
      if (/^view/.test(s)) return !E.source && aspect() == null;
      if (/^long:/.test(s)) return aspect() != null || !!E.source;
      return aspect() == null;   // a WxH preset only when the shape is free
    }
    function xSync() {
      var s = X.src, wh = null;
      if (/^view/.test(s)) wh = viewSize(+s.slice(4));
      else if (/^src/.test(s)) { var ss = srcSize(); if (ss) wh = [Math.round(ss[0] * +s.slice(3)), Math.round(ss[1] * +s.slice(3))]; }
      else if (/^long:/.test(s)) wh = byLong(+s.slice(5));
      else if (/^\d+x\d+$/.test(s)) wh = s.split('x').map(Number);
      else { var a = aspect(); if (a) wh = [X.w, Math.max(1, Math.round(X.w / a))]; }
      if (wh) { X.w = wh[0]; X.h = wh[1]; }
    }
    if (E) {
      X = st.export = Object.assign({ src: '', w: 1920, h: 1080, fmt: 'png', q: 0.92, pre: false }, E.defaults || {}, st.export || {});
      if (!validSrc(X.src)) X.src = defaultSrc();
      if (E.formats && E.formats.indexOf(X.fmt) < 0) X.fmt = E.formats[0];
      var mx = E.maxSize || 16384, applying = false;
      var sizeSet = function (which) {
        return function (v) {
          if (which === 'w') X.w = v; else X.h = v;
          if (!applying) {
            X.src = 'custom';
            var a = aspect();
            if (a) { applying = true; if (which === 'w') { X.h = Math.max(1, Math.round(X.w / a)); kit.set('_xh', X.h); } else { X.w = Math.max(1, Math.round(X.h * a)); kit.set('_xw', X.w); } applying = false; }
          }
          xRefresh(); persist();
        };
      };
      xP.w = internal({ id: '_xw', label: 'Width', value: X.w, min: 16, max: mx, int: true, unit: ' px' }, sizeSet('w'));
      xP.h = internal({ id: '_xh', label: 'Height', value: X.h, min: 16, max: mx, int: true, unit: ' px' }, sizeSet('h'));
      xP.fmt = internal({ id: '_xfmt', label: 'Format', value: X.fmt, wide: true, options: [{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPG' }, { value: 'webp', label: 'WebP' }].filter(function (o) { return !E.formats || E.formats.indexOf(o.value) >= 0; }) }, function (v) { X.fmt = v; xRefresh(); persist(); });
      xP.q = internal({ id: '_xq', label: 'Quality', value: X.q, min: 0.5, max: 1, step: 0.01, tip: 'JPG and WebP only' }, function (v) { X.q = v; persist(); });
      xP.pre = internal({ id: '_xpre', label: 'Also save the preset (.json)', value: !!X.pre, wide: true, tip: 'Saves the settings as a .json next to the image' }, function (v) { X.pre = v; persist(); });
    }
    function setXSize(w, h) { applying = true; kit.set('_xw', w); kit.set('_xh', h); applying = false; }
    var xSel = null, xNote = null, xGo = null, xQ = null;
    function xOptions() {
      var groups = [], a = aspect(), ss = srcSize(), f = function (wh) { return wh[0] + ' × ' + wh[1]; };
      if (E.source) {
        groups.push([ss ? 'The picture (' + f(ss) + ')' : 'The picture', [['src1', 'Full resolution' + (ss ? ' (' + f(ss) + ')' : '')], ['src2', '2×' + (ss ? ' (' + f([ss[0] * 2, ss[1] * 2]) + ')' : '')],
          ['src0.5', '50%' + (ss ? ' (' + f([Math.round(ss[0] / 2), Math.round(ss[1] / 2)]) + ')' : '')], ['src0.25', '25%' + (ss ? ' (' + f([Math.round(ss[0] / 4), Math.round(ss[1] / 4)]) + ')' : '')]]]);
      }
      if (a != null || E.source) {
        groups.push([a === 1 ? 'Square' : 'Long edge (keeps the shape)', longList().map(function (n) { return ['long:' + n, f(byLong(n))]; })]);
      } else {
        groups.push(['Match the view', [1, 2, 4].map(function (m) { return ['view' + m, (m === 1 ? 'View size' : m + '× view') + ' (' + f(viewSize(m)) + ')']; })]);
        SIZE_PRESETS.forEach(function (gp) { groups.push([gp[0], gp[1].map(function (s) { return [s[0] + 'x' + s[1], f(s) + (s[2] ? ' (' + s[2] + ')' : '')]; })]); });
      }
      return groups;
    }
    function fillSel() {
      xSel.innerHTML = '';
      var oc = el('option', '', 'Custom'); oc.value = 'custom'; xSel.appendChild(oc);
      xOptions().forEach(function (gp) {
        var og = el('optgroup'); og.label = gp[0];
        gp[1].forEach(function (o) { var op = el('option', '', esc(o[1])); op.value = o[0]; og.appendChild(op); });
        xSel.appendChild(og);
      });
    }
    function xRefresh() {
      if (!xpEl) return;
      xSel.value = X.src; if (xSel.value !== X.src) xSel.value = 'custom';
      xpEl.querySelector('.sk-xsel .sk-val').textContent = xSel.options[xSel.selectedIndex].text;
      var ext = X.fmt, stamp = window.SnickerUI ? SnickerUI.stamp() : '';
      xNote.textContent = X.w + ' × ' + X.h + ' px' + (aspect() ? ' (shape kept)' : '') + '  ·  saves as “' + app + (stamp ? ' ' + stamp : '') + '.' + ext + '”';
      xGo.querySelector('span').textContent = 'Export ' + ext.toUpperCase();
      xQ.classList.toggle('sk-off', ext === 'png');
    }
    function closeXp() { if (xpEl) { xpEl.remove(); xpEl = null; } }
    function exportPanel(btn) {
      if (xpEl) { closeXp(); return; }
      closeMenu();
      if (!validSrc(X.src)) X.src = defaultSrc();
      xSync(); setXSize(X.w, X.h);
      xpEl = el('div', 'sk-xp', '<div class="sk-xp-head">' + icon('export') + '<span class="sk-pal-t">Export image</span><button class="sk-ib sk-x" type="button" title="Close (Esc)">' + icon('close') + '</button></div>');
      xpEl.querySelector('.sk-x').onclick = closeXp;
      var g = el('div', 'sk-grid'); g.style.setProperty('--cols', 2); xpEl.appendChild(g);
      g.appendChild(el('div', 'sk-grp', 'Size'));
      g.appendChild(makeCell(xP.w)); g.appendChild(makeCell(xP.h));
      var pc = el('div', 'sk-cell sk-pick sk-xsel wide sk-nostar', '<span class="sk-lab">Preset</span><span class="sk-val"></span>' + icon('chev', 'sk-chev'));
      xSel = el('select', 'sk-sel'); fillSel();
      xSel.addEventListener('change', function () {
        X.src = xSel.value;
        if (X.src !== 'custom') { xSync(); setXSize(X.w, X.h); }
        persist(); xRefresh(); xSel.blur();
      });
      pc.appendChild(xSel); g.appendChild(pc);
      g.appendChild(el('div', 'sk-grp', 'File'));
      g.appendChild(makeCell(xP.fmt));
      xQ = makeCell(xP.q); g.appendChild(xQ);
      if (opts.presetFiles !== false) g.appendChild(makeCell(xP.pre));
      xNote = el('div', 'sk-xnote'); g.appendChild(xNote);
      xGo = el('div', 'sk-cell sk-btn sk-primary wide', icon('export') + '<span>Export</span>');
      xGo.addEventListener('click', function () { kit.exportNow(); });
      g.appendChild(xGo);
      (E.extra || []).forEach(function (x) {
        var b = el('div', 'sk-cell sk-btn wide sk-nostar', icon(x.icon || 'export') + '<span>' + esc(x.label) + '</span>');
        b.addEventListener('click', function () { closeXp(); x.run(xOpts()); });
        g.appendChild(b);
      });
      document.body.appendChild(xpEl);
      var r = btn.getBoundingClientRect();
      xpEl.style.top = (r.bottom + 4) + 'px';
      xpEl.style.left = clamp(r.left, 6, innerWidth - xpEl.offsetWidth - 6) + 'px';
      xRefresh();
    }
    document.addEventListener('pointerdown', function (e) { if (xpEl && !xpEl.contains(e.target) && !e.target.closest('.sk-tb')) closeXp(); }, true);
    function xOpts() {
      if (!validSrc(X.src)) X.src = defaultSrc();
      xSync();
      var w = X.w, h = X.h, f = Math.min(1, (E.maxSize || 16384) / Math.max(w, h)); w = Math.max(1, Math.round(w * f)); h = Math.max(1, Math.round(h * f));
      var ext = X.fmt;
      return { w: w, h: h, size: Math.max(w, h), ext: ext, mime: ext === 'jpg' ? 'image/jpeg' : 'image/' + ext, quality: X.q, alsoPreset: !!X.pre };
    }
    kit.exportOptions = function () { return E ? xOpts() : null; };
    kit.exportNow = function () {
      if (!E || xBusy) return;
      var o = xOpts();
      if (E.run) { closeXp(); E.run(o); return; }
      closeXp(); xBusy = true; kit.toast('Rendering ' + o.w + ' × ' + o.h + '…');
      setTimeout(function () {
        Promise.resolve().then(function () { return E.render(o.w, o.h, o.mime, o.quality); }).then(function (blob) {
          xBusy = false;
          if (!blob) throw new Error('nothing rendered');
          var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = app + '.' + o.ext; a.click();
          setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
          if (X.pre) setTimeout(savePreset, 300);
          kit.toast('Exported ' + o.w + ' × ' + o.h + ' ' + o.ext.toUpperCase());
        }).catch(function (e) { xBusy = false; kit.toast('Export failed: ' + (e && e.message || e)); });
      }, 30);
    };

    /* ---------- search ---------- */
    var q = sbox.querySelector('.sk-q'), results = null, firstHit = null;
    // every query word must match: inside a word of the text, at the start of one, or as an abbreviation the text uses
    // ("var." matches "variation", "prob." matches "probability")
    function matches(text, words) {
      var hay = norm(String(text).toLowerCase()), toks = hay.split(/[^a-z0-9.°×]+/);
      return words.every(function (w) {
        w = norm(w);
        if (hay.indexOf(w) >= 0) return true;
        for (var i = 0; i < toks.length; i++) {
          var t = toks[i];
          if (t.length > 2 && t.charAt(t.length - 1) === '.' && w.indexOf(t.slice(0, -1)) === 0) return true;
        }
        return false;
      });
    }
    // UK and US spellings find each other
    function norm(s) { return s.replace(/colour/g, 'color').replace(/grey/g, 'gray').replace(/centre/g, 'center').replace(/metre/g, 'meter'); }
    var LEGACY_TEXT = 'label, .lab, .lbl, .name, h2, h3, h4, legend, summary, .sub, .sub2, .head, .hd, button:not([class*="sk-"]), a.button';
    function closeResults() { if (results) { results.remove(); results = null; } }
    function runSearch() {
      var s = q.value.trim().toLowerCase(); closeResults(); firstHit = null;
      if (!s) return;
      var words = s.split(/\s+/);
      var hits = order.filter(function (p) {
        return lvShown(p.id) && matches(p.def.label + ' ' + p.sec.def.title + ' ' + (p.def.keys || ''), words);
      });
      var own = function (t) { return matches(t, words) ? 0 : 1; };   // a setting whose own name matches comes before one found by its section
      hits.sort(function (a, b) { return own(a.def.label) - own(b.def.label); }); hits = hits.slice(0, 14);
      results = el('div', 'sk-results');
      if (!hits.length) results.appendChild(el('div', 'sk-none', 'No setting matches “' + esc(q.value.trim()) + '”' + (lvOn() === 'full' ? '' : ' in this setup. Full has every setting.')));
      hits.forEach(function (p) {
        var row = el('div', 'sk-rrow');
        var sb = el('button', 'sk-rsec', icon(p.sec.def.icon) + esc(p.sec.def.title)); sb.type = 'button';
        sb.title = 'Open ' + p.sec.def.title;
        sb.onclick = function () { reveal(p); };
        var g = el('div', 'sk-grid'); g.style.setProperty('--cols', 1);
        g.appendChild(makeCell(p));
        row.appendChild(sb); row.appendChild(g); results.appendChild(row);
      });
      // fields adopted from the app's own panels
      var secOf = function (cell) { for (var i = 0; i < secs.length; i++) if (secs[i].body.contains(cell)) return secs[i]; return null; };
      var aHits = adopted.filter(function (a) {
        if (!a.cell.isConnected || a.cell.hidden || !a.lab || !lvShown(a.id)) return false;
        var S = secOf(a.cell); if (!S || S.hidden) return false;
        return matches(a.lab + ' ' + S.def.title, words);
      });
      aHits.sort(function (a, b) { return own(a.lab) - own(b.lab); }); aHits = aHits.slice(0, Math.max(0, 14 - hits.length));
      if (aHits.length && results.firstChild && results.firstChild.className === 'sk-none') results.innerHTML = '';
      aHits.forEach(function (a) {
        var S = secOf(a.cell), row = el('div', 'sk-rrow');
        var sb = el('button', 'sk-rsec', icon(S.def.icon) + esc(S.def.title)); sb.type = 'button'; sb.title = 'Open ' + S.def.title;
        sb.onclick = function () { revealCell(S, a.cell); };
        var g = el('div', 'sk-grid'); g.style.setProperty('--cols', 1);
        if (a.p) g.appendChild(makeCell(a.p));
        else { var go = el('div', 'sk-cell sk-btn sk-nostar', '<span>' + esc(a.lab) + '</span>'); go.onclick = function () { revealCell(S, a.cell); }; g.appendChild(go); }
        row.appendChild(sb); row.appendChild(g); results.appendChild(row);
        if (!firstHit) firstHit = { sec: S, cell: a.cell };
      });
      // labels, headings and buttons the kit left as they were (custom pickers, lists, tables), and the sections themselves
      var room = Math.max(2, 14 - hits.length - aHits.length), seen = {};
      hits.forEach(function (p) { seen[p.def.label.toLowerCase()] = 1; }); aHits.forEach(function (a) { seen[a.lab.toLowerCase()] = 1; });
      var more = [];
      secs.forEach(function (S) {
        if (S.hidden) return;
        if (matches(S.def.title, words)) more.push({ S: S, txt: S.def.title, kind: 'section' });
        if (!S.body) return;
        S.body.querySelectorAll(LEGACY_TEXT).forEach(function (n) {
          if (n.closest('.sk-cell, .sk-lv-off')) return;
          for (var up = n; up && up !== S.body; up = up.parentElement) if (up.hidden || (up.style && up.style.display === 'none')) return;   // hidden inside the section (closed palettes don't count)
          var t = (n.getAttribute('aria-label') || n.textContent || '').replace(/\s+/g, ' ').trim();
          if (!t || t.length > 60 || seen[t.toLowerCase()]) return;
          if (!/[a-z]{2}/i.test(t) || !matches(t, words)) return;   // its own words must match (a section's name alone brings up the section)
          seen[t.toLowerCase()] = 1; more.push({ S: S, txt: t, node: n.closest('.row, .btnrow, .sk-btnrow') || n, kind: /^(BUTTON|A)$/.test(n.tagName) ? 'button' : 'label' });
        });
      });
      if (more.length && results.firstChild && results.firstChild.className === 'sk-none') results.innerHTML = '';
      more.sort(function (a, b) { return (a.kind === 'section' ? 0 : 1 + own(a.txt)) - (b.kind === 'section' ? 0 : 1 + own(b.txt)); });
      more.slice(0, room).forEach(function (m, i) {
        var row = el('div', 'sk-rrow');
        var sb = el('button', 'sk-rsec', icon(m.S.def.icon) + esc(m.S.def.title)); sb.type = 'button'; sb.title = 'Open ' + m.S.def.title;
        var go = function () { if (m.node) revealCell(m.S, m.node); else { closeResults(); q.value = ''; q.blur(); if (document.body.classList.contains('tabbed')) showTab(m.S.id); else openSection(m.S, false); } };
        sb.onclick = go;
        var g = el('div', 'sk-grid'); g.style.setProperty('--cols', 1);
        var b = el('div', 'sk-cell sk-btn sk-nostar', '<span>' + esc(m.kind === 'section' ? 'Open ' + m.txt : m.txt) + '</span>'); b.onclick = go; g.appendChild(b);
        row.appendChild(sb); row.appendChild(g);
        if (m.kind === 'section') results.insertBefore(row, results.firstChild); else results.appendChild(row);
        if (!firstHit || m.kind === 'section') firstHit = m.node ? { sec: m.S, cell: m.node } : { sec: m.S, cell: null };
      });
      document.body.appendChild(results);   // outside the top bar, which scrolls and so would clip it
      placeResults();
    }
    // the top bar scrolls sideways when the window is narrow, which would clip anything hanging below it
    function placeResults() {
      if (!results) return;
      var r = q.getBoundingClientRect(), w = Math.min(Math.max(r.width, 380 * uiScale()), innerWidth - 12);
      results.style.top = (r.bottom + 4) + 'px';
      results.style.left = Math.max(6, Math.min(r.left, innerWidth - w - 6)) + 'px';
      results.style.width = w + 'px';
    }
    addEventListener('resize', placeResults);
    top.addEventListener('scroll', placeResults);
    function revealCell(S, cell) {
      closeResults(); q.value = ''; q.blur();
      if (document.body.classList.contains('tabbed')) showTab(S.id); else openSection(S, false);
      cell.classList.remove('sk-flash'); void cell.offsetWidth; cell.classList.add('sk-flash'); if (cell.scrollIntoView) cell.scrollIntoView({ block: 'nearest' });
    }
    function reveal(p) {
      if (p && p.cell) return revealCell(p.sec, p.cell);
      closeResults(); q.value = ''; q.blur();
      if (document.body.classList.contains('tabbed')) { showTab(p.sec.id); }
      else openSection(p.sec, false);
      var c = p.sec.body.querySelector('[data-id="' + p.id + '"]');
      if (c) { c.classList.remove('sk-flash'); void c.offsetWidth; c.classList.add('sk-flash'); if (c.scrollIntoView) c.scrollIntoView({ block: 'nearest' }); }
    }
    q.addEventListener('input', runSearch);
    q.addEventListener('focus', function () { if (q.value) runSearch(); });
    q.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Escape') { q.value = ''; closeResults(); q.blur(); }
      else if (e.key === 'Enter' && firstHit) reveal(firstHit);
    });
    document.addEventListener('pointerdown', function (e) { if (results && !sbox.contains(e.target) && !results.contains(e.target)) closeResults(); }, true);

    /* ---------- help ---------- */
    var helpEl = null;
    function help() {
      if (helpEl) { helpEl.remove(); helpEl = null; return; }
      var rows = function (a) { return '<div class="sk-hg">' + a.map(function (r) { return '<b>' + r[0] + '</b><span>' + r[1] + '</span>'; }).join('') + '</div>'; };
      helpEl = el('div', 'sk-help-wrap', '<div class="sk-help"><h2>' + esc(app) + (opts.version ? ' <span class="sk-ver">v' + esc(opts.version) + '</span>' : '') + '</h2>' +
        (opts.about ? '<p>' + opts.about + '</p>' : '') +
        '<h3>Sections</h3>' + rows([
          ['Click a section', 'Opens its palette over the view. Opening another one replaces it.'],
          ['Shift+click / pin', 'Keeps a palette open beside the others.'],
          ['Drag the title', 'Moves a palette. Double-click the title to fold it.'],
          ['Arrange palettes', 'Lines up every open palette side by side along the top of the view, so none overlap.']]) +
        '<h3>Values</h3>' + rows([
          ['Drag ↔', 'Changes the value. Shift for fine, ' + (isMac ? '⌘/⌥' : 'Ctrl/Alt') + ' for coarse. The palette fades so you can see the view.'],
          ['Click', 'Type an exact value. Tab moves to the next field.'],
          ['Double-click', 'Back to the default.'],
          ['Mouse wheel', 'Nudges the value.'],
          ['☆', 'Stars the setting so it sits on the strip at the bottom of the view.']]) +
        '<h3>Keys</h3>' + rows([
          ['1 – 9', 'Open / close section 1 – 9 (Shift keeps the others open)'],
          ['/', 'Find any setting by name and change it right in the results'],
          [MOD + 'Z · ' + MOD + 'Shift+Z', 'Undo · Redo'],
          ['Tab', 'Clean view: hide all the UI around the image'],
          ['F', 'Fullscreen']].concat(opts.export ? [['E', 'Export with the last export settings']] : []).concat([
          ['Esc', 'Close the front palette, menu or this help'],
          ['?', 'This help']]).concat(opts.keys || [])) +
        '</div>');
      helpEl.addEventListener('pointerdown', function (e) { if (e.target === helpEl) { helpEl.remove(); helpEl = null; } });
      document.body.appendChild(helpEl);
    }

    /* ---------- toast ---------- */
    var toastEl = null, toastT = 0;
    kit.toast = function (msg) {
      if (!toastEl) { toastEl = el('div', 'sk-toast'); document.body.appendChild(toastEl); }
      toastEl.textContent = msg; toastEl.style.opacity = 1;
      clearTimeout(toastT); toastT = setTimeout(function () { toastEl.style.opacity = 0; }, 1800);
    };

    /* ---------- keys ---------- */
    document.addEventListener('keydown', function (e) {
      if (typing(e.target)) return;
      var mod = e.ctrlKey || e.metaKey, k = e.key;
      if (!(H && H.keys === false)) {
        if (mod && (k === 'z' || k === 'Z')) { e.preventDefault(); if (e.shiftKey) kit.redo(); else kit.undo(); return; }
        if (mod && (k === 'y' || k === 'Y')) { e.preventDefault(); kit.redo(); return; }
      }
      if (mod || e.altKey) return;
      if (k === '/' && lvShown('top.search')) { e.preventDefault(); q.focus(); return; }
      if (k === '?' && lvShown('top.help')) { help(); return; }
      if (k === 'Escape') {
        if (helpEl) { helpEl.remove(); helpEl = null; return; }
        if (lvPick) { lvPicker(false); return; }
        if (menuEl) { closeMenu(); return; }
        if (xpEl) { closeXp(); return; }
        if (document.body.classList.contains('sk-clean')) { document.body.classList.remove('sk-clean'); return; }
        var openS = secs.filter(function (S) { return st.open[S.id] && !S.hidden; }).sort(function (a, b) { return (+b.pal.style.zIndex) - (+a.pal.style.zIndex); });
        var t = openS.filter(function (S) { return !st.open[S.id].pin; })[0] || openS[0];
        if (t) closeSection(t);
        return;
      }
      if (k === 'Tab' && lvOn() !== 'simple' && (e.target === document.body || view.contains(e.target))) { e.preventDefault(); document.body.classList.toggle('sk-clean'); return; }
      if ((k === 'f' || k === 'F') && !e.shiftKey && lvShown('top.full')) { toggleFull(); return; }
      if ((k === 'e' || k === 'E') && opts.export && lvShown('top.export')) { if (lvOn() === 'simple') lvSave(); else kit.exportNow(); return; }
      var dg = /^Digit([1-9])$/.exec(e.code);
      if (dg) { var S = secs.filter(function (o) { return !o.hidden; })[+dg[1] - 1]; if (S) { e.preventDefault(); toggleSection(S, e.shiftKey); } }
    });

    /* ---------- phone splitter: view / tools ---------- */
    // One number per orientation: v = the view's size along the split axis (height in portrait,
    // width in landscape). Three snap points: tools big, middle (default), view big (tools tucked away).
    // Drag anywhere in between; the arrows step to the next snap point. Saved per app and orientation.
    var spSaved = load(SPLITKEY, null) || {};
    var spCur = null;                                    // { o: 'port'|'land', v: px }
    var LANDQ = matchMedia('(orientation: landscape)');
    function spOrient() { return LANDQ.matches ? 'land' : 'port'; }
    function spAvail(o) {
      return o === 'land' ? main.clientWidth - split.offsetWidth
                          : main.clientHeight - split.offsetHeight - tabbar.offsetHeight;
    }
    function spSnaps(o, av) {
      var mid = o === 'land' ? av - Math.min(300, Math.round(av * 0.5)) : Math.min(av - 90, Math.max(140, Math.round(innerHeight * 0.48)));
      var lo = o === 'land' ? Math.round(av * 0.4) : Math.max(90, Math.round(av * 0.22));
      return { tools: Math.min(lo, mid), mid: mid, view: av };
    }
    function spApply(v, o) {
      var av = spAvail(o), lo = o === 'land' ? Math.round(av * 0.3) : 70;
      v = Math.round(Math.max(Math.min(lo, av), Math.min(av, v)));
      spCur = { o: o, v: v };
      if (o === 'land') { main.style.gridTemplateColumns = 'minmax(0, 1fr) auto ' + (av - v) + 'px'; main.style.gridTemplateRows = ''; }
      else { main.style.gridTemplateRows = v + 'px auto auto minmax(0, 1fr)'; main.style.gridTemplateColumns = ''; }
      var sn = spSnaps(o, av);
      document.body.classList.toggle('sk-tools-off', av - v < 24);
      split.querySelector('.sk-sp-less').disabled = v <= sn.tools + 4;
      split.querySelector('.sk-sp-more').disabled = v >= sn.view - 4;
      split.setAttribute('aria-orientation', o === 'land' ? 'vertical' : 'horizontal');
    }
    function spSave(name) {
      var o = spCur.o, av = spAvail(o);
      spSaved[o] = { s: name || null, f: av > 0 ? spCur.v / av : 0.5 };
      save(SPLITKEY, spSaved);
    }
    function spRestore() {
      if (!document.body.classList.contains('tabbed')) return;
      var o = spOrient(), av = spAvail(o), sn = spSnaps(o, av), r = spSaved[o];
      spApply(r && r.s && sn[r.s] != null ? sn[r.s] : r && r.f != null ? r.f * av : sn.mid, o);
    }
    function spStep(d) {
      if (!spCur) return;
      var o = spCur.o, sn = spSnaps(o, spAvail(o)), names = ['tools', 'mid', 'view'], pick = null;
      if (d > 0) { for (var i = 0; i < 3; i++) if (sn[names[i]] > spCur.v + 4) { pick = names[i]; break; } }
      else { for (var j = 2; j >= 0; j--) if (sn[names[j]] < spCur.v - 4) { pick = names[j]; break; } }
      if (!pick) return;
      main.classList.add('sk-sp-anim');
      spApply(sn[pick], o); spSave(pick);
      setTimeout(function () { main.classList.remove('sk-sp-anim'); }, 260);
    }
    function splitRevealTools() {                        // tapping a tab while the tools are tucked away brings them back
      if (spCur && document.body.classList.contains('sk-tools-off')) { var o = spCur.o; spApply(spSnaps(o, spAvail(o)).mid, o); spSave('mid'); }
    }
    kit.split = function (name) { if (spCur) { var o = spCur.o, sn = spSnaps(o, spAvail(o)); if (sn[name] != null) { spApply(sn[name], o); spSave(name); } } };
    split.querySelectorAll('.sk-sp-btn').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); spStep(+b.dataset.d); });
    });
    (function () {
      var drag = null, lastTap = 0, raf = 0, pend = null;
      split.addEventListener('pointerdown', function (e) {
        if (e.target.closest('.sk-sp-btn') || !spCur) return;
        e.preventDefault();
        var o = spCur.o;
        drag = { id: e.pointerId, o: o, p0: o === 'land' ? e.clientX : e.clientY, v0: spCur.v, moved: false };
        split.setPointerCapture(e.pointerId); split.classList.add('sk-sp-drag');
      });
      split.addEventListener('pointermove', function (e) {
        if (!drag || e.pointerId !== drag.id) return;
        var dp = (drag.o === 'land' ? e.clientX : e.clientY) - drag.p0;
        if (Math.abs(dp) > 3) drag.moved = true;
        pend = drag.v0 + dp;
        if (!raf) raf = requestAnimationFrame(function () { raf = 0; if (drag && pend != null) spApply(pend, drag.o); });
      });
      function end(e) {
        if (!drag || e.pointerId !== drag.id) return;
        split.classList.remove('sk-sp-drag');
        var o = drag.o, moved = drag.moved; drag = null;
        if (moved) {
          var sn = spSnaps(o, spAvail(o)), name = null;
          for (var k in sn) if (Math.abs(sn[k] - spCur.v) < 18) name = k;     // land near a snap point -> snap to it
          if (name) spApply(sn[name], o);
          spSave(name);
        } else if (e.type === 'pointerup') {
          var now = Date.now();
          if (now - lastTap < 350) { lastTap = 0; kit.split('mid'); } else lastTap = now;   // double-tap the bar: back to middle
        }
      }
      split.addEventListener('pointerup', end);
      split.addEventListener('pointercancel', end);
    })();
    var spT = 0;
    addEventListener('resize', function () { clearTimeout(spT); spT = setTimeout(spRestore, 80); });
    if (LANDQ.addEventListener) LANDQ.addEventListener('change', function () { setTimeout(spRestore, 60); }); else LANDQ.addListener(function () { setTimeout(spRestore, 60); });

    /* ---------- mode switching + resize ---------- */
    var mq = matchMedia(PHONE_Q);
    function mode() {
      var phone = mq.matches;
      document.body.classList.toggle('tabbed', phone);
      if (phone && pops) Object.keys(pops).forEach(function (id) { popIn(secById[id], false, true); });
      secs.forEach(function (S) { if (!popped(S)) (phone ? S.psec : S.palBody).appendChild(S.body); });
      if (phone) { closeMenu(); showTab(loadRaw(TABKEY)); requestAnimationFrame(spRestore); }
      else {
        main.style.gridTemplateRows = ''; main.style.gridTemplateColumns = ''; document.body.classList.remove('sk-tools-off'); spCur = null;
        secs.forEach(function (S) { if (popped(S)) return; if (st.open[S.id] && !S.hidden) { S.pal.hidden = false; fit(S); var p = st.pos[S.id] || autoPos(S); place(S, p.x, p.y); } else S.pal.hidden = true; });
      }
      syncRail();
    }
    if (mq.addEventListener) mq.addEventListener('change', mode); else mq.addListener(mode);
    if (window.ResizeObserver) {
      var rT = 0;
      new ResizeObserver(function () {
        if (document.body.classList.contains('tabbed')) return;
        cancelAnimationFrame(rT);
        rT = requestAnimationFrame(function () { secs.forEach(function (S) { if (st.open[S.id] && !S.pal.hidden) { fit(S); place(S, S.pal.offsetLeft, S.pal.offsetTop); } }); });
      }).observe(stage);
    }

    /* ---------- boot ---------- */
    // drop stale state from older layouts
    for (var oid in st.open) if (!secById[oid]) delete st.open[oid];
    // nothing to undo or reset: hide those buttons (apps converted with el sections and no hooks)
    if (!order.length && !opts.state && !H) { undoB.hidden = true; redoB.hidden = true; }
    if (!order.length && !A.reset) resetB.hidden = true;
    stripReady = true; if (L) kit.setLevel(kit.level); else buildStrip(); syncFoot(); kit.commit(); mode();
    var sec0 = secs.filter(function (S) { return !S.hidden; })[0];
    if (!Object.keys(st.open).length && sec0 && !st.seen && !mq.matches) { st.seen = true; openSection(sec0, false); }
    persist();
    return kit;
  }

  window.SnickerKit = { version: VERSION, create: create, icon: icon, icons: ICONS, gradLut: gradLut, sizePresets: SIZE_PRESETS };
})();
