// Stereo Lab, iterazioni 2 e 3: capitoli 6, 8, 9, 10, 11, 12 e pagina di demo completa.
'use strict';

const C_STOP = '#e2463c', C_WARN = '#f0aa28', C_FREE = '#5abe6e';
const NOGL = T('Questo browser non mette a disposizione WebGL: la vista 3D non può essere disegnata.');

let _appPend = {}, _appT = null;
function sendApp(p) {
  Object.assign(_appPend, p);
  clearTimeout(_appT);
  _appT = setTimeout(() => { const b = _appPend; _appPend = {}; post('/api/app', b); }, 120);
}
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
function ensureViews() { if (!VIEW3D) { VIEW3D = new CloudView(A.canvas, {}); VIEWTOP = new CloudView(B.canvas, { top: true }); } }
function swatch(color, text, kind) {
  const st = kind === 'dash' ? `border-top:3px dashed ${color};height:0;width:22px;border-radius:0` : kind === 'line' ? `background:${color};height:3px;width:22px`
    : kind === 'ring' ? `border:2.5px solid ${color};border-radius:50%` : kind === 'dot' ? `background:${color};border-radius:50%` : `background:${color}`;
  return el('span', { class: 'sw' }, el('i', { style: st }), text);
}

// ---------------------------------------------------------------- grafici (SVG, senza librerie)
function niceTicks(lo, hi, n) {
  const step0 = (hi - lo) / n, mag = Math.pow(10, Math.floor(Math.log10(step0))), r = step0 / mag;
  const step = (r < 1.5 ? 1 : r < 3 ? 2 : r < 7 ? 5 : 10) * mag, out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}
function logTicks(lo, hi) {
  const out = [];
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) {
    for (const m of [1, 2, 5]) { const v = m * Math.pow(10, e); if (v >= lo * 0.999 && v <= hi * 1.001) out.push(v); }
  }
  return out;
}
function chart(box, o) {
  const CW = 820, CH = 616, m = { l: 86, r: 26, t: 30, b: 72 };
  const svg = sv('svg', { viewBox: `0 0 ${CW} ${CH}`, width: '100%', height: '100%', preserveAspectRatio: 'none' });
  const tx = v => o.xlog ? Math.log10(v) : v, ty = v => o.ylog ? Math.log10(v) : v;
  const fx = v => m.l + (tx(v) - tx(o.x[0])) / (tx(o.x[1]) - tx(o.x[0])) * (CW - m.l - m.r);
  const fy = v => CH - m.b - (ty(v) - ty(o.y[0])) / (ty(o.y[1]) - ty(o.y[0])) * (CH - m.t - m.b);
  const clip = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const svgText = (x, y, text, a) => sv('text', Object.assign({ x, y, fill: '#b9c3ca', 'font-size': 17, 'font-family': 'Segoe UI, system-ui, sans-serif' }, a || {}), text);
  const fmt = v => num(v, Number.isInteger(v) ? 0 : (Math.abs(v) < 0.1 ? 2 : 1));
  svg.append(sv('rect', { x: 0, y: 0, width: CW, height: CH, fill: '#0e1317' }));
  for (const a of (o.areas || [])) {
    const x0 = fx(clip(a.x0, o.x[0], o.x[1])), x1 = fx(clip(a.x1, o.x[0], o.x[1]));
    svg.append(sv('rect', { x: x0, y: m.t, width: Math.max(0, x1 - x0), height: CH - m.t - m.b, fill: a.color, opacity: 0.22 }));
    if (a.label && x1 - x0 > 30) svg.append(svgText(x0 + 8, m.t + 22, a.label, { fill: a.color, 'font-size': 15 }));
  }
  for (const v of (o.xlog ? logTicks(o.x[0], o.x[1]) : niceTicks(o.x[0], o.x[1], 7))) {
    const x = fx(v);
    svg.append(sv('line', { x1: x, y1: m.t, x2: x, y2: CH - m.b, stroke: '#27313a', 'stroke-width': 1 }));
    svg.append(svgText(x, CH - m.b + 24, fmt(v), { 'text-anchor': 'middle' }));
  }
  for (const v of (o.ylog ? logTicks(o.y[0], o.y[1]) : niceTicks(o.y[0], o.y[1], 6))) {
    const y = fy(v);
    svg.append(sv('line', { x1: m.l, y1: y, x2: CW - m.r, y2: y, stroke: '#27313a', 'stroke-width': 1 }));
    svg.append(svgText(m.l - 10, y + 6, fmt(v), { 'text-anchor': 'end' }));
  }
  svg.append(svgText((m.l + CW - m.r) / 2, CH - 20, o.xlabel, { 'text-anchor': 'middle', fill: '#e3e8eb' }));
  const yc = (m.t + CH - m.b) / 2;
  svg.append(svgText(24, yc, o.ylabel, { 'text-anchor': 'middle', fill: '#e3e8eb', transform: `rotate(-90 24 ${yc})` }));
  for (const l of (o.lines || [])) {
    const pts = l.pts.filter(p => p[0] >= o.x[0] && p[0] <= o.x[1] && p[1] <= o.y[1] && p[1] >= o.y[0] && (!o.ylog || p[1] > 0))
      .map(p => fx(p[0]).toFixed(1) + ',' + fy(p[1]).toFixed(1)).join(' ');
    const at = { points: pts, fill: 'none', stroke: l.color, 'stroke-width': l.width || 2.5 };
    if (l.dash) at['stroke-dasharray'] = l.dash;
    svg.append(sv('polyline', at));
  }
  for (const d of (o.dots || [])) {
    if (d.x < o.x[0] || d.x > o.x[1] || (o.ylog && d.y <= 0)) continue;
    svg.append(sv('circle', { cx: fx(d.x), cy: fy(clip(d.y, o.y[0], o.y[1])), r: d.r || 7, fill: d.hollow ? 'none' : d.color, stroke: d.color, 'stroke-width': 2.5 }));
  }
  box.replaceChildren(svg);
}

