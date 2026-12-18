// Stereo Lab: interfaccia del tutorial. I testi passano da T(), definita in i18n.js: l'italiano e' la lingua dei sorgenti.
'use strict';

const W = 820, H = 616;
const NS = 'http://www.w3.org/2000/svg';
const C_LEFT = '#ef5a44', C_RIGHT = '#2fc2d6', C_MARK = '#ffd23f';
const SOURCE_NAME = { nominal: T('Dati di targa'), quick: T('Allineamento rapido'), chess: T('Scacchiera') };
const ALGO_NAME = { bm: T('Block matching'), sgbm: 'SGBM', gpu: T('SGM su GPU') };

const $ = (s, r) => (r || document).querySelector(s);

function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else if (v !== false && v != null) e.setAttribute(k, v);
    }
  }
  for (const k of kids.flat()) if (k != null) e.append(k);
  return e;
}
function sv(tag, attrs, text) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return e;
}
const num = (v, d = 1) => (v == null || !isFinite(v)) ? '–'
  : v.toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d });
function dist(m) {
  if (m == null || !isFinite(m)) return ['–', ''];
  return m < 1 ? [num(m * 100, 1), 'cm'] : [num(m, 2), 'm'];
}
const distText = m => dist(m).join(' ').trim();
async function post(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  return localize(await r.json());
}
async function get(path) { return localize(await (await fetch(path, { cache: 'no-store' })).json()); }

// ---------------------------------------------------------------- riquadri delle viste
class Panel {
  constructor(id) {
    const r = typeof id === 'string' ? $(id) : id;
    this.root = r;
    this.dot = $('.dot', r); this.t = $('.t', r); this.n = $('.n', r);
    this.stage = $('.stage', r); this.img = $('img', r); this.canvas = $('canvas', r);
    this.html = $('.html', r); this.svg = $('svg.ov', r); this.legend = $('.legend', r);
    this.view = null; this.onclick = null;
    this.stage.addEventListener('click', e => {
      if (!this.onclick) return;
      const b = this.stage.getBoundingClientRect();
      this.onclick((e.clientX - b.left) / b.width * W, (e.clientY - b.top) / b.height * H);
    });
  }
  caption(title, who, note) {
    this.t.textContent = title; this.n.textContent = note || ''; this.n.className = 'n';
    this.dot.className = 'dot ' + (who || 'none');
  }
  show(view, title, who, note) {
    this.canvas.hidden = true; this.html.hidden = true; this.img.hidden = false;
    if (view !== this.view) { this.view = view; this.img.src = '/stream/' + view + '?t=' + Date.now(); }
    this.caption(title, who, note);
  }
  showCanvas(title, note) {
    this.view = null; this.img.removeAttribute('src'); this.img.hidden = true; this.html.hidden = true; this.canvas.hidden = false;
    this.caption(title, null, note);
  }
  showHTML(title, note) {
    this.view = null; this.img.removeAttribute('src'); this.img.hidden = true; this.canvas.hidden = true; this.html.hidden = false;
    this.caption(title, null, note);
  }
  clear() { this.svg.replaceChildren(); }
  setClick(fn, cls) { this.onclick = fn; this.stage.className = 'stage' + (fn ? ' click' : (cls ? ' ' + cls : '')); }
  setLegend(...kids) { this.legend.replaceChildren(...kids.flat().filter(k => k != null)); }
  stop() { this.view = null; this.img.removeAttribute('src'); }      // chiude il flusso: i browser ne tengono aperti pochi per sito
  pause() { if (this.view) this.img.removeAttribute('src'); }
  resume() { if (this.view) this.img.src = '/stream/' + this.view + '?t=' + Date.now(); }
}

function mark(x, y, color, label) {
  const g = sv('g', {});
  g.append(sv('circle', { cx: x, cy: y, r: 9, fill: 'none', stroke: '#000', 'stroke-width': 4, opacity: 0.55 }));
  g.append(sv('circle', { cx: x, cy: y, r: 9, fill: 'none', stroke: color, 'stroke-width': 2 }));
  g.append(sv('circle', { cx: x, cy: y, r: 1.6, fill: color }));
  if (label) g.append(tag(x + 14, y - 10, label, color));
  return g;
}
function tag(x, y, text, color) {
  const anchor = x > W - 170 ? 'end' : 'start';
  if (anchor === 'end') x -= 28;
  return sv('text', { x, y: Math.max(18, y), fill: color || '#fff', 'font-size': 17, 'text-anchor': anchor, stroke: '#000',
    'stroke-width': 4, 'paint-order': 'stroke', 'stroke-linejoin': 'round', 'font-family': 'Segoe UI, system-ui, sans-serif' }, text);
}
function seg2(x1, y1, x2, y2, color, width, dash) {
  const a = { x1, y1, x2, y2, stroke: color, 'stroke-width': width || 2 };
  if (dash) a['stroke-dasharray'] = dash;
  return sv('line', a);
}

// ---------------------------------------------------------------- misure e controlli
const Metrics = {
  m: {},
  define(list) {
    const box = $('#metrics'); box.replaceChildren(); this.m = {};
    box.hidden = !list.length;
    for (const [id, label] of list) {
      const v = el('div', { class: 'v', text: '–' }), s = el('div', { class: 's' });
      const root = el('div', { class: 'metric' }, el('div', { class: 'l', text: label }), v, s);
      box.append(root); this.m[id] = { root, v, s };
    }
  },
  set(id, value, unit, sub, tone) {
    const m = this.m[id]; if (!m) return;
    m.v.replaceChildren(document.createTextNode(value));
    if (unit) m.v.append(el('small', { text: unit }));
    m.s.textContent = sub || '';
    m.root.className = 'metric' + (tone ? ' ' + tone : '');
  },
};

function slider(label, o) {
  const out = el('output');
  const inp = el('input', { type: 'range', min: o.min, max: o.max, step: o.step, value: o.value });
  const show = () => { out.textContent = o.fmt ? o.fmt(+inp.value) : inp.value; };
  inp.addEventListener('input', () => { show(); o.oninput(+inp.value); });
  show();
  const row = el('div', { class: 'row' }, el('label', { text: label }), inp, out);
  row.input = inp; row.refresh = show;
  return row;
}
function seg(options, value, onchange) {
  const box = el('div', { class: 'seg' });
  const set = v => { for (const b of box.children) b.classList.toggle('on', b.dataset.v === String(v)); };
  for (const [v, label] of options) {
    box.append(el('button', { 'data-v': v, text: label, onclick: () => { set(v); onchange(v); } }));
  }
  set(value); box.set = set;
  return box;
}
function check(label, value, onchange) {
  const i = el('input', { type: 'checkbox' }); i.checked = !!value;
  i.addEventListener('change', () => onchange(i.checked));
  const l = el('label', { class: 'check' }, i, label); l.input = i;
  return l;
}
let _pend = {}, _pendT = null;
function sendParams(p) {
  Object.assign(_pend, p);
  clearTimeout(_pendT);
  _pendT = setTimeout(() => { const b = _pend; _pend = {}; post('/api/params', b); }, 120);
}

