// Visualizzatore della nuvola di punti in WebGL, senza librerie esterne.
// I punti arrivano nel sistema della camera: x a destra, y in basso, z in avanti (metri).
'use strict';

const M4 = {
  mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  },
  persp(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), o = new Float32Array(16);
    o[0] = f / aspect; o[5] = f; o[10] = (far + near) / (near - far); o[11] = -1; o[14] = 2 * far * near / (near - far);
    return o;
  },
  look(eye, at, up) {
    const z = norm(sub(eye, at)), x = norm(cross(up, z)), y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
      -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  },
};
function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

class CloudView {
  constructor(canvas, opts) {
    this.c = canvas;
    this.top = !!(opts && opts.top);
    this.zmax = 5; this.hfov = 70 * Math.PI / 180; this.ps = 2; this.n = 0;
    const gl = this.gl = canvas.getContext('webgl', { antialias: true });
    this.ok = !!gl;
    if (!gl) return;
    const vs = 'attribute vec3 p; attribute vec3 c; uniform mat4 m; uniform mat3 rot; uniform float ps; varying vec3 vc;' +
      'void main(){ vec3 q = rot * p; gl_Position = m * vec4(q.x, -q.y, -q.z, 1.0); gl_PointSize = ps; vc = c; }';
    const fs = 'precision mediump float; varying vec3 vc; void main(){ gl_FragColor = vec4(vc, 1.0); }';
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
    }
    gl.linkProgram(prog); gl.useProgram(prog);
    this.loc = { p: gl.getAttribLocation(prog, 'p'), c: gl.getAttribLocation(prog, 'c'),
      m: gl.getUniformLocation(prog, 'm'), ps: gl.getUniformLocation(prog, 'ps'), rot: gl.getUniformLocation(prog, 'rot') };
    this.rot = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]); this.up = null;
    this.bp = gl.createBuffer(); this.bc = gl.createBuffer(); this.bl = gl.createBuffer();
    this.reset();
    this._events();
    this._ro = new ResizeObserver(() => this.draw());
    this._ro.observe(canvas);
  }

  // Libera il contesto grafico: i browser ne concedono pochi per pagina.
  dispose() {
    if (!this.ok) return;
    this.ok = false;
    this._ro.disconnect();
    const ext = this.gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
  }

  // Allineamento alla gravita': rotazione minima che porta la direzione "alto" misurata (sistema della camera,
  // y in basso) sulla verticale (0, -1, 0). Con up nullo i punti restano nel sistema della camera.
  setAlign(up) {
    if (!this.ok) return;
    const key = up ? up.map(v => v.toFixed(3)).join() : '';
    if (key === this._alignKey) return;
    this._alignKey = key;
    if (!up) { this.rot = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]); this.draw(); return; }
    const t = [0, -1, 0], a = cross(up, t), s = Math.hypot(a[0], a[1], a[2]), c = dot(up, t);
    if (s < 1e-6) { this.rot = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]); this.draw(); return; }
    const k = [a[0] / s, a[1] / s, a[2] / s], v = 1 - c;
    // formula di Rodrigues, scritta per colonne come la vuole WebGL
    this.rot = new Float32Array([
      c + k[0] * k[0] * v, k[1] * k[0] * v + k[2] * s, k[2] * k[0] * v - k[1] * s,
      k[0] * k[1] * v - k[2] * s, c + k[1] * k[1] * v, k[2] * k[1] * v + k[0] * s,
      k[0] * k[2] * v + k[1] * s, k[1] * k[2] * v - k[0] * s, c + k[2] * k[2] * v]);
    this.draw();
  }

  reset() {
    this.az = 0.5; this.el = 0.32; this.dist = this.zmax * 0.75; this.at = [0, 0, -this.zmax * 0.35];
    this.draw();
  }

  _events() {
    const c = this.c; let drag = null;
    c.addEventListener('pointerdown', e => { if (this.top) return; drag = { x: e.clientX, y: e.clientY, pan: e.shiftKey || e.button === 2 }; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointerup', () => { drag = null; });
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
      if (drag.pan) {
        const k = this.dist * 0.0016, eye = this._eye();
        const z = norm(sub(eye, this.at)), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
        for (let i = 0; i < 3; i++) this.at[i] += (-dx * x[i] + dy * y[i]) * k;
      } else {
        this.az -= dx * 0.006; this.el = Math.max(-1.5, Math.min(1.5, this.el + dy * 0.006));
      }
      this.draw();
    });
    c.addEventListener('wheel', e => { if (this.top) return; e.preventDefault(); this.dist = Math.max(0.15, Math.min(40, this.dist * Math.exp(e.deltaY * 0.0012))); this.draw(); }, { passive: false });
    c.addEventListener('dblclick', () => { if (!this.top) this.reset(); });
  }

  _eye() {
    const ce = Math.cos(this.el);
    return [this.at[0] + this.dist * Math.sin(this.az) * ce, this.at[1] + this.dist * Math.sin(this.el), this.at[2] + this.dist * Math.cos(this.az) * ce];
  }

  setData(pos, col, n) {
    if (!this.ok) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bp); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bc); gl.bufferData(gl.ARRAY_BUFFER, col, gl.DYNAMIC_DRAW);
    this.n = n; this.draw();
  }

  _lines() {
    // segmenti nel sistema della camera: campo visivo, archi di distanza (vista dall'alto), sagoma della camera
    const v = [], h = this.hfov / 2, R = this.zmax;
    if (this.top) {
      for (const s of [-1, 1]) v.push(0, 0, 0, s * R * Math.sin(h), 0, R * Math.cos(h));
      for (let r = 1; r <= Math.floor(R + 1e-6); r++) {
        const N = 48;
        for (let i = 0; i < N; i++) {
          const a = -h + 2 * h * i / N, b = -h + 2 * h * (i + 1) / N;
          v.push(r * Math.sin(a), 0, r * Math.cos(a), r * Math.sin(b), 0, r * Math.cos(b));
        }
      }
    } else {
      const d = 0.18, x = d * Math.tan(h), y = x * 616 / 820, k = [[-x, -y], [x, -y], [x, y], [-x, y]];
      for (let i = 0; i < 4; i++) {
        v.push(0, 0, 0, k[i][0], k[i][1], d);
        v.push(k[i][0], k[i][1], d, k[(i + 1) % 4][0], k[(i + 1) % 4][1], d);
      }
    }
    return new Float32Array(v);
  }

  matrix(w, h) {
    if (this.top) {
      const sy = 1.84 / this.zmax, sx = sy * h / w;
      return new Float32Array([sx, 0, 0, 0, 0, 0, -0.05, 0, 0, -sy, 0, 0, 0, -0.92, 0, 1]);
    }
    return M4.mul(M4.persp(0.9, w / h, 0.03, 120), M4.look(this._eye(), this.at, [0, 1, 0]));
  }

  // posizione sullo schermo (frazione 0..1 dall'alto) di una distanza r nella vista dall'alto
  topY(r) { return (1 - (r * 1.84 / this.zmax - 0.92)) / 2; }

  draw() {
    if (!this.ok) return;
    const gl = this.gl, c = this.c, dpr = window.devicePixelRatio || 1;
    const w = Math.max(2, Math.round(c.clientWidth * dpr)), h = Math.max(2, Math.round(c.clientHeight * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.055, 0.075, 0.09, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(this.loc.m, false, this.matrix(w, h));
    gl.uniformMatrix3fv(this.loc.rot, false, this.rot);
    gl.uniform1f(this.loc.ps, this.ps * dpr);
    gl.enable(gl.DEPTH_TEST);
    if (this.n) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bp); gl.enableVertexAttribArray(this.loc.p); gl.vertexAttribPointer(this.loc.p, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bc); gl.enableVertexAttribArray(this.loc.c); gl.vertexAttribPointer(this.loc.c, 3, gl.UNSIGNED_BYTE, true, 0, 0);
      gl.drawArrays(gl.POINTS, 0, this.n);
    }
    const lines = this._lines();
    gl.uniformMatrix3fv(this.loc.rot, false, new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]));
    gl.disable(gl.DEPTH_TEST);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bl); gl.bufferData(gl.ARRAY_BUFFER, lines, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.loc.p); gl.vertexAttribPointer(this.loc.p, 3, gl.FLOAT, false, 0, 0);
    gl.disableVertexAttribArray(this.loc.c);
    if (this.top) gl.vertexAttrib3f(this.loc.c, 0.45, 0.52, 0.57); else gl.vertexAttrib3f(this.loc.c, 0.95, 0.75, 0.2);
    gl.drawArrays(gl.LINES, 0, lines.length / 3);
  }
}