// ---------------------------------------------------------------- sovrapposizioni condivise
function drawObjects(panel, st) {
  const obs = st.objects || [];
  let near = null;
  for (const o of obs) if (o.dist != null && (near == null || o.dist < near.dist)) near = o;
  for (const o of obs) {
    const col = o === near ? C_MARK : '#ffffff';
    panel.svg.append(sv('rect', { x: o.x1, y: o.y1, width: o.x2 - o.x1, height: o.y2 - o.y1, fill: 'none', stroke: '#000', 'stroke-width': 4, opacity: 0.45 }));
    panel.svg.append(sv('rect', { x: o.x1, y: o.y1, width: o.x2 - o.x1, height: o.y2 - o.y1, fill: 'none', stroke: col, 'stroke-width': 2 }));
    panel.svg.append(tag(o.x1 + 4, o.y1 + 20, o.label + (o.dist != null ? ' ' + distText(o.dist) : ''), col));
  }
  return near;
}
function drawProbes(panel, st, withText) {
  const ps = st.probes || [];
  if (ps.length === 2) {
    panel.svg.append(seg2(ps[0].x, ps[0].y, ps[1].x, ps[1].y, C_MARK, 2, '6 4'));
    if (withText && st.length != null) panel.svg.append(tag((ps[0].x + ps[1].x) / 2 + 10, (ps[0].y + ps[1].y) / 2 - 8, distText(st.length), C_MARK));
  }
  ps.forEach((p, i) => panel.svg.append(mark(p.x, p.y, '#fff', withText ? `${i + 1}: ` + (p.ok ? distText(p.range_avg) : T('nessuna misura')) : String(i + 1))));
}
// Orizzonte: i punti dell'immagine la cui direzione e' perpendicolare alla verticale misurata dal sensore.
function drawHorizon(panel, st) {
  const im = st.imu, c = st.calib;
  if (!im || !im.ok) return;
  const [ux, uy, uz] = im.up;
  if (Math.abs(uy) > 0.08) {
    const yAt = x => c.cy - c.f * (uz + ux * (x - c.cx) / c.f) / uy;
    const y0 = yAt(0), y1 = yAt(W);
    if (Math.max(y0, y1) > -200 && Math.min(y0, y1) < H + 200) {
      panel.svg.append(seg2(0, y0, W, y1, '#000', 5));
      panel.svg.append(seg2(0, y0, W, y1, '#7fe3ff', 2.5));
      if (y0 > 16 && y0 < H - 8) panel.svg.append(tag(10, y0 - 8, T('orizzonte'), '#7fe3ff'));
    }
    const ym = yAt(W / 2);
    if (ym >= H) panel.svg.append(tag(10, H - 12, T('orizzonte più in basso, fuori dall\'immagine'), '#7fe3ff'));
    else if (ym <= 0) panel.svg.append(tag(10, 24, T('orizzonte più in alto, fuori dall\'immagine'), '#7fe3ff'));
  }
  // indicatore di assetto in alto a destra: la linea ruota con il rollio e sale o scende con l'inclinazione
  const gx = W - 78, gy = 78, R = 56, roll = im.roll * Math.PI / 180, off = Math.max(-R + 6, Math.min(R - 6, im.pitch / 45 * R));
  panel.svg.append(sv('circle', { cx: gx, cy: gy, r: R, fill: '#0e1317', opacity: 0.72, stroke: '#7fe3ff', 'stroke-width': 1.5 }));
  const dx = Math.cos(roll) * (R - 8), dy = Math.sin(roll) * (R - 8);
  panel.svg.append(seg2(gx - dx, gy + off - dy, gx + dx, gy + off + dy, '#7fe3ff', 3));
  panel.svg.append(seg2(gx - 14, gy, gx + 14, gy, '#fff', 2));
  panel.svg.append(sv('circle', { cx: gx, cy: gy, r: 2.5, fill: '#fff' }));
}
function drawBox(panel, st) {
  const b = st.box;
  if (!b) return;
  if (!b.ok) { panel.svg.append(mark(b.x, b.y, C_MARK, T('nessun oggetto qui'))); return; }
  const c = b.corners, L = (i, j, w) => panel.svg.append(seg2(c[i][0], c[i][1], c[j][0], c[j][1], C_MARK, w));
  for (let i = 0; i < 4; i++) { L(i, (i + 1) % 4, 1.5); L(4 + i, 4 + (i + 1) % 4, 2.5); L(i, 4 + i, 1.5); }
  const cm = v => num(v * 100, 0);
  panel.svg.append(tag(Math.min(c[4][0], c[5][0], c[6][0], c[7][0]), Math.min(c[4][1], c[5][1], c[6][1], c[7][1]) - 10,
    `${cm(b.length)} × ${cm(b.width)} × ${cm(b.height)} cm`, C_MARK));
}
function depthLegend(panel, st) {
  panel.setLegend(el('span', { text: T('{0} m, vicino', num(st.range.zmin, 1)) }), el('span', { class: 'bar turbo rev' }), el('span', { text: T('{0} m, lontano', num(st.range.zmax, 1)) }));
}
function causeLegend(panel) {
  panel.setLegend(swatch('#4678a5', T('fuori dal campo destro')), swatch('#af46af', T('senza trama')), swatch('#f0b92d', T('scartato: ambiguo o nascosto')));
}

// ================================================================ 6. La legge dell'errore
BEH.errore = {
  enter() {
    A.show('rect_left', T('Sinistra rettificata: fai clic sul bersaglio'), 'left');
    B.showHTML(T('Errore in funzione della distanza'));
    A.setClick((x, y) => post('/api/probes', { points: [[x, y]] }));
    A.setLegend(T('Fai clic sul bersaglio, scrivi la distanza vera e registra la lettura.'));
    Metrics.define([['r', T('Distanza letta')], ['noise', T('Rumore misurato')], ['sig', T('Incertezza teorica')], ['sd', T('Errore di corrispondenza misurato')]]);
    this.truth = el('input', { type: 'number', min: 0.1, max: 30, step: 0.01, placeholder: T('facoltativa') });
    this.msg = el('div', { class: 'msg' });
    this.table = el('div');
    const act = action => post('/api/errlog', { action, true_m: this.truth.value === '' ? null : +this.truth.value }).then(r => {
      this.msg.textContent = r.error || (action === 'add' ? T('Lettura registrata.') : '');
      this.msg.className = 'msg ' + (r.error ? 'err' : 'okk');
    });
    $('#controls').append(
      el('div', { class: 'row wide' }, el('label', { text: T('Distanza vera') }), el('div', { class: 'btns' }, this.truth, T('m, misurata con il metro'))),
      el('div', { class: 'btns' }, el('button', { class: 'primary', text: T('Registra lettura'), onclick: () => act('add') }),
        el('button', { text: T('Annulla ultima'), onclick: () => act('undo') }), el('button', { text: T('Azzera'), onclick: () => act('clear') })),
      this.msg, this.table, el('div', null, el('a', { href: '/api/errlog.csv?lang=' + LANG, text: T('Scarica le letture in formato CSV') })));
    this.key = null;
  },
  update(st) {
    A.clear();
    const p = (st.probes || [])[0];
    if (p) A.svg.append(mark(p.x, p.y, C_MARK, p.ok ? distText(p.range_avg) : T('nessuna misura')));
    if (p && p.ok) {
      Metrics.set('r', ...dist(p.range_avg), T('disparità {0} px', num(p.disp_avg, 1)));
      Metrics.set('sig', '± ' + dist(p.sigma)[0], dist(p.sigma)[1], T('con errore di un quarto di pixel'));
      if (p.noise != null) Metrics.set('noise', '± ' + dist(p.noise)[0], dist(p.noise)[1], T('su {0} letture consecutive', p.n));
      else Metrics.set('noise', '–', '', T('raccolgo le letture'));
    } else {
      Metrics.set('r', '–', '', p ? T('nessuna misura in questo punto') : T('fai clic sul bersaglio'));
      Metrics.set('sig', '–'); Metrics.set('noise', '–');
    }
    const log = st.errlog || [];
    const sd = median(log.map(e => e.disp_noise));
    if (sd != null) Metrics.set('sd', num(sd, 2), 'px', T('mediana di {0} letture; ipotesi teorica 0,25 px', log.length), sd < 0.25 ? 'good' : '');
    else Metrics.set('sd', '–', '', T('dopo la prima lettura'));
    const key = JSON.stringify(log) + '|' + c2(st.calib.f) + '|' + c2(st.calib.B_mm);
    if (key !== this.key) { this.key = key; this.plot(st, log, sd); this.rows(log); }
  },
  plot(st, log, sd) {
    const fB = st.calib.f * st.calib.B_mm / 1000;
    const xs = log.map(e => e.true_m || e.meas_m);
    const zmax = Math.max(5, ...xs.map(v => v * 1.15));
    const curve = s => { const pts = []; for (let z = 0.2; z <= zmax + 1e-6; z += zmax / 80) pts.push([z, z * z / fB * s * 100]); return pts; };
    const dots = [], ys = [zmax * zmax / fB * 0.25 * 100 * 0.6];
    for (const e of log) {
      const x = e.true_m || e.meas_m;
      dots.push({ x, y: e.noise * 100, color: '#5ad1e6' }); ys.push(e.noise * 100);
      if (e.true_m) { const b = Math.abs(e.meas_m - e.true_m) * 100; dots.push({ x, y: b, color: '#ff8a70', hollow: true }); ys.push(b); }
    }
    const lines = [{ pts: curve(0.25), color: C_MARK }];
    const legend = [swatch(C_MARK, T('teoria con 0,25 px'), 'line')];
    if (sd != null) { lines.push({ pts: curve(sd), color: '#5ad1e6', dash: '7 5' }); legend.push(swatch('#2ba3ba', T('teoria con {0} px misurati', num(sd, 2)), 'dash')); }
    legend.push(swatch('#2ba3ba', T('rumore misurato'), 'dot'), swatch('#e8684c', T('scarto dalla distanza vera'), 'ring'));
    B.setLegend(...legend);
    chart(B.html, { xlabel: T('distanza dalla camera, m'), ylabel: T('errore, cm'), x: [0, zmax], y: [0, Math.max(...ys) * 1.2], lines, dots });
  },
  rows(log) {
    if (!log.length) { this.table.replaceChildren(); return; }
    const row = cells => el('tr', null, cells.map(t => el('td', { text: t })));
    this.table.replaceChildren(el('table', { class: 'res cols' },
      row([T('vera'), T('letta'), T('scarto'), T('rumore')]),
      ...log.slice(-8).map(e => row([e.true_m ? num(e.true_m, 2) + ' m' : '–', num(e.meas_m, 2) + ' m',
        e.true_m ? num((e.meas_m - e.true_m) * 100, 1) + ' cm' : '–', '± ' + num(e.noise * 100, 1) + ' cm']))));
  },
  leave() { post('/api/probes', { points: [] }); },
};
const c2 = v => (v == null ? '' : v.toFixed(2));