// ---------------------------------------------------------------- stato generale
const A = new Panel('#va'), B = new Panel('#vb');
let ST = null, CUR = null, ES = null, VIEW3D = null, VIEWTOP = null;
let flash = null;

function say(text, kind, seconds) { flash = { text, kind: kind || 'info', until: Date.now() + (seconds || 8) * 1000 }; renderNotice(); }

// Allineamento rapido: lo stato si vede in alto (avviso che resta visibile anche scorrendo) e nel capitolo 2.
const Quick = { busy: false, text: '', kind: '', id: null, timer: null };
function quickUI() {
  const b = $('#quickbtn');
  b.disabled = Quick.busy; b.textContent = Quick.busy ? T('Allineamento in corso') : T('Allineamento rapido');
  if (CUR && CUR.beh.quickUI) CUR.beh.quickUI();
}
function quickDone(text, kind) {
  clearTimeout(Quick.timer);
  Object.assign(Quick, { busy: false, id: null, text, kind });
  quickUI(); say(text, kind, 18);
}
async function runQuick() {
  if (Quick.busy) return;
  Object.assign(Quick, { busy: true, id: null, kind: 'info', text: T('Allineamento in corso: cerco i dettagli comuni alle due immagini. Tieni ferma la camera.') });
  quickUI(); say(Quick.text, 'info', 25);
  Quick.timer = setTimeout(() => { if (Quick.busy) quickDone(T('Nessuna risposta entro 20 secondi. Controlla in alto a sinistra che le camere siano attive e riprova.'), 'err'); }, 20000);
  try { Quick.id = (await post('/api/quick')).id; } catch (e) { quickDone(T('Il server non risponde: allineamento non avviato.'), 'err'); }
}

function renderTop(st) {
  const chips = $('#chips'), cam = st.cam || {};
  const items = [];
  if (cam.ok) {
    items.push(el('span', { class: 'chip' }, el('span', { class: 'led' }), T('Camere attive')));
    items.push(el('span', { class: 'chip', text: T('{0} × {1} pixel', W, H) }));
    items.push(el('span', { class: 'chip' }, el('b', { text: num(cam.fps, 1) }), T(' immagini al secondo')));
    if (cam.dt != null) {
      items.push(el('span', { class: 'chip', title: T('Tempo tra lo scatto della camera sinistra e quello della destra. I due sensori non hanno un segnale di sincronismo comune.') },
        T('ritardo tra i due scatti '), el('b', { text: num(cam.dt, 1) + ' ms' })));
    }
  } else {
    items.push(el('span', { class: 'chip bad' }, el('span', { class: 'led' }), cam.msg || T('Camere non attive')));
  }
  chips.replaceChildren(...items);

  const sel = $('#calibsel'), c = st.calib || {};
  if (document.activeElement !== sel) {
    const avail = c.available || ['nominal'];
    if (sel.options.length !== 3) {
      sel.replaceChildren(...['nominal', 'quick', 'chess'].map(s => el('option', { value: s, text: SOURCE_NAME[s] })));
    }
    for (const o of sel.options) o.disabled = !avail.includes(o.value);
    sel.value = c.source;
  }
  if (Quick.busy && Quick.id != null && st.quick && st.quick.id === Quick.id && !st.quick.running) {
    if (st.quick.error) quickDone(st.quick.error, 'err');
    else {
      quickDone(T('Allineamento rapido riuscito alle {0}: errore verticale residuo {1} px su {2} punti. ', (c.date || '').slice(11), num(c.resid_px, 2), c.n_inliers) +
        T('Corretti uno spostamento verticale del centro ottico di {0} px e un\'inclinazione di {1}° tra le due camere. ', num(Math.abs(c.dcy_px), 0), num(Math.abs(c.pitch_deg), 2)) +
        T('Le distanze restano indicative: per renderle affidabili usa la taratura con una distanza nota (capitolo 5) o la scacchiera.'), 'ok');
    }
  }
}

function renderNotice() {
  const n = $('#notice');
  if (flash && Date.now() < flash.until) {
    const key = 'flash:' + flash.text;
    if (n.dataset.mode !== key) {
      n.replaceChildren(document.createTextNode(flash.text));
      n.dataset.mode = key; n.className = flash.kind === 'info' ? '' : flash.kind;
    }
    n.hidden = false;
    return;
  }
  flash = null;
  if (CUR && ST && ST.calib && CUR.ch.needsCalib && ST.calib.source === 'nominal') {
    if (n.dataset.mode !== 'warn') {
      n.replaceChildren(document.createTextNode(T('Le due camere non sono ancora allineate: con i soli dati di targa questo capitolo mostra risultati sbagliati. ')),
        el('button', { text: T('Esegui l\'allineamento rapido'), onclick: runQuick }));
      n.dataset.mode = 'warn'; n.className = '';
    }
    n.hidden = false;
  } else {
    n.hidden = true; n.dataset.mode = '';
  }
}

function renderNav() {
  const ol = $('#chapters');
  ol.replaceChildren(...CHAPTERS.map((ch, i) => el('li', { class: (CUR && CUR.i === i ? 'on ' : '') + (ch.id === 'demo' ? 'demo' : ''), onclick: () => go(i) },
    el('span', { class: 'num', text: ch.id === 'demo' ? '▸' : String(i + 1) }),
    el('span', { class: 'ttl' }, ch.title, ch.tag ? el('span', { class: 'tag', text: ch.tag }) : null))));
}

function renderLesson(ch, i) {
  const a = $('#lesson');
  if (ch.id === 'demo') { a.replaceChildren(); return; }
  const kids = [el('h1', null, el('span', { class: 'num', text: String(i + 1) }), ch.title), el('p', { class: 'brief', text: ch.brief })];
  if (ch.formula) {
    for (const f of [].concat(ch.formula)) kids.push(el('div', { class: 'formula', text: f }));
    if (ch.formulaNote) kids.push(el('p', { text: ch.formulaNote }));
  }
  if (ch.soon) {
    kids.push(el('div', { class: 'soonbox' }, el('p', { text: T('Questo capitolo arriva con l\'iterazione {0}.', ch.soon) }), el('p', { text: ch.plan })));
  } else {
    kids.push(el('h2', { text: T('Come funziona') }), ...ch.how.map(t => el('p', { text: t })));
    kids.push(el('h2', { text: T('Esperimento sul campo') }), el('ol', null, ch.steps.map(t => el('li', { text: t }))));
  }
  a.replaceChildren(...kids);
}