// ================================================================ 8. Dove la stereo fallisce
BEH.limiti = {
  features: ['cause'],
  enter() {
    A.show('cause', T('Perché manca la misura'), null); B.show('disparity', T('Mappa di disparità'), null);
    causeLegend(A);
    Metrics.define([['valid', T('Pixel con una misura')], ['low', T('Senza trama')], ['amb', T('Scartati: ambigui o nascosti')], ['band', T('Fuori dal campo destro')],
      ['dt', T('Ritardo tra i due scatti')], ['mot', T('Falsa disparità da movimento')]]);
    this.v = 1.0; this.z = 1.0;
    this.motion = el('div', { class: 'msg' });
    this.rs = el('div', { class: 'msg' });
    const tex = (ST.app && ST.app.tex_thr) || 6;
    $('#controls').append(
      slider(T('Soglia di trama'), { min: 2, max: 30, step: 1, value: tex, fmt: v => String(v), oninput: v => sendApp({ tex_thr: v }) }),
      el('div', { class: 'hint', text: T('Sotto questa variazione media di luminosità lungo la riga, un riquadro conta come senza trama.') }),
      el('div', { class: 'box' }, el('h3', { text: T('Movimento e sincronismo') }),
        slider(T('Velocità laterale'), { min: 0.1, max: 3, step: 0.1, value: 1, fmt: v => num(v, 1) + ' m/s', oninput: v => { this.v = v; } }),
        slider(T('Distanza'), { min: 0.3, max: 5, step: 0.1, value: 1, fmt: v => num(v, 1) + ' m', oninput: v => { this.z = v; } }),
        this.motion,
        el('div', { class: 'btns' }, el('button', { text: T('Riavvia le camere'), onclick: () => post('/api/resync', { tries: 1, target: 0 }) }),
          el('button', { text: T('Cerca il ritardo minimo'), onclick: () => post('/api/resync', { tries: 8, target: 3 }) })),
        this.rs));
  },
  update(st) {
    const c = st.cause, cam = st.cam || {}, pct = v => num(v * 100, 0);
    if (c) {
      Metrics.set('valid', pct(c.valid), '%'); Metrics.set('low', pct(c.low), '%', T('magenta'));
      Metrics.set('amb', pct(c.amb), '%', T('giallo')); Metrics.set('band', pct(c.band), '%', T('blu'));
    }
    if (cam.dt != null) {
      Metrics.set('dt', num(cam.dt, 1), 'ms', T('cambia a ogni accensione delle camere'), cam.dt < 4 ? 'good' : '');
      const f = st.calib.f, fB = f * st.calib.B_mm / 1000, px = f * this.v / this.z * cam.dt / 1000, d = fB / this.z;
      Metrics.set('mot', num(px, 1), 'px', T('a {0} m/s e {1} m di distanza', num(this.v, 1), num(this.z, 1)), px > 1 ? 'poor' : 'good');
      const near = fB / (d + px), far = d - px > 0.3 ? fB / (d - px) : null;
      this.motion.textContent = T('Tra i due scatti l\'oggetto si sposta di {0} pixel. La sua disparità vera è {1} pixel, quindi la distanza letta va da ', num(px, 1), num(d, 1)) +
        T('{0} a {1}, secondo il verso del movimento.', distText(near), far ? distText(far) : T('oltre la portata'));
    }
    const r = st.resync;
    if (r && (r.active || r.log.length)) {
      const list = r.log.map(v => v == null ? '?' : num(v, 1)).join(' → ');
      this.rs.textContent = r.active ? T('Riavvio delle camere, tentativo {0} di {1}. Ritardi misurati: {2} ms.', r.tries, r.max, list || T('in corso'))
        : T('Fatto in {0} {1}. Ritardi misurati: {2} ms.', r.tries, r.tries === 1 ? T('tentativo') : T('tentativi'), list);
    }
  },
};

// ================================================================ 9. Applicazioni
let _audio = null, _beepT = 0;
function beep() {
  const now = Date.now();
  if (now - _beepT < 550) return;
  _beepT = now;
  try {
    _audio = _audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = _audio.createOscillator(), g = _audio.createGain();
    o.frequency.value = 880; g.gain.value = 0.08; o.connect(g); g.connect(_audio.destination);
    o.start(); o.stop(_audio.currentTime + 0.14);
  } catch (e) { /* audio non disponibile */ }
}
const STATE = { libero: [T('LIBERO'), 'good'], attenzione: [T('ATTENZIONE'), ''], stop: [T('ARRESTO'), 'poor'] };

BEH.applicazioni = {
  features: ['prox'],
  enter() { this.mode = 'prox'; this.sound = false; this.apply(); },
  apply() {
    const c = $('#controls'), a = (ST && ST.app) || {};
    A.clear(); B.clear(); A.setClick(null); B.setClick(null);
    const modes = seg([['prox', T('Prossimità')], ['objects', T('Oggetti')], ['plane', T('Piano e misure')]], this.mode, v => { this.mode = v; this.apply(); });
    c.replaceChildren(el('div', { class: 'btns' }, modes));
    if (this.mode === 'prox') {
      setFeatures(['prox']);
      A.show('prox', T('Ostacoli nel corridoio'), 'left'); B.show('topdown', T('Vista dall\'alto con le zone'), null);
      A.setLegend(swatch(C_STOP, T('entro la distanza di arresto')), swatch(C_WARN, T('entro la distanza di attenzione')));
      B.setLegend(T('La camera è in basso al centro. Tra le due linee verticali: il corridoio. Archi: un metro ciascuno.'));
      Metrics.define([['state', T('Stato')], ['near', T('Ostacolo più vicino')], ['n', T('Punti nel corridoio')], ['ref', T('Riferimento')]]);
      c.append(
        slider(T('Distanza di arresto'), { min: 0.2, max: 3, step: 0.1, value: a.stop || 0.6, fmt: v => num(v, 1) + ' m', oninput: v => sendApp({ stop: v }) }),
        slider(T('Distanza di attenzione'), { min: 0.4, max: 6, step: 0.1, value: a.warn || 1.2, fmt: v => num(v, 1) + ' m', oninput: v => sendApp({ warn: v }) }),
        slider(T('Larghezza del corridoio'), { min: 0.2, max: 3, step: 0.1, value: 2 * (a.half_w || 0.4), fmt: v => num(v, 1) + ' m', oninput: v => sendApp({ half_w: v / 2 }) }),
        slider(T('Portata della vista'), { min: 2, max: 10, step: 0.5, value: a.top_zmax || 5, fmt: v => num(v, 1) + ' m', oninput: v => sendApp({ top_zmax: v }) }),
        check(T('Raddrizza con il sensore inerziale'), a.level !== false, v => sendApp({ level: v })),
        check(T('Segnale acustico in arresto'), this.sound, v => { this.sound = v; if (v) beep(); }));
    } else if (this.mode === 'objects') {
      setFeatures(['objects']);
      A.show('rect_left', T('Oggetti riconosciuti con la loro distanza'), 'left'); B.show('depth', T('Mappa di profondità'), null);
      A.setLegend(T('In giallo l\'oggetto più vicino.')); B.setLegend();
      Metrics.define([['n', T('Oggetti riconosciuti')], ['near', T('Il più vicino')], ['ms', T('Tempo della rete')], ['nd', T('Senza distanza')]]);
      this.msg = el('div', { class: 'msg' });
      c.append(slider(T('Confidenza minima'), { min: 0.15, max: 0.85, step: 0.05, value: a.conf || 0.35, fmt: v => num(v * 100, 0) + ' %', oninput: v => sendApp({ conf: v }) }), this.msg);
    } else {
      setFeatures(['plane']);
      A.show('rect_left', T('Sinistra rettificata: fai clic su un oggetto appoggiato'), 'left'); B.show('height', T('Altezza sul piano'), null);
      A.setClick((x, y) => sendApp({ box: [x, y] })); B.setClick((x, y) => sendApp({ box: [x, y] }));
      this.legH = el('span');
      A.setLegend(T('Un clic su un oggetto appoggiato sul piano: lunghezza × larghezza × altezza.'));
      B.setLegend(el('span', { text: T('sul piano') }), el('span', { class: 'bar turbo' }), this.legH);
      Metrics.define([['h', T('Distanza tra camera e piano')], ['tilt', T('Inclinazione rispetto al piano')], ['inl', T('Punti sul piano')], ['box', T('Oggetto misurato')]]);
      c.append(slider(T('Scala delle altezze'), { min: 0.1, max: 2, step: 0.05, value: a.hmax || 0.5, fmt: v => num(v * 100, 0) + ' cm', oninput: v => sendApp({ hmax: v }) }),
        el('div', { class: 'btns' }, el('button', { text: T('Cancella la misura'), onclick: () => sendApp({ box: null }) })));
    }
  },
  update(st) {
    if (this.mode === 'prox') {
      const p = st.prox;
      if (!p) return;
      const [name, tone] = STATE[p.state] || ['–', ''];
      Metrics.set('state', name, '', p.state === 'stop' ? T('fermarsi') : (p.state === 'attenzione' ? T('rallentare') : T('via libera')), tone);
      if (p.nearest != null) Metrics.set('near', ...dist(p.nearest), T('nel corridoio'), tone); else Metrics.set('near', '–', '', T('nessun ostacolo nel corridoio'));
      Metrics.set('n', p.n.toLocaleString(LOCALE), '', T('servono almeno 200 punti'));
      Metrics.set('ref', p.ground ? T('pavimento') : T('quota'), '', (p.ground ? T('conta ciò che sporge dal pavimento') : T('pavimento non visibile: fascia attorno alla camera')) +
        (p.level ? T('; verticale dal sensore inerziale') : ''));
      if (this.sound && p.state === 'stop') beep();
    } else if (this.mode === 'objects') {
      A.clear();
      const near = drawObjects(A, st), obs = st.objects || [], y = st.yolo || {};
      Metrics.set('n', String(obs.length), '', T('80 tipi riconoscibili'));
      if (near) Metrics.set('near', near.label, '', distText(near.dist)); else Metrics.set('near', '–');
      Metrics.set('ms', y.ms != null ? num(y.ms, 0) : '–', 'ms', T('YOLO su GPU'));
      Metrics.set('nd', String(obs.filter(o => o.dist == null).length), '', T('riquadri senza misura stereo'));
      depthLegend(B, st);
      this.msg.textContent = y.err ? T('Riconoscimento non disponibile: ') + y.err : (st.yolo ? (y.path ? T('Rete in uso: ') + y.path : '') : T('Carico la rete neurale: qualche secondo.'));
      this.msg.className = 'msg ' + (y.err ? 'err' : '');
    } else {
      A.clear(); B.clear();
      drawBox(A, st);
      if (st.app) this.legH.textContent = num(st.app.hmax * 100, 0) + ' cm';
      const p = st.plane;
      if (p && p.ok) {
        Metrics.set('h', ...dist(p.height), T('lungo la perpendicolare al piano'));
        Metrics.set('tilt', num(p.tilt_deg, 1), '°', p.kind);
        Metrics.set('inl', num(p.inliers * 100, 0), '%', T('dei punti entro 4 m'));
      } else { Metrics.set('h', '–', '', T('piano non trovato')); Metrics.set('tilt', '–'); Metrics.set('inl', '–'); }
      const b = st.box;
      if (b && b.ok) Metrics.set('box', `${num(b.length * 100, 0)} × ${num(b.width * 100, 0)} × ${num(b.height * 100, 0)}`, 'cm', T('a {0} dalla camera', distText(b.dist)));
      else Metrics.set('box', '–', '', b ? T('nessun oggetto in quel punto') : T('fai clic su un oggetto'));
    }
  },
  leave() { sendApp({ box: null }); },
};