// Funzioni accese sul server (riconoscimento oggetti, prossimita', piano, cause, rete). Parte una richiesta
// alla volta e vale sempre l'ultima scelta; se il server le ha spente (standby), vengono riaccese.
const Feat = { want: [], busy: false, sent: 0 };
function setFeatures(list) { Feat.want = [...(list || [])].sort(); pushFeatures(); }
function pushFeatures() {
  if (Feat.busy) return;
  const mine = Feat.want.join();
  Feat.busy = true; Feat.sent = Date.now();
  post('/api/features', { set: Feat.want }).catch(() => {}).finally(() => { Feat.busy = false; if (Feat.want.join() !== mine) pushFeatures(); });
}
function checkFeatures(st) {
  if (!st.features || Feat.busy || Date.now() - Feat.sent < 1500) return;
  if (st.features.join() !== Feat.want.join()) pushFeatures();
}

function go(i) {
  if (CUR && CUR.beh.leave) CUR.beh.leave();
  A.clear(); B.clear(); A.setLegend(); B.setLegend(); A.setClick(null); B.setClick(null);
  A.html.replaceChildren(); B.html.replaceChildren();
  if (CHAPTERS[i].id === 'demo') { A.stop(); B.stop(); }
  $('#controls').replaceChildren(); Metrics.define([]);
  const ch = CHAPTERS[i];
  const beh = Object.create(BEH[ch.id] || BEH.soon);
  CUR = { i, ch, beh };
  const demo = ch.id === 'demo';
  $('#views').hidden = demo; $('#lesson').hidden = demo; $('#demo').hidden = !demo;
  if (!demo) document.body.classList.remove('present');
  setFeatures(beh.features);
  renderLesson(ch, i); renderNav(); renderNotice();
  if (ch.id !== 'calibrazione' && ch.id !== 'demo' && ST && ST.exposure && ST.exposure.mode !== 'auto') post('/api/exposure', { mode: 'auto' });
  window.scrollTo(0, 0);
  beh.enter(ch);
  if (ST) beh.update(ST);
  history.replaceState(null, '', '#' + ch.id);
}

function onStatus(st) {
  const first = !ST;
  ST = st;
  if (!st.calib) return;
  renderTop(st);
  if (first || !CUR) {
    const id = location.hash.slice(1);
    go(Math.max(0, CHAPTERS.findIndex(c => c.id === id)));
  } else {
    CUR.beh.update(st);
  }
  checkFeatures(st);
  renderNotice();
}

function connect() {
  ES = new EventSource('/events');
  ES.onmessage = e => onStatus(localize(JSON.parse(e.data)));
}

// ---------------------------------------------------------------- capitoli
const BEH = {};

BEH.soon = {
  enter() {
    A.show('rect_left', T('Sinistra rettificata'), 'left'); B.show('depth', T('Mappa di profondità'), null);
    $('#controls').append(el('div', { class: 'msg', text: T('I controlli di questo capitolo arrivano con la prossima iterazione.') }));
  },
  update() {},
};

BEH.occhi = {
  enter() {
    this.mode = 'side'; this.l = null; this.r = null;
    Metrics.define([['base', T('Baseline')], ['fov', T('Campo visivo orizzontale')], ['dt', T('Ritardo tra i due scatti')],
      ['dx', T('Spostamento orizzontale')], ['dy', T('Differenza verticale')], ['z', T('Distanza stimata a mano')]]);
    this.seg = seg([['side', T('Affiancate')], ['alt', T('Alterna e anaglifo')]], 'side', v => { this.mode = v; this.apply(); });
    $('#controls').append(el('div', { class: 'btns' }, this.seg,
      el('button', { text: T('Cancella i due clic'), onclick: () => { this.l = this.r = null; this.draw(); } })));
    this.apply();
  },
  apply() {
    if (this.mode === 'side') {
      A.show('raw_left', T('Camera sinistra'), 'left'); B.show('raw_right', T('Camera destra'), 'right');
      A.setClick((x, y) => { this.l = { x, y }; this.r = null; this.draw(); });
      B.setClick((x, y) => { this.r = { x, y }; this.draw(); });
      A.setLegend(T('Fai clic su un dettaglio in questa immagine.')); B.setLegend(T('Poi fai clic sullo stesso dettaglio in questa.'));
    } else {
      A.show('blink_raw', T('Sinistra e destra alternate'), null);
      B.show('anaglyph_raw', T('Anaglifo: rosso dalla sinistra, ciano dalla destra'), null);
      A.setClick(null); B.setClick(null);
      A.setLegend(T('Gli oggetti vicini saltano di più.'));
      B.setLegend(T('Con occhiali rosso-ciano la scena appare in rilievo. Senza occhiali, i bordi colorati mostrano la parallasse.'));
    }
    this.draw();
  },
  draw() {
    A.clear(); B.clear();
    if (this.mode === 'side') {
      if (this.l) {
        A.svg.append(mark(this.l.x, this.l.y, C_LEFT));
        B.svg.append(sv('circle', { cx: this.l.x, cy: this.l.y, r: 9, fill: 'none', stroke: C_LEFT, 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }));
      }
      if (this.r) {
        if (this.l) B.svg.append(seg2(this.l.x, this.l.y, this.r.x, this.r.y, C_MARK, 2));
        B.svg.append(mark(this.r.x, this.r.y, C_RIGHT));
      }
    }
    this.calc();
  },
  calc() {
    if (this.mode === 'side' && this.l && this.r && ST && ST.calib) {
      const dx = this.l.x - this.r.x, dy = this.l.y - this.r.y;
      Metrics.set('dx', num(dx, 1), 'px', T('posizione a sinistra meno posizione a destra'));
      Metrics.set('dy', num(dy, 1), 'px', Math.abs(dy) > 3 ? T('camere disallineate in verticale') : T('allineamento verticale buono'),
        Math.abs(dy) > 3 ? 'poor' : 'good');
      if (dx > 0.5) {
        const z = ST.calib.f_raw * ST.calib.B_mm / 1000 / dx;
        const [v, u] = dist(z);
        Metrics.set('z', v, u, T('focale × baseline / spostamento'));
      } else {
        Metrics.set('z', '–', '', T('lo spostamento deve essere positivo'));
      }
    } else {
      Metrics.set('dx', '–', '', T('due clic sullo stesso dettaglio'));
      Metrics.set('dy', '–'); Metrics.set('z', '–');
    }
  },
  update(st) {
    const c = st.calib, cam = st.cam || {};
    Metrics.set('base', num(c.B_mm, 1), 'mm', c.source === 'chess' ? T('misurata con la scacchiera') : T('dato di targa'));
    Metrics.set('fov', num(c.hfov, 1), '°', c.source === 'chess' ? T('misurato con la scacchiera') : T('dai dati di targa'));
    if (cam.dt != null) Metrics.set('dt', num(cam.dt, 1), 'ms', T('cambia a ogni accensione, da 0 a 17 ms'));
  },
};

BEH.calibrazione = {
  enter() {
    A.show('calib_left', T('Sinistra: scacchiera rilevata e copertura'), 'left');
    B.show('calib_right', T('Destra: scacchiera rilevata e copertura'), 'right');
    A.setLegend(T('Verde: zone dove hai già raccolto punti. Linee chiare: posizioni già raccolte.'));
    Metrics.define([['n', T('Viste raccolte')], ['cov', T('Copertura dell\'immagine')], ['sat', T('Zone bruciate')], ['exp', T('Esposizione')],
      ['rms', T('Errore di riproiezione')], ['base', T('Baseline misurata')]]);
    this.expSeg = seg([['auto', T('Automatica')], ['highlights', T('Alte luci protette')]], (ST && ST.exposure && ST.exposure.mode) || 'auto',
      v => post('/api/exposure', { mode: v }));
    const ch = (ST && ST.chess) || { cols: 9, rows: 6, square_mm: 25 };
    this.cols = el('input', { type: 'number', min: 3, max: 20, value: ch.cols });
    this.rows = el('input', { type: 'number', min: 3, max: 20, value: ch.rows });
    this.sq = el('input', { type: 'number', min: 1, max: 500, step: 0.1, value: ch.square_mm });
    this.link = el('a', { target: '_blank', rel: 'noopener', text: T('Apri la scacchiera, a schermo o da stampare') });
    const changed = () => { this.href(); post('/api/chess', this.board()).then(r => this.note(r.error, 'err')); };
    for (const i of [this.cols, this.rows, this.sq]) i.addEventListener('change', changed);
    this.href();
    this.bStart = el('button', { class: 'primary', text: T('Avvia raccolta'), onclick: () => this.act(ST.chess.running ? 'stop' : 'start') });
    this.bUndo = el('button', { text: T('Annulla ultima'), onclick: () => this.act('undo') });
    this.bReset = el('button', { text: T('Azzera'), onclick: () => this.act('reset') });
    this.bCalc = el('button', { text: T('Calcola calibrazione'), onclick: () => this.act('compute') });
    this.msg = el('div', { class: 'msg' });
    this.res = el('div');
    $('#controls').append(
      el('div', { class: 'btns' }, this.bStart, this.bUndo, this.bReset, this.bCalc),
      this.msg,
      el('div', { class: 'row wide' }, el('label', { text: T('Esposizione') }), el('div', { class: 'btns' }, this.expSeg)),
      el('div', { class: 'hint', text: T('Scacchiera su uno schermo: scegli «Alte luci protette». In automatico lo schermo risulta bruciato e gli angoli spariscono. Scacchiera su carta: lascia «Automatica».') }),
      el('div', { class: 'row wide' }, el('label', { text: T('Angoli interni') }),
        el('div', { class: 'btns' }, this.cols, '×', this.rows, el('span', { class: 'hint', text: T('10 × 7 quadrati: 9 × 6 angoli') }))),
      el('div', { class: 'row wide' }, el('label', { text: T('Lato del quadrato') }), el('div', { class: 'btns' }, this.sq, 'mm')),
      el('div', null, this.link),
      this.res,
      el('div', { class: 'box' }, el('h3', { text: T('Senza scacchiera') }),
        el('p', { text: T('L\'allineamento rapido usa i dettagli della scena. Inquadra oggetti con trama a distanze diverse e tieni ferma la camera.') }),
        el('div', { class: 'btns' }, this.bQuick = el('button', { text: T('Esegui l\'allineamento rapido'), onclick: runQuick })),
        this.qmsg = el('div', { class: 'msg' })));
    this.quickUI();
  },
  quickUI() {
    this.bQuick.disabled = Quick.busy;
    this.bQuick.textContent = Quick.busy ? T('Allineamento in corso') : T('Esegui l\'allineamento rapido');
    this.qmsg.textContent = Quick.text;
    this.qmsg.className = 'msg ' + (Quick.kind === 'ok' ? 'okk' : (Quick.kind === 'err' ? 'err' : ''));
  },
  board() { return { cols: +this.cols.value, rows: +this.rows.value, square_mm: +this.sq.value }; },
  href() { const b = this.board(); this.link.href = `/target?cols=${b.cols}&rows=${b.rows}&lang=${LANG}`; },
  note(text, kind) { if (text) { this.msg.textContent = text; this.msg.className = 'msg ' + (kind || ''); this.hold = Date.now() + 6000; } },
  act(action) { post('/api/chess', Object.assign({ action }, this.board())).then(r => this.note(r.error, 'err')); },
  update(st) {
    const ch = st.chess, c = st.calib;
    this.bStart.textContent = ch.running ? T('Ferma raccolta') : T('Avvia raccolta');
    this.bCalc.disabled = ch.computing || ch.count < ch.min_views;
    this.bUndo.disabled = this.bReset.disabled = !ch.count;
    Metrics.set('n', String(ch.count), T('di ') + ch.target, ch.count < ch.min_views ? T('minimo {0} per il calcolo', ch.min_views) : T('pronte per il calcolo'));
    Metrics.set('cov', num(ch.coverage * 100, 0), '%', T('media delle due camere'));
    const ex = st.exposure || { mode: 'auto', sat: 0 };
    const burnt = ex.sat > 0.02;
    Metrics.set('sat', num(ex.sat * 100, 1), '%', burnt ? T('troppo: la scacchiera lì dentro sparisce') : T('pixel bianchi saturi'), burnt ? 'poor' : '');
    if (ex.mode === 'highlights' && ex.t_ms != null) Metrics.set('exp', num(ex.t_ms, 1), 'ms', T('guadagno {0}, uguale per le due camere', num(ex.gain, 1)));
    else Metrics.set('exp', 'auto', '', T('decide ogni camera per conto proprio'));
    this.expSeg.set(ex.mode);
    [A, B].forEach((p, i) => {
      p.n.textContent = ch.found[i] ? T('scacchiera trovata') : T('scacchiera non trovata');
      p.n.className = 'n ' + (ch.found[i] ? 'good' : 'bad');
    });
    const seen = T('Scacchiera {0} a sinistra, {1} a destra.', ch.found[0] ? T('trovata') : T('non trovata'), ch.found[1] ? T('trovata') : T('non trovata'));
    const tips = (ch.found[0] && ch.found[1]) ? ''
      : (burnt && ex.mode === 'auto' ? T(' Parte dell\'immagine è bruciata: se la scacchiera è su uno schermo scegli «Alte luci protette».')
        : T(' Deve essere intera, con il bordo bianco, in entrambe le immagini; tienila a 40–80 cm e controlla il numero di angoli interni.'));
    if (!(this.hold > Date.now())) {
      let m = ch.msg || '', k = '';
      if (ch.computing) m = T('Calcolo in corso: alcuni secondi.');
      else if (ch.error) { m = ch.error; k = 'err'; }
      else if (!ch.running) m = seen + tips + T(' Premi «Avvia raccolta» quando la vedi trovata in entrambe.');
      else if (!(ch.found[0] && ch.found[1])) m = seen + tips;
      this.msg.textContent = m; this.msg.className = 'msg ' + k;
    }
    const r = ch.result || (c.source === 'chess' ? c : null);
    if (r && r.rms != null) {
      const tone = r.rms < 0.5 ? 'good' : (r.rms < 1 ? '' : 'poor');
      Metrics.set('rms', num(r.rms, 2), 'px', r.rms < 0.5 ? T('buono') : (r.rms < 1 ? T('accettabile') : T('da ripetere')), tone);
      const off = Math.abs(r.baseline_mm - 60);
      Metrics.set('base', num(r.baseline_mm, 1), 'mm', off < 2 ? T('coerente con i 60 mm di targa') : T('lontana dai 60 mm di targa: controlla il lato del quadrato'), off < 2 ? 'good' : 'poor');
      const row = (a, b) => el('tr', null, el('td', { text: a }), el('td', { text: b }));
      this.res.replaceChildren(el('table', { class: 'res' },
        row(T('Errore camera sinistra, camera destra'), `${num(r.rms_left, 2)} px, ${num(r.rms_right, 2)} px`),
        row(T('Focale sinistra, destra (targa: 580 px)'), `${num(r.f_left, 1)} px, ${num(r.f_right, 1)} px`),
        row(T('Distorsione radiale k1 sinistra, destra'), `${num(r.k1_left, 3)}, ${num(r.k1_right, 3)}`),
        row(T('Viste usate, viste scartate'), `${r.n_views}, ${r.n_dropped}`),
        row(T('Data'), r.date || '')));
    } else {
      Metrics.set('rms', '–', '', T('dopo il calcolo')); Metrics.set('base', '–', '', T('dopo il calcolo'));
      this.res.replaceChildren();
    }
  },
  leave() {
    if (ST && ST.chess && ST.chess.running) post('/api/chess', { action: 'stop' });
    if (ST && ST.exposure && ST.exposure.mode !== 'auto') post('/api/exposure', { mode: 'auto' });
  },
};