// ================================================================ 10. Progetta la tua stereo camera
const PRESETS = [
  [T('Questa camera, 820 pixel'), { B: 60, f: 2.6, pix: 4.48, N: 820, dmax: 96 }],
  [T('Questa camera, piena risoluzione'), { B: 60, f: 2.6, pix: 1.12, N: 3280, dmax: 384 }],
  [T('Robot mobile'), { B: 120, f: 4, pix: 3, N: 1280, dmax: 128 }],
  [T('Drone da ispezione'), { B: 100, f: 3, pix: 3, N: 1280, dmax: 128 }],
  [T('Ispezione in orbita'), { B: 500, f: 12, pix: 5.5, N: 2048, dmax: 256 }],
];
BEH.progetto = {
  enter() {
    this.d = Object.assign({ sd: 0.25, reqZ: 5, reqE: 1 }, PRESETS[0][1]);
    A.showHTML(T('Errore in funzione della distanza')); B.showHTML(T('Geometria vista dall\'alto, zona vicina'));
    B.setLegend(T('I due campi visivi e la zona comune. Linea rossa: distanza minima misurabile.'));
    Metrics.define([['f', T('Focale')], ['fov', T('Campo visivo orizzontale')], ['zmin', T('Distanza minima')], ['err', T('Errore alla distanza richiesta')],
      ['z5', T('Portata con errore sotto il 5%')], ['breq', T('Baseline necessaria')]]);
    this.build();
    this.calc();
  },
  build() {
    const d = this.d, set = (k, v) => { d[k] = v; this.calc(); };
    const sel = el('select', null, PRESETS.map(([n], i) => el('option', { value: i, text: n })));
    sel.addEventListener('change', () => { Object.assign(d, PRESETS[+sel.value][1]); this.build(); this.calc(); });
    sel.value = String(PRESETS.findIndex(([, p]) => p.B === d.B && p.f === d.f && p.N === d.N));
    const lg = (label, key, lo, hi, unit, dec) => slider(label, { min: Math.log10(lo), max: Math.log10(hi), step: 0.0005, value: Math.log10(d[key]),
      fmt: v => num(Math.pow(10, v), dec) + ' ' + unit, oninput: v => set(key, +Math.pow(10, v).toFixed(dec + 1)) });
    this.verdict = el('div', { class: 'msg' });
    $('#controls').replaceChildren(
      el('div', { class: 'row wide' }, el('label', { text: T('Punto di partenza') }), sel),
      el('div', { class: 'hint', text: T('Gli esempi sono indicativi, per esplorare gli ordini di grandezza.') }),
      lg(T('Baseline'), 'B', 10, 2000, 'mm', 0), lg(T('Focale'), 'f', 1, 50, 'mm', 1), lg(T('Lato del pixel'), 'pix', 1, 12, 'µm', 2),
      lg(T('Pixel in orizzontale'), 'N', 320, 8192, '', 0), lg(T('Errore di corrispondenza'), 'sd', 0.05, 1, 'px', 2), lg(T('Disparità massima'), 'dmax', 32, 1024, 'px', 0),
      el('div', { class: 'box' }, el('h3', { text: T('Requisito') }),
        lg(T('Errore massimo'), 'reqE', 0.1, 100, 'cm', 1), lg(T('Alla distanza di'), 'reqZ', 0.3, 100, 'm', 1), this.verdict));
  },
  calc() {
    const d = this.d, fpx = d.f / (d.pix / 1000), Bm = d.B / 1000, fB = fpx * Bm;
    const hf = 2 * Math.atan(d.N * d.pix / 1000 / (2 * d.f)), zmin = fB / d.dmax, ov = Bm / (2 * Math.tan(hf / 2));
    const err = z => z * z * d.sd / fB, e = err(d.reqZ), z5 = 0.05 * fB / d.sd, breq = d.reqZ * d.reqZ * d.sd / (fpx * d.reqE / 100) * 1000;
    const ok = e * 100 <= d.reqE && d.reqZ >= zmin;
    Metrics.set('f', num(fpx, 0), 'px', T('{0} mm su pixel da {1} µm', num(d.f, 1), num(d.pix, 2)));
    Metrics.set('fov', num(hf * 180 / Math.PI, 1), '°', T('campo comune da {0}', distText(ov)));
    Metrics.set('zmin', ...dist(zmin), T('più vicino la disparità supera il massimo'));
    Metrics.set('err', '± ' + dist(e)[0], dist(e)[1], T('a {0} m', num(d.reqZ, 1)), ok ? 'good' : 'poor');
    Metrics.set('z5', ...dist(z5), T('errore pari al 5% della distanza'));
    Metrics.set('breq', num(breq, 0), 'mm', T('per {0} cm a {1} m con questa lente', num(d.reqE, 1), num(d.reqZ, 1)), breq <= d.B ? 'good' : 'poor');
    this.verdict.textContent = d.reqZ < zmin ? T('Requisito fuori portata: a {0} m l\'oggetto è più vicino della distanza minima.', num(d.reqZ, 1))
      : ok ? T('Requisito rispettato: errore {0} cm contro {1} cm ammessi.', num(e * 100, 1), num(d.reqE, 1))
        : T('Requisito mancato: errore {0} cm contro {1} cm ammessi. Serve una baseline di {2} mm, oppure una focale di {3} mm.', num(e * 100, 1), num(d.reqE, 1), num(breq, 0), num(d.f * breq / d.B, 1));
    this.verdict.className = 'msg ' + (ok ? 'okk' : 'err');
    // grafico: errore contro distanza, scale logaritmiche
    const pts = [], ref = [], c = ST && ST.calib, fBr = c ? c.f * c.B_mm / 1000 : null;
    for (let lz = -0.7; lz <= 2.001; lz += 0.03) { const z = Math.pow(10, lz); pts.push([z, err(z) * 100]); if (fBr) ref.push([z, z * z * 0.25 / fBr * 100]); }
    const lines = [{ pts, color: C_MARK, width: 3 }], legend = [swatch(C_MARK, T('questo progetto'), 'line')];
    if (fBr) { lines.push({ pts: ref, color: '#8fa0ab', dash: '7 5' }); legend.push(swatch('#6f808b', T('la camera sulla Jetson, ora'), 'dash')); }
    legend.push(swatch(ok ? '#2e7d4f' : '#c0392b', T('requisito'), 'dot'), swatch('#c0392b', T('più vicino della distanza minima')));
    A.setLegend(...legend);
    chart(A.html, { xlabel: T('distanza, m'), ylabel: T('errore, cm'), xlog: true, ylog: true, x: [0.2, 100], y: [0.01, 1000], lines,
      dots: [{ x: d.reqZ, y: d.reqE, color: ok ? C_FREE : C_STOP, r: 9 }],
      areas: zmin > 0.2 ? [{ x0: 0.2, x1: zmin, color: C_STOP }] : [] });
    this.diagram(Bm, hf, zmin, ov);
  },
  diagram(Bm, hf, zmin, ov) {
    // zona vicina in scala: larghezza e profondita' in metri, camera in basso
    const D = Math.max(2.4 * zmin, 3.2 * ov, 0.3), s = 560 / D, ox = 410, oy = 590, t = Math.tan(hf / 2);
    const svg = sv('svg', { viewBox: '0 0 820 616', width: '100%', height: '100%', preserveAspectRatio: 'none' });
    svg.append(sv('rect', { x: 0, y: 0, width: 820, height: 616, fill: '#0e1317' }));
    const X = x => ox + x * s, Y = z => oy - z * s, cams = [-Bm / 2, Bm / 2];
    const wedge = (x0, col) => sv('polygon', { points: `${X(x0)},${Y(0)} ${X(x0 - D * t)},${Y(D)} ${X(x0 + D * t)},${Y(D)}`, fill: col, opacity: 0.2, stroke: col, 'stroke-width': 1.5 });
    svg.append(wedge(cams[0], C_LEFT), wedge(cams[1], C_RIGHT));
    svg.append(sv('polygon', { points: `${X(0)},${Y(ov)} ${X(cams[0] + D * t)},${Y(D)} ${X(cams[1] - D * t)},${Y(D)}`, fill: '#e9edf0', opacity: 0.2 }));
    const svgText = (x, y, text, col, anchor) => sv('text', { x, y, fill: col || '#e3e8eb', 'font-size': 17, 'text-anchor': anchor || 'start', 'font-family': 'Segoe UI, system-ui, sans-serif' }, text);
    for (const [z, col, text] of [[zmin, C_STOP, T('distanza minima ') + distText(zmin)], [ov, '#e9edf0', T('inizio del campo comune ') + distText(ov)]]) {
      if (z > D) continue;
      svg.append(sv('line', { x1: 60, y1: Y(z), x2: 760, y2: Y(z), stroke: col, 'stroke-width': 2, 'stroke-dasharray': '8 5' }));
      svg.append(svgText(66, Y(z) - 8, text, col));
    }
    for (const [x, col] of [[cams[0], C_LEFT], [cams[1], C_RIGHT]]) svg.append(sv('circle', { cx: X(x), cy: Y(0), r: 7, fill: col }));
    svg.append(svgText(ox, 612, T('baseline {0} mm', num(Bm * 1000, 0)), '#e3e8eb', 'middle'));
    svg.append(svgText(804, 26, T('profondità mostrata: {0}', distText(D)), '#8fa0ab', 'end'));
    B.html.replaceChildren(svg);
  },
  update() {},
};