BEH.rettifica = {
  enter() {
    this.mode = 'before'; this.lines = true; this.pt = null; this.epi = null; this.src = null;
    Metrics.define([['before', T('Errore verticale prima')], ['after', T('Errore verticale dopo')],
      ['area', T('Area utile dopo la rettifica')], ['rot', T('Rotazione tra le due camere')]]);
    this.msg = el('div', { class: 'msg' });
    $('#controls').append(
      el('div', { class: 'btns' }, seg([['before', T('Prima')], ['after', T('Dopo')]], 'before', v => { this.mode = v; this.apply(); }),
        check(T('Righe guida'), true, v => { this.lines = v; this.draw(); })),
      el('div', { class: 'btns' }, el('button', { text: T('Misura l\'allineamento'), onclick: () => this.measure() })),
      this.msg);
    this.apply();
  },
  apply() {
    const raw = this.mode === 'before';
    A.show(raw ? 'raw_left' : 'rect_left', raw ? T('Sinistra, immagine originale') : T('Sinistra rettificata'), 'left');
    B.show(raw ? 'raw_right' : 'rect_right', raw ? T('Destra, immagine originale') : T('Destra rettificata'), 'right');
    A.setClick((x, y) => this.pick(x, y));
    A.setLegend(T('Fai clic su un dettaglio.')); B.setLegend(T('Giallo: linea epipolare del punto scelto, con le tacche di distanza.'));
    this.pt = null; this.epi = null;
    this.draw();
  },
  pick(x, y) {
    this.pt = { x, y }; this.epi = null; this.draw();
    get(`/api/epiline?x=${x.toFixed(1)}&y=${y.toFixed(1)}&raw=${this.mode === 'before' ? 1 : 0}`).then(e => { this.epi = e; this.draw(); });
  },
  draw() {
    A.clear(); B.clear();
    if (this.lines) {
      for (const p of [A, B]) for (let y = 56; y < H; y += 56) p.svg.append(sv('line', { x1: 0, y1: y, x2: W, y2: y, stroke: '#fff', 'stroke-width': 1, opacity: 0.38 }));
    }
    if (this.pt) {
      A.svg.append(mark(this.pt.x, this.pt.y, C_MARK));
      B.svg.append(sv('circle', { cx: this.pt.x, cy: this.pt.y, r: 9, fill: 'none', stroke: C_LEFT, 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }));
    }
    if (this.epi && this.epi.points) {
      const ok = p => Math.abs(p[0]) < 5000 && Math.abs(p[1]) < 5000;
      const pts = this.epi.points.filter(ok);
      if (ok(this.epi.inf)) pts.push(this.epi.inf);
      B.svg.append(sv('polyline', { points: pts.map(p => p.join(',')).join(' '), fill: 'none', stroke: C_MARK, 'stroke-width': 2 }));
      let lastX = -1e9;       // le tacche lontane si addensano verso l'infinito: si scrive solo dove c'e' posto
      for (const t of this.epi.ticks) {
        if (t.x < -20 || t.x > W + 20) continue;
        B.svg.append(sv('circle', { cx: t.x, cy: t.y, r: 4, fill: C_MARK, stroke: '#000', 'stroke-width': 1 }));
        if (Math.abs(t.x - lastX) >= 52) {
          B.svg.append(tag(t.x - 16, t.y - 10, num(t.z, t.z < 1 ? 1 : 0) + ' m', C_MARK));
          lastX = t.x;
        }
      }
      if (ok(this.epi.inf)) {
        B.svg.append(sv('circle', { cx: this.epi.inf[0], cy: this.epi.inf[1], r: 4, fill: '#fff', stroke: '#000', 'stroke-width': 1 }));
        B.svg.append(tag(this.epi.inf[0] + 8, this.epi.inf[1] + 24, T('infinito'), '#fff'));
      }
    }
  },
  measure() {
    this.msg.textContent = T('Misura in corso: cerco i dettagli comuni alle due immagini.'); this.msg.className = 'msg';
    get('/api/residual').then(r => {
      if (r.error || !r.before) { this.msg.textContent = T('Misura non riuscita: nessuna immagine.'); return; }
      const show = (id, d) => {
        if (d.dy == null) { Metrics.set(id, '–', '', T('pochi dettagli in comune')); return; }
        Metrics.set(id, num(d.dy, 1), 'px', T('{0} dettagli in comune', d.n), d.dy < 1 ? 'good' : (d.dy > 3 ? 'poor' : ''));
      };
      show('before', r.before); show('after', r.after);
      this.msg.textContent = T('Misura eseguita con la calibrazione «{0}».', SOURCE_NAME[r.source]);
    });
  },
  update(st) {
    const c = st.calib;
    Metrics.set('area', num(c.valid_area * 100, 0), '%', T('il resto esce dai bordi'));
    Metrics.set('rot', num(c.rot_deg, 2), '°', c.source === 'nominal' ? T('ignota: i dati di targa la assumono nulla') : T('corretta dalla rettifica'));
    if (this.src !== c.source) {
      this.src = c.source; this.measure();
      if (this.pt) this.pick(this.pt.x, this.pt.y);
    }
  },
};

BEH.disparita = {
  enter() {
    const p = Object.assign({ algo: 'sgbm', num_disp: 96, block: 5, uniq: 10, speckle: true, half: false, conf: 50 }, ST && ST.matcher);
    this.algo = p.algo;
    A.show('rect_left', T('Sinistra rettificata'), 'left'); B.show('disparity', T('Mappa di disparità'), null);
    const pick = (x, y) => post('/api/probes', { points: [[x, y]] });
    A.setClick(pick); B.setClick(pick);
    A.setLegend(T('Fai clic per leggere la disparità in un punto.'));
    this.legMax = el('span');
    B.setLegend(el('span', { text: T('0 px, lontano') }), el('span', { class: 'bar turbo' }), this.legMax);
    Metrics.define([['ms', T('Tempo di calcolo')], ['valid', T('Pixel con una misura')], ['zmin', T('Distanza minima misurabile')], ['d', T('Disparità nel punto scelto')]]);
    this.rBlock = slider(T('Finestra'), { min: 3, max: 31, step: 2, value: p.block, fmt: v => v + ' px', oninput: v => sendParams({ block: v }) });
    this.rUniq = slider(T('Filtro di unicità'), { min: 0, max: 30, step: 1, value: p.uniq, fmt: v => v + ' %', oninput: v => sendParams({ uniq: v }) });
    this.rConf = slider(T('Soglia di confidenza'), { min: 0, max: 95, step: 5, value: p.conf, fmt: v => v + ' %', oninput: v => sendParams({ conf: v }) });
    this.cSpeck = check(T('Filtro delle macchie isolate'), p.speckle, v => sendParams({ speckle: v }));
    this.cHalf = check(T('Calcolo a mezza risoluzione'), p.half, v => sendParams({ half: v }));
    this.msg = el('div', { class: 'msg' });
    $('#controls').append(
      el('div', { class: 'btns' }, seg([['bm', T('Block matching')], ['sgbm', 'SGBM'], ['gpu', T('SGM su GPU')]], p.algo, v => {
        const prev = +this.rBlock.input.value;
        this.algo = v;
        this.layout();                                   // prima i limiti del cursore per il nuovo algoritmo
        let b = +this.rBlock.input.value;
        if (v === 'bm' && prev < 9) b = 15;              // il block matching ha bisogno di riquadri grandi
        if (v === 'sgbm' && prev > 11) b = 5;            // da una finestra da block matching si torna a quella tipica di SGBM
        this.rBlock.input.value = b; this.rBlock.refresh();
        sendParams(v === 'gpu' ? { algo: v } : { algo: v, block: b });      // la finestra parte sempre insieme all'algoritmo
      })),
      slider(T('Disparità massima'), { min: 32, max: 256, step: 16, value: p.num_disp, fmt: v => v + ' px', oninput: v => sendParams({ num_disp: v }) }),
      this.rBlock, this.rUniq, this.rConf, this.cSpeck, this.cHalf, this.msg);
    this.layout();
    // il cursore mostra sempre il valore in uso: se quello del server e' fuori dai limiti, vale quello mostrato
    if (p.algo !== 'gpu' && +this.rBlock.input.value !== p.block) sendParams({ block: +this.rBlock.input.value });
  },
  layout() {
    const gpu = this.algo === 'gpu';
    this.rBlock.hidden = gpu; this.cSpeck.hidden = gpu; this.cHalf.hidden = gpu; this.rConf.hidden = !gpu;
    this.rBlock.input.max = this.algo === 'sgbm' ? 15 : 31;
    this.rBlock.input.min = this.algo === 'bm' ? 5 : 3;
    this.rBlock.refresh();
  },
  update(st) {
    const m = st.matcher;
    this.legMax.textContent = T('{0} px, vicino', m.num_disp);
    if (m.ms != null) {
      Metrics.set('ms', num(m.ms, 0), 'ms', ALGO_NAME[m.used] || '');
      Metrics.set('valid', num(m.valid * 100, 0), '%', T('il resto è scartato come inaffidabile'));
    }
    Metrics.set('zmin', ...dist(m.zmin_meas), T('più vicino di così l\'oggetto sparisce'));
    this.msg.textContent = (m.algo === 'gpu' && m.gpu_ok === false) ? T('GPU non disponibile: calcolo eseguito con SGBM.') : '';
    A.clear(); B.clear();
    const p = st.probes && st.probes[0];
    if (p) {
      const label = p.ok ? `d = ${num(p.disp_avg, 1)} px` : T('nessuna misura');
      A.svg.append(mark(p.x, p.y, C_MARK, label)); B.svg.append(mark(p.x, p.y, '#fff'));
      if (p.ok) Metrics.set('d', num(p.disp_avg, 1), 'px', T('corrisponde a {0} di profondità', distText(p.z_avg)));
      else Metrics.set('d', '–', '', T('nessuna corrispondenza affidabile in questo punto'));
    } else {
      Metrics.set('d', '–', '', T('fai clic su un punto'));
    }
  },
  leave() { post('/api/probes', { points: [] }); },
};