// ================================================================ 11. Geometria e reti neurali
BEH.neurale = {
  features: ['mono'],
  enter() {
    this.mode = 'mono';
    const pick = (x, y) => post('/api/probes', { points: [[x, y]] });
    A.setClick(pick); B.setClick(pick);
    B.show('depth', T('Stereo: metri, con buchi'), null);
    Metrics.define([['ms', T('Tempo della rete')], ['cov', T('Pixel con una misura')], ['rms', T('Accordo tra rete e stereo')], ['ab', T('Scala e spostamento')],
      ['ps', T('Nel punto: stereo')], ['pf', T('Nel punto: fusione')]]);
    this.msg = el('div', { class: 'msg' });
    $('#controls').append(el('div', { class: 'btns' }, seg([['mono', T('Rete, senza metri')], ['fused', T('Fusione, in metri')], ['rect_left', T('Immagine')]], 'mono', v => { this.mode = v; this.apply(); })),
      el('div', { class: 'hint', text: T('Fai clic su un punto per confrontare la profondità stereo con quella della fusione.') }), this.msg);
    this.apply();
  },
  apply() {
    const t = { mono: T('Rete: forme di tutta la scena, senza unità di misura'), fused: T('Fusione: la rete agganciata alle misure stereo'), rect_left: T('Sinistra rettificata') };
    A.show(this.mode, t[this.mode], this.mode === 'rect_left' ? 'left' : null);
    if (this.mode === 'mono') A.setLegend(el('span', { text: T('lontano') }), el('span', { class: 'bar turbo' }), el('span', { text: T('vicino, scala relativa') }));
  },
  update(st) {
    depthLegend(B, st);
    if (this.mode === 'fused') depthLegend(A, st); else if (this.mode === 'rect_left') A.setLegend();
    const n = st.neural || {};
    this.msg.textContent = n.err ? T('Rete non disponibile: ') + n.err + T('. Per installarla: tools/install-neural.sh') : (st.neural ? '' : T('Carico la rete neurale: qualche secondo.'));
    this.msg.className = 'msg ' + (n.err ? 'err' : '');
    Metrics.set('ms', n.ms != null ? num(n.ms, 0) : '–', 'ms', T('Depth Anything V2 Small su GPU'));
    if (n.dense != null && st.matcher.valid != null) Metrics.set('cov', `${num(st.matcher.valid * 100, 0)} → ${num(n.dense * 100, 0)}`, '%', T('stereo → fusione'));
    else Metrics.set('cov', '–');
    if (n.rmse != null) {
      Metrics.set('rms', num(n.rmse, 2), 'px', T('scarto sulle misure usate, {0}% del totale', num(n.inliers * 100, 0)), n.rmse < 1 ? 'good' : '');
      Metrics.set('ab', `${num(n.a, 1)} · ${num(n.b, 1)}`, '', T('a e b della retta, cambiano con la scena'));
    } else { Metrics.set('rms', '–', '', T('servono misure stereo')); Metrics.set('ab', '–'); }
    A.clear(); B.clear();
    const p = (st.probes || [])[0];
    if (p) {
      A.svg.append(mark(p.x, p.y, C_MARK)); B.svg.append(mark(p.x, p.y, C_MARK));
      if (p.ok) Metrics.set('ps', ...dist(p.z_avg), T('profondità Z')); else Metrics.set('ps', '–', '', T('la stereo qui ha un buco'));
      if (p.fused_z != null) Metrics.set('pf', ...dist(p.fused_z), p.ok ? T('differenza {0} cm', num((p.fused_z - p.z_avg) * 100, 0)) : T('stima dove la stereo tace'));
      else Metrics.set('pf', '–');
    } else { Metrics.set('ps', '–', '', T('fai clic su un punto')); Metrics.set('pf', '–'); }
  },
  leave() { post('/api/probes', { points: [] }); },
};

// ================================================================ 12. Sensore inerziale
BEH.imu = {
  features: ['imu'],
  enter() {
    A.show('rect_left', T('Sinistra rettificata con l\'orizzonte'), 'left');
    B.showCanvas(T('Pianta vista dall\'alto'));
    ensureViews();
    A.setLegend(T('Azzurro: orizzonte calcolato dal sensore. In alto a destra: assetto della camera.'));
    B.setLegend(VIEWTOP.ok ? T('La camera è in basso al centro. Archi: un metro ciascuno.') : NOGL);
    this.align = true; this.zmax = 5; this.busy = false;
    Metrics.define([['pitch', T('Inclinazione')], ['roll', T('Rollio')], ['g', T('Accelerazione misurata')], ['st', T('Stato')], ['hz', T('Letture al secondo')], ['t', T('Temperatura del sensore')]]);
    this.msg = el('div', { class: 'msg' });
    this.pmsg = el('div', { class: 'msg' });
    const pose = action => post('/api/imu', { action }).then(r => {
      this.pmsg.textContent = r.error || (action === 'reset' ? T('Assi riportati a quelli di fabbrica.') : (r.imu.custom ? T('Taratura completata.') : T('Posa registrata: ora l\'altra.')));
      this.pmsg.className = 'msg ' + (r.error ? 'err' : 'okk');
    });
    $('#controls').append(this.msg,
      check(T('Allinea la pianta alla gravità'), true, v => { this.align = v; }),
      slider(T('Distanza massima'), { min: 1, max: 10, step: 0.5, value: 5, fmt: v => num(v, 1) + ' m', oninput: v => { this.zmax = v; this.range(); } }),
      el('div', { class: 'box' }, el('h3', { text: T('Taratura degli assi') }),
        el('p', { text: T('Serve solo se l\'orizzonte appare storto con la camera in piano. Due pose, da fermo: camera dritta che guarda davanti a sé, poi camera puntata verso il pavimento.') }),
        el('div', { class: 'btns' }, el('button', { text: T('1. Camera dritta'), onclick: () => pose('level') }), el('button', { text: T('2. Camera verso il pavimento'), onclick: () => pose('down') }),
          el('button', { text: T('Ripristina'), onclick: () => pose('reset') })),
        this.pmsg));
    this.range();
    this.timer = setInterval(() => this.tick(), 160);
  },
  range() {
    VIEWTOP.zmax = this.zmax; VIEWTOP.draw();
    B.clear();
    for (let r = 1; r <= Math.floor(this.zmax + 1e-6); r++) B.svg.append(tag(W / 2 + 8, VIEWTOP.topY(r) * H - 6, r + ' m', '#aeb8bf'));
  },
  async tick() {
    if (this.busy || document.hidden || !VIEWTOP.ok) return;
    this.busy = true;
    try {
      const r = await fetch(`/api/cloud.bin?step=3&zmax=${this.zmax}`, { cache: 'no-store' });
      if (r.ok) { const buf = await r.arrayBuffer(), n = new Uint32Array(buf, 0, 1)[0]; VIEWTOP.setData(new Float32Array(buf, 4, n * 3), new Uint8Array(buf, 4 + n * 12, n * 3), n); }
    } catch (e) { /* si riprova al prossimo giro */ }
    this.busy = false;
  },
  update(st) {
    const im = st.imu || {};
    A.clear();
    if (!im.ok) {
      this.msg.textContent = im.idle ? T('Avvio la lettura del sensore.') : (im.err || T('Sensore non collegato.')); this.msg.className = 'msg ' + (im.idle ? '' : 'err');
      for (const k of ['pitch', 'roll', 'g', 'st', 'hz', 't']) Metrics.set(k, '–');
      VIEWTOP.setAlign(null);
      return;
    }
    this.msg.textContent = T('Sensore ICM20948 sul bus I2C {0}. Assi: {1}.', im.bus, im.custom ? T('tarati con le due pose') : T('di fabbrica')); this.msg.className = 'msg';
    Metrics.set('pitch', num(im.pitch, 1), '°', im.pitch > 0 ? T('la camera guarda verso l\'alto') : T('la camera guarda verso il basso'));
    Metrics.set('roll', num(im.roll, 1), '°', T('rotazione attorno all\'asse ottico'));
    Metrics.set('g', num(im.g, 3), 'g', T('da fermo vale 1 g'), Math.abs(im.g - 1) < 0.06 ? 'good' : '');
    Metrics.set('st', im.still ? T('fermo') : T('in movimento'), '', im.still ? T('l\'accelerometro indica la verticale') : T('conta di più il giroscopio'));
    Metrics.set('hz', num(im.hz, 0), '', T('letture del sensore'));
    Metrics.set('t', num(im.temp, 1), '°C');
    drawHorizon(A, st);
    const h = st.calib.hfov * Math.PI / 180;
    if (Math.abs(h - VIEWTOP.hfov) > 1e-3) { VIEWTOP.hfov = h; VIEWTOP.draw(); }
    VIEWTOP.setAlign(this.align ? im.up : null);
  },
  leave() { clearInterval(this.timer); VIEWTOP.setAlign(null); },
};