BEH.distanza = {
  enter() {
    this.pts = [];
    A.show('rect_left', T('Sinistra rettificata: fai clic per misurare'), 'left'); B.show('depth', T('Mappa di profondità'), null);
    const pick = (x, y) => {
      if (this.pts.length >= 2) this.pts = [];
      this.pts.push([x, y]);
      post('/api/probes', { points: this.pts });
    };
    A.setClick(pick); B.setClick(pick);
    A.setLegend(T('Un clic: distanza di un punto. Due clic: lunghezza tra due punti. Il terzo clic ricomincia.'));
    this.legA = el('span'); this.legB = el('span');
    B.setLegend(this.legA, el('span', { class: 'bar turbo rev' }), this.legB);
    Metrics.define([['r1', T('Distanza del punto 1')], ['s1', T('Incertezza teorica')], ['n1', T('Rumore misurato')], ['d1', T('Disparità')],
      ['r2', T('Distanza del punto 2')], ['len', T('Lunghezza tra i due punti')]]);
    const r = (ST && ST.range) || { zmin: 0.3, zmax: 5 };
    this.msg = el('div', { class: 'msg' });
    this.known = el('input', { type: 'number', min: 0.2, max: 30, step: 0.01, placeholder: T('1,50') });
    this.tmsg = el('div', { class: 'msg' });
    const tare = body => post('/api/tare', body).then(a => {
      this.tmsg.textContent = a.error || (body.reset ? T('Taratura annullata.') : T('Taratura eseguita: ora il punto 1 dista quanto hai misurato.'));
      this.tmsg.className = 'msg ' + (a.error ? 'err' : 'okk');
    });
    this.tbox = el('div', { class: 'box' }, el('h3', { text: T('Taratura con una distanza nota') }),
      el('p', { text: T('L\'allineamento rapido lascia ignota la convergenza tra le due camere, che sposta tutte le disparità di una quantità costante. Una sola distanza misurata con il metro basta a determinarla. Fai clic su un punto con trama, misura la sua distanza dalla camera sinistra e inseriscila qui.') }),
      el('div', { class: 'btns' }, this.known, 'm',
        el('button', { text: T('Tara sul punto 1'), onclick: () => tare({ range_m: +String(this.known.value).replace(',', '.') }) }),
        el('button', { text: T('Annulla la taratura'), onclick: () => tare({ reset: true }) })),
      this.tmsg);
    $('#controls').append(
      el('div', { class: 'btns' }, el('button', { text: T('Cancella i punti'), onclick: () => { this.pts = []; post('/api/probes', { points: [] }); } })),
      slider(T('Scala dei colori da'), { min: 0.2, max: 3, step: 0.1, value: r.zmin, fmt: v => num(v, 1) + ' m', oninput: v => sendParams({ zmin: v }) }),
      slider(T('Scala dei colori a'), { min: 1, max: 15, step: 0.5, value: r.zmax, fmt: v => num(v, 1) + ' m', oninput: v => sendParams({ zmax: v }) }),
      this.msg, this.tbox);
  },
  update(st) {
    this.legA.textContent = T('{0} m, vicino', num(st.range.zmin, 1)); this.legB.textContent = T('{0} m, lontano', num(st.range.zmax, 1));
    const c = st.calib;
    this.tbox.hidden = c.source !== 'quick';
    this.msg.textContent = c.source === 'chess' ? T('Calibrazione con scacchiera: distanze affidabili entro l\'incertezza indicata.')
      : (c.source === 'quick' && c.tared) ? T('Allineamento rapido con taratura a {0} m (correzione di {1} px): distanze attendibili, con precisione che cala lontano dalla distanza di taratura.', num(c.tare_range_m, 2), num(c.dcx_px, 1))
        : T('Calibrazione «{0}»: distanze indicative, con errori anche di decine di punti percentuali. Usa la taratura qui sotto o la calibrazione con scacchiera (capitolo 2).', SOURCE_NAME[c.source]);
    A.clear(); B.clear();
    const ps = st.probes || [];
    if (ps.length === 2) {
      for (const p of [A, B]) p.svg.append(seg2(ps[0].x, ps[0].y, ps[1].x, ps[1].y, C_MARK, 2, '6 4'));
      if (st.length != null) {
        const mx = (ps[0].x + ps[1].x) / 2, my = (ps[0].y + ps[1].y) / 2;
        A.svg.append(tag(mx + 10, my - 8, distText(st.length), C_MARK));
      }
    }
    ps.forEach((p, i) => {
      const label = `${i + 1}: ` + (p.ok ? distText(p.range_avg) : T('nessuna misura'));
      A.svg.append(mark(p.x, p.y, '#fff', label)); B.svg.append(mark(p.x, p.y, '#fff', String(i + 1)));
    });
    const p1 = ps[0], p2 = ps[1];
    if (p1 && p1.ok) {
      Metrics.set('r1', ...dist(p1.range_avg), T('profondità Z {0}', distText(p1.z_avg)));
      Metrics.set('s1', '± ' + dist(p1.sigma)[0], dist(p1.sigma)[1], T('con errore di un quarto di pixel'));
      if (p1.noise != null) {
        Metrics.set('n1', '± ' + dist(p1.noise)[0], dist(p1.noise)[1], T('su {0} letture consecutive', p1.n), p1.noise > 3 * p1.sigma ? 'poor' : '');
      } else Metrics.set('n1', '–', '', T('raccolgo le letture'));
      Metrics.set('d1', num(p1.disp_avg, 1), 'px', T('dispersione nel riquadro ± {0} px', num(p1.spread, 2)));
    } else {
      Metrics.set('r1', '–', '', p1 ? T('nessuna misura in questo punto') : T('fai clic su un punto'));
      Metrics.set('s1', '–'); Metrics.set('n1', '–'); Metrics.set('d1', '–');
    }
    if (p2 && p2.ok) Metrics.set('r2', ...dist(p2.range_avg), T('profondità Z {0}', distText(p2.z_avg)));
    else Metrics.set('r2', '–', '', p2 ? T('nessuna misura in questo punto') : T('secondo clic'));
    if (st.length != null && ps.length === 2) Metrics.set('len', ...dist(st.length), T('in linea retta nello spazio'));
    else Metrics.set('len', '–', '', T('servono due punti con misura'));
  },
  leave() { post('/api/probes', { points: [] }); },
};

BEH.nuvola = {
  feat() { const f = []; if (this.src === 'fused') f.push('mono'); if (this.align) f.push('imu'); setFeatures(f); },
  enter() {
    A.showCanvas(T('Nuvola di punti: trascina per ruotare')); B.showCanvas(T('Vista dall\'alto'));
    if (!VIEW3D) { VIEW3D = new CloudView(A.canvas, {}); VIEWTOP = new CloudView(B.canvas, { top: true }); }
    A.setClick(null, 'grab');
    A.setLegend(T('Trascina: ruota. Rotella: avvicina. Maiusc e trascina: sposta. Doppio clic: vista iniziale. In giallo la camera.'));
    B.setLegend(T('La camera è in basso al centro e guarda verso l\'alto. Archi: un metro ciascuno.'));
    this.live = true; this.step = 3; this.zmax = 5; this.busy = false; this.times = []; this.src = 'stereo'; this.align = false;
    Metrics.define([['n', T('Punti')], ['hz', T('Aggiornamenti al secondo')], ['kb', T('Dati per aggiornamento')], ['alg', T('Disparità calcolata con')]]);
    this.ply = el('a', { text: T('Scarica il file PLY a piena densità') });
    const dens = el('select', null, [[2, T('alta: un punto ogni 2 pixel')], [3, T('media: un punto ogni 3 pixel')], [4, T('bassa: un punto ogni 4 pixel')], [6, T('minima: un punto ogni 6 pixel')]]
      .map(([v, t]) => el('option', { value: v, text: t, selected: v === 3 })));
    dens.addEventListener('change', () => { this.step = +dens.value; });
    this.msg = el('div', { class: 'msg' });
    if (!VIEW3D.ok) this.msg.textContent = T('Questo browser non mette a disposizione WebGL: la nuvola non può essere disegnata.');
    $('#controls').append(
      el('div', { class: 'btns' }, seg([['live', T('Dal vivo')], ['stop', T('Ferma')]], 'live', v => { this.live = v === 'live'; }),
        el('button', { text: T('Vista iniziale'), onclick: () => VIEW3D.reset() })),
      el('div', { class: 'row wide' }, el('label', { text: T('Densità') }), dens),
      el('div', { class: 'row wide' }, el('label', { text: T('Profondità da') }), seg([['stereo', T('Stereo')], ['fused', T('Fusione con la rete')]], 'stereo',
        v => { this.src = v; this.feat(); })),
      check(T('Allinea alla gravità con il sensore inerziale'), false, v => { this.align = v; this.feat(); }),
      slider(T('Distanza massima'), { min: 1, max: 10, step: 0.5, value: this.zmax, fmt: v => num(v, 1) + ' m', oninput: v => { this.zmax = v; this.range(); } }),
      slider(T('Dimensione dei punti'), { min: 1, max: 6, step: 0.5, value: 2, fmt: v => num(v, 1), oninput: v => { VIEW3D.ps = VIEWTOP.ps = v; VIEW3D.draw(); VIEWTOP.draw(); } }),
      el('div', null, this.ply), this.msg);
    this.range();
    this.timer = setInterval(() => this.tick(), 120);
  },
  range() {
    VIEW3D.zmax = VIEWTOP.zmax = this.zmax; VIEW3D.draw(); VIEWTOP.draw();
    this.ply.href = `/api/cloud.ply?zmax=${this.zmax}`;
    B.clear();
    for (let r = 1; r <= Math.floor(this.zmax + 1e-6); r++) {
      B.svg.append(tag(W / 2 + 8, VIEWTOP.topY(r) * H - 6, r + ' m', '#aeb8bf'));
    }
  },
  async tick() {
    if (!this.live || this.busy || document.hidden || !VIEW3D.ok) return;
    this.busy = true;
    try {
      const r = await fetch(`/api/cloud.bin?step=${this.step}&zmax=${this.zmax}&src=${this.src}`, { cache: 'no-store' });
      if (r.ok) {
        const buf = await r.arrayBuffer();
        const n = new Uint32Array(buf, 0, 1)[0];
        const pos = new Float32Array(buf, 4, n * 3), col = new Uint8Array(buf, 4 + n * 12, n * 3);
        VIEW3D.setData(pos, col, n); VIEWTOP.setData(pos, col, n);
        const now = performance.now(); this.times.push(now);
        while (this.times.length > 8) this.times.shift();
        const hz = this.times.length > 1 ? (this.times.length - 1) * 1000 / (now - this.times[0]) : 0;
        Metrics.set('n', n.toLocaleString(LOCALE), '', T('ogni punto ha posizione e colore'));
        Metrics.set('hz', num(hz, 1), '', this.live ? T('dal vivo') : T('ferma'));
        Metrics.set('kb', num(buf.byteLength / 1024, 0), 'kB', T('15 byte per punto'));
      }
    } catch (e) { /* rete assente per un istante: si riprova al prossimo giro */ }
    this.busy = false;
  },
  update(st) {
    const h = st.calib.hfov * Math.PI / 180;
    if (Math.abs(h - VIEW3D.hfov) > 1e-3) { VIEW3D.hfov = VIEWTOP.hfov = h; VIEW3D.draw(); VIEWTOP.draw(); }
    const up = this.align && st.imu && st.imu.ok ? st.imu.up : null;
    VIEW3D.setAlign(up); VIEWTOP.setAlign(up);
    Metrics.set('alg', ALGO_NAME[st.matcher.used || st.matcher.algo] || '–', '', T('si cambia nel capitolo 4'));
  },
  leave() { clearInterval(this.timer); VIEW3D.setAlign(null); VIEWTOP.setAlign(null); },
};

// ---------------------------------------------------------------- avvio
$('#calibsel').addEventListener('change', e => { post('/api/calib', { source: e.target.value }); e.target.blur(); });
$('#quickbtn').addEventListener('click', runQuick);
post('/api/lang', { lang: LANG }).catch(() => {});      // le scritte dentro le immagini seguono la lingua della pagina
renderNav();
connect();
window.addEventListener('hashchange', () => {
  const i = CHAPTERS.findIndex(c => c.id === location.hash.slice(1));
  if (i >= 0 && ST && ST.calib && (!CUR || CUR.i !== i)) go(i);
});

const allPanels = () => [A, B, ...((CUR && CUR.beh.panels) || [])];
let hideTimer = null;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hideTimer = setTimeout(() => { if (ES) { ES.close(); ES = null; } allPanels().forEach(p => p.pause()); }, 30000);
  } else {
    clearTimeout(hideTimer);
    if (!ES) { connect(); allPanels().forEach(p => p.resume()); }
  }
});