// ================================================================ Demo completa
const DEMO_VIEWS = [
  ['rect_left', T('Camera sinistra')], ['rect_right', T('Camera destra')], ['anaglyph_rect', T('Anaglifo')], ['disparity', T('Disparità')], ['depth', T('Profondità')],
  ['fused', T('Profondità con la rete neurale')], ['mono', T('Rete neurale, senza metri')], ['cause', T('Perché manca la misura')], ['prox', T('Ostacoli nel corridoio')],
  ['topdown', T('Vista dall\'alto con le zone')], ['height', T('Altezze sul piano')], ['cloud', T('Nuvola di punti 3D')], ['plan', T('Pianta 3D dall\'alto')]];
const DEMO_PRESETS = {
  robot: { tiles: ['prox', 'topdown', 'rect_left', 'depth'], ov: { objects: true, probes: false, prox: true, horizon: false, align: false } },
  misura: { tiles: ['rect_left', 'depth', 'height', 'cloud'], ov: { objects: false, probes: true, prox: false, horizon: false, align: false } },
  tre: { tiles: ['rect_left', 'depth', 'cloud', 'plan'], ov: { objects: false, probes: true, prox: false, horizon: true, align: true } },
  reti: { tiles: ['rect_left', 'mono', 'depth', 'fused'], ov: { objects: true, probes: true, prox: false, horizon: false, align: false } },
};
const CLICKABLE = new Set(['rect_left', 'disparity', 'depth', 'fused', 'mono', 'cause', 'prox', 'height']);

BEH.demo = {
  enter() {
    let cfg = null;
    try { cfg = JSON.parse(localStorage.getItem('stereolab.demo')); } catch (e) { cfg = null; }
    this.cfg = Object.assign({ n: 4, step: 3, src: 'stereo', zcloud: 5 }, JSON.parse(JSON.stringify(DEMO_PRESETS.robot)), cfg || {});
    this.pts = []; this.busy = false; this.clouds = [];
    Metrics.define([['fps', T('Immagini al secondo')], ['near', T('Ostacolo più vicino')], ['obj', T('Oggetti riconosciuti')], ['p1', T('Punto 1')], ['len', T('Tra i due punti')], ['att', T('Assetto della camera')]]);
    this.bar = el('span', { id: 'demobar' },
      el('button', { text: T('Schermo intero'), onclick: () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); } }),
      el('button', { text: T('Mostra o nascondi i comandi'), onclick: () => document.body.classList.toggle('present') }));
    $('#calibbox').prepend(this.bar);
    this.tiles(); this.controls();
    this.timer = setInterval(() => this.tick(), 180);
  },
  save() { try { localStorage.setItem('stereolab.demo', JSON.stringify(this.cfg)); } catch (e) { /* memoria del browser non disponibile */ } },
  dispose() { for (const p of this.panels || []) { p.pause(); if (p.gl3) p.gl3.dispose(); } },
  tiles() {
    const box = $('#demo');
    this.dispose();
    box.replaceChildren(); box.className = 'n' + this.cfg.n;
    this.panels = [];
    for (let i = 0; i < this.cfg.n; i++) {
      const sel = el('select', { class: 'tilesel' }, DEMO_VIEWS.map(([v, t]) => el('option', { value: v, text: t })));
      const fig = el('figure', { class: 'view' },
        el('figcaption', null, el('span', { class: 'dot none' }), sel, el('span', { class: 't' }), el('span', { class: 'n' })),
        el('div', { class: 'stage' }, el('img', { alt: '' }), el('canvas', { hidden: true }), el('div', { class: 'html', hidden: true })),
        el('div', { class: 'legend' }));
      const svg = sv('svg', { class: 'ov', viewBox: '0 0 820 616', preserveAspectRatio: 'none' });
      fig.querySelector('.stage').append(svg);
      box.append(fig);
      const P = new Panel(fig);
      P.sel = sel;
      sel.addEventListener('change', () => { this.cfg.tiles[i] = sel.value; this.applyTile(i); this.sync(); });
      this.panels.push(P);
      this.applyTile(i);
    }
    this.sync();
  },
  applyTile(i) {
    const P = this.panels[i], v = this.cfg.tiles[i] || 'rect_left';
    P.kind = v; P.sel.value = v; P.clear(); P.setLegend();
    if (v === 'cloud' || v === 'plan') {
      P.showCanvas('');
      if (!P.gl3) P.gl3 = new CloudView(P.canvas, {});
      P.gl3.top = v === 'plan'; P.gl3.zmax = this.cfg.zcloud; P.gl3.reset();
      P.setClick(null, v === 'cloud' ? 'grab' : null);
      P.setLegend(!P.gl3.ok ? NOGL : (v === 'cloud' ? T('Trascina per ruotare, rotellina per avvicinare, doppio clic per tornare alla vista iniziale.') : T('La camera è in basso al centro. Archi: un metro ciascuno.')));
    } else {
      P.show(v, '', v === 'rect_left' ? 'left' : (v === 'rect_right' ? 'right' : null));
      P.setClick(CLICKABLE.has(v) ? (x, y) => this.pick(x, y) : null);
      if (v === 'cause') causeLegend(P);
    }
  },
  pick(x, y) {
    if (!this.cfg.ov.probes) return;
    if (this.pts.length >= 2) this.pts = [];
    this.pts.push([x, y]);
    post('/api/probes', { points: this.pts });
  },
  sync() {
    const kinds = this.panels.map(p => p.kind), has = k => kinds.includes(k), ov = this.cfg.ov, f = [];
    if (ov.prox || has('prox') || has('topdown')) f.push('prox');
    if (ov.objects) f.push('objects');
    if (has('height')) f.push('plane');
    if (has('mono') || has('fused') || this.cfg.src === 'fused') f.push('mono');
    if (has('cause')) f.push('cause');
    if (ov.horizon || ov.align) f.push('imu');
    setFeatures(f);
    this.clouds = this.panels.filter(p => p.kind === 'cloud' || p.kind === 'plan');
    this.save();
  },
  controls() {
    const c = $('#controls'), cfg = this.cfg, ov = cfg.ov, m = (ST && ST.matcher) || {}, a = (ST && ST.app) || {}, r = (ST && ST.range) || { zmin: 0.3, zmax: 5 };
    const preset = k => { Object.assign(cfg, JSON.parse(JSON.stringify(DEMO_PRESETS[k]))); this.pts = []; post('/api/probes', { points: [] }); this.tiles(); this.controls(); };
    const tog = (label, key) => check(label, ov[key], v => { ov[key] = v; if (key === 'probes' && !v) { this.pts = []; post('/api/probes', { points: [] }); } this.sync(); });
    const box = (title, ...kids) => el('div', { class: 'box' }, el('h3', { text: title }), ...kids);
    c.replaceChildren(
      el('div', { class: 'row wide' }, el('label', { text: T('Scenario') }), el('div', { class: 'btns' },
        el('button', { text: T('Robot'), onclick: () => preset('robot') }), el('button', { text: T('Misura'), onclick: () => preset('misura') }),
        el('button', { text: '3D', onclick: () => preset('tre') }), el('button', { text: T('Reti'), onclick: () => preset('reti') }))),
      el('div', { class: 'row wide' }, el('label', { text: T('Riquadri') }), seg([[2, T('Due')], [4, T('Quattro')]], cfg.n, v => { cfg.n = +v; this.tiles(); })),
      el('div', { class: 'hint', text: T('Ogni riquadro ha il suo menu: scegli che cosa mostrare. Le scelte restano memorizzate in questo browser.') }),
      box(T('Sovrapposizioni'), tog(T('Oggetti riconosciuti con la distanza'), 'objects'), tog(T('Misura con un clic: uno o due punti'), 'probes'),
        tog(T('Allarme di prossimità'), 'prox'), tog(T('Orizzonte dal sensore inerziale'), 'horizon'), tog(T('Nuvola allineata alla gravità'), 'align')),
      box(T('Disparità'), el('div', { class: 'btns' }, seg([['bm', T('Block matching')], ['sgbm', 'SGBM'], ['gpu', T('SGM su GPU')]], m.algo || 'sgbm', v => sendParams(v === 'bm' ? { algo: v, block: 15 } : { algo: v, block: 5 }))),
        slider(T('Disparità massima'), { min: 32, max: 256, step: 16, value: m.num_disp || 96, fmt: v => v + ' px', oninput: v => sendParams({ num_disp: v }) })),
      box(T('Scala della profondità'),
        slider(T('Da'), { min: 0.2, max: 3, step: 0.1, value: r.zmin, fmt: v => num(v, 1) + ' m', oninput: v => sendParams({ zmin: v }) }),
        slider(T('A'), { min: 1, max: 15, step: 0.5, value: r.zmax, fmt: v => num(v, 1) + ' m', oninput: v => sendParams({ zmax: v }) })),
      box(T('Prossimità'),
        slider(T('Arresto'), { min: 0.2, max: 3, step: 0.1, value: a.stop || 0.6, fmt: v => num(v, 1) + ' m', oninput: v => sendApp({ stop: v }) }),
        slider(T('Attenzione'), { min: 0.4, max: 6, step: 0.1, value: a.warn || 1.2, fmt: v => num(v, 1) + ' m', oninput: v => sendApp({ warn: v }) }),
        slider(T('Corridoio'), { min: 0.2, max: 3, step: 0.1, value: 2 * (a.half_w || 0.4), fmt: v => num(v, 1) + ' m', oninput: v => sendApp({ half_w: v / 2 }) }),
        slider(T('Portata della vista'), { min: 2, max: 10, step: 0.5, value: a.top_zmax || 5, fmt: v => num(v, 1) + ' m', oninput: v => sendApp({ top_zmax: v }) }),
        check(T('Raddrizza con il sensore inerziale'), a.level !== false, v => sendApp({ level: v }))),
      box(T('Oggetti e piano'),
        slider(T('Confidenza minima'), { min: 0.15, max: 0.85, step: 0.05, value: a.conf || 0.35, fmt: v => num(v * 100, 0) + ' %', oninput: v => sendApp({ conf: v }) }),
        slider(T('Scala delle altezze'), { min: 0.1, max: 2, step: 0.05, value: a.hmax || 0.5, fmt: v => num(v * 100, 0) + ' cm', oninput: v => sendApp({ hmax: v }) })),
      box(T('Nuvola di punti'),
        el('div', { class: 'row wide' }, el('label', { text: T('Profondità da') }), seg([['stereo', T('Stereo')], ['fused', T('Fusione con la rete')]], cfg.src, v => { cfg.src = v; this.sync(); })),
        el('div', { class: 'row wide' }, el('label', { text: T('Densità') }), seg([[2, T('Alta')], [3, T('Media')], [5, T('Bassa')]], cfg.step, v => { cfg.step = +v; this.save(); })),
        slider(T('Distanza massima'), { min: 1, max: 10, step: 0.5, value: cfg.zcloud, fmt: v => num(v, 1) + ' m', oninput: v => { cfg.zcloud = v; for (const p of this.clouds) { p.gl3.zmax = v; p.gl3.draw(); } this.save(); } })),
      box(T('Esposizione'), el('div', { class: 'btns' }, seg([['auto', T('Automatica')], ['highlights', T('Alte luci protette')]], (ST && ST.exposure && ST.exposure.mode) || 'auto', v => post('/api/exposure', { mode: v })))));
  },
  async tick() {
    if (this.busy || document.hidden || !this.clouds.length) return;
    this.busy = true;
    try {
      const r = await fetch(`/api/cloud.bin?step=${this.cfg.step}&zmax=${this.cfg.zcloud}&src=${this.cfg.src}`, { cache: 'no-store' });
      if (r.ok) {
        const buf = await r.arrayBuffer(), n = new Uint32Array(buf, 0, 1)[0], pos = new Float32Array(buf, 4, n * 3), col = new Uint8Array(buf, 4 + n * 12, n * 3);
        for (const p of this.clouds) if (p.gl3.ok) p.gl3.setData(pos, col, n);
      }
    } catch (e) { /* si riprova al prossimo giro */ }
    this.busy = false;
  },
  update(st) {
    const ov = this.cfg.ov, im = st.imu || {}, cam = st.cam || {};
    for (const P of this.panels) {
      if (P.kind === 'cloud' || P.kind === 'plan') {
        const h = st.calib.hfov * Math.PI / 180;
        if (Math.abs(h - P.gl3.hfov) > 1e-3) { P.gl3.hfov = h; P.gl3.draw(); }
        P.gl3.setAlign(ov.align && im.ok ? im.up : null);
        continue;
      }
      P.clear();
      if (P.kind === 'rect_left') { if (ov.objects) drawObjects(P, st); if (ov.horizon) drawHorizon(P, st); }
      if (ov.probes && CLICKABLE.has(P.kind)) drawProbes(P, st, P.kind === 'rect_left' || P.kind === 'depth');
      if (P.kind === 'depth' || P.kind === 'fused') depthLegend(P, st);
      else if (P.kind === 'disparity') P.setLegend(el('span', { text: T('0 px, lontano') }), el('span', { class: 'bar turbo' }), el('span', { text: T('{0} px, vicino', st.matcher.num_disp) }));
    }
    Metrics.set('fps', cam.fps != null ? num(cam.fps, 1) : '–', '', cam.dt != null ? T('ritardo tra gli scatti {0} ms', num(cam.dt, 1)) : '');
    const p = st.prox;
    if (p) {
      const [name, tone] = STATE[p.state] || ['–', ''];
      if (p.nearest != null) Metrics.set('near', ...dist(p.nearest), name, tone); else Metrics.set('near', '–', '', name, tone);
    } else Metrics.set('near', '–', '', T('allarme spento'));
    const obs = st.objects;
    if (obs) { let near = null; for (const o of obs) if (o.dist != null && (!near || o.dist < near.dist)) near = o; Metrics.set('obj', String(obs.length), '', near ? T('più vicino: {0}, {1}', near.label, distText(near.dist)) : ''); }
    else Metrics.set('obj', '–', '', ov.objects ? T('carico la rete') : T('riconoscimento spento'));
    if (st.yolo && st.yolo.err) Metrics.set('obj', '–', '', T('rete non disponibile'));
    const ps = st.probes || [];
    if (ps[0] && ps[0].ok) Metrics.set('p1', ...dist(ps[0].range_avg), T('± {0} teorici', distText(ps[0].sigma))); else Metrics.set('p1', '–', '', ov.probes ? T('fai clic su un\'immagine') : T('misura spenta'));
    if (st.length != null && ps.length === 2) Metrics.set('len', ...dist(st.length), T('in linea retta nello spazio')); else Metrics.set('len', '–', '', T('secondo clic'));
    if (im.ok) Metrics.set('att', `${num(im.pitch, 0)}° · ${num(im.roll, 0)}°`, '', T('inclinazione e rollio'));
    else Metrics.set('att', '–', '', im.present ? T('sensore a riposo: si accende con orizzonte, nuvola allineata o allarme') : T('sensore non collegato'));
  },
  leave() {
    clearInterval(this.timer);
    if (this.bar) this.bar.remove();
    document.body.classList.remove('present');
    post('/api/probes', { points: [] });
    this.dispose();
    $('#demo').replaceChildren();
  },
};
