// Yüz haritası çizimi. Kamera görüntüsü ASLA çizilmez — yalnızca noktalar ve çizgiler.

const COLORS = {
  oval: [52, 227, 255],
  brow: [255, 201, 60],
  eye: [63, 160, 255],
  lips: [255, 79, 216],
  mesh: [120, 180, 255],
};
const rgba = ([r, g, b], a) => `rgba(${r},${g},${b},${a})`;

export class FaceMap {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.view = null; // yumuşatılmış ölçek/merkez
    this.conns = null; // MediaPipe bağlantı listeleri
    this.keyIdx = null;
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  setConnections(c) {
    this.conns = c;
    const set = new Set();
    for (const k of ["oval", "lips", "leftEye", "rightEye", "leftBrow", "rightBrow"])
      for (const e of c[k]) { set.add(e.start); set.add(e.end); }
    this.keyIdx = [...set];
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.W = this.canvas.width; this.H = this.canvas.height; this.dpr = dpr;
  }

  clear() { this.ctx.clearRect(0, 0, this.W, this.H); }

  resetView() { this.view = null; }

  // Noktaları tuvale sığdır (yüz her zaman büyük ve ortada görünsün)
  fit(points) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of points) {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
    }
    const target = {
      cx: (minX + maxX) / 2, cy: (minY + maxY) / 2,
      s: Math.min(this.W, this.H) * 0.8 / Math.max(maxX - minX, maxY - minY, 1e-3),
    };
    if (!this.view) this.view = target;
    else for (const k in target) this.view[k] += (target[k] - this.view[k]) * 0.15;
    const { cx, cy, s } = this.view;
    return (p) => [this.W / 2 + (p.x - cx) * s, this.H / 2 + (p.y - cy) * s];
  }

  /** Gerçek MediaPipe noktaları (478 adet, 0..1 normalize) */
  drawLandmarks(lm, aspect, ind) {
    const pts = lm.map((p) => ({ x: (1 - p.x) * aspect, y: p.y })); // ayna
    const T = this.fit(pts);
    const P = pts.map(T);
    const ctx = this.ctx;
    this.clear();

    // İnce ağ
    ctx.lineWidth = 0.8 * this.dpr;
    ctx.strokeStyle = rgba(COLORS.mesh, 0.09);
    ctx.beginPath();
    for (const e of this.conns.tess) { ctx.moveTo(...P[e.start]); ctx.lineTo(...P[e.end]); }
    ctx.stroke();

    // Tüm noktalar
    ctx.fillStyle = rgba(COLORS.mesh, 0.45);
    for (const [x, y] of P) ctx.fillRect(x - this.dpr, y - this.dpr, 2 * this.dpr, 2 * this.dpr);

    // Bölge konturları — göstergeye göre parlar
    const glow = (c, v) => 0.45 + 0.55 * v;
    this.stroke(P, this.conns.oval, COLORS.oval, 0.7, 2);
    this.stroke(P, [...this.conns.leftBrow, ...this.conns.rightBrow], COLORS.brow, glow(0, ind.brow), 3);
    this.stroke(P, [...this.conns.leftEye, ...this.conns.rightEye], COLORS.eye, glow(0, ind.eye), 2.5);
    this.stroke(P, this.conns.lips, COLORS.lips, glow(0, Math.max(ind.mouth, ind.smile)), 3);

    // Anahtar noktalar
    ctx.shadowBlur = 10 * this.dpr;
    ctx.shadowColor = "rgba(120,200,255,0.9)";
    ctx.fillStyle = "#dff3ff";
    for (const i of this.keyIdx) this.dot(P[i], 2.3);
    ctx.shadowBlur = 0;
  }

  stroke(P, edges, color, alpha, width) {
    const ctx = this.ctx;
    ctx.save();
    ctx.lineWidth = width * this.dpr;
    ctx.strokeStyle = rgba(color, alpha);
    ctx.shadowBlur = 14 * this.dpr * alpha;
    ctx.shadowColor = rgba(color, 0.9);
    ctx.beginPath();
    for (const e of edges) { ctx.moveTo(...P[e.start]); ctx.lineTo(...P[e.end]); }
    ctx.stroke();
    ctx.restore();
  }

  dot([x, y], r) {
    this.ctx.beginPath();
    this.ctx.arc(x, y, r * this.dpr, 0, Math.PI * 2);
    this.ctx.fill();
  }

  /** Demo modu: blendshape değerlerinden çizilen sentetik yüz haritası */
  drawParametric(f, pose, ind) {
    const yaw = pose.yaw * 0.12, pitch = pose.pitch * 0.06;
    const ell = (cx, cy, rx, ry, n, a0 = 0, a1 = Math.PI * 2) =>
      Array.from({ length: n }, (_, i) => {
        const a = a0 + ((a1 - a0) * i) / (n - (a1 - a0 >= 6.28 ? 0 : 1));
        return { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry };
      });
    const shift = (pts, k = 1) => pts.map((p) => ({ x: p.x + yaw * k, y: p.y + pitch * k }));

    const oval = ell(0, 0.02, 0.36, 0.48, 40);
    const browLift = f.browUp * 0.06 - f.browDown * 0.05;
    const brow = (s) => ell(s * 0.15, -0.16 - browLift, 0.1, 0.04 + f.browUp * 0.02, 8, Math.PI * 1.1, Math.PI * 1.9)
      .map((p) => ({ x: p.x, y: p.y + (f.browDown * 0.04) * (s * (p.x - s * 0.15) > 0 ? -0.5 : 0.8) }));
    const eyeH = 0.012 + (1 - f.blink) * 0.03 + f.eyeWide * 0.02;
    const eye = (s) => ell(s * 0.15, -0.06, 0.07, eyeH, 16);
    const mouthW = 0.13 + f.smile * 0.05;
    const curve = f.smile * 0.05 - f.frown * 0.04;
    const open = 0.008 + f.jawOpen * 0.11;
    const lipsTop = Array.from({ length: 11 }, (_, i) => {
      const t = i / 10 * 2 - 1;
      return { x: t * mouthW, y: 0.24 - curve * t * t - 0.01 * (1 - t * t) };
    });
    const lipsBot = Array.from({ length: 11 }, (_, i) => {
      const t = 1 - i / 10 * 2;
      return { x: t * mouthW, y: 0.24 - curve * t * t + (open + 0.02) * (1 - t * t) };
    });
    const nose = [{ x: 0, y: -0.04 }, { x: 0, y: 0.04 }, { x: -0.04, y: 0.11 }, { x: 0, y: 0.13 }, { x: 0.04, y: 0.11 }];

    const groups = {
      oval: oval,
      brows: [...shift(brow(-1)), ...shift(brow(1))],
      eyes: [...shift(eye(-1)), ...shift(eye(1))],
      lips: shift([...lipsTop, ...lipsBot]),
      nose: shift(nose, 1.3),
    };
    const all = Object.values(groups).flat();
    const T = this.fit(all);
    const ctx = this.ctx;
    this.clear();

    const poly = (pts, color, alpha, w, closed = true) => {
      const P = pts.map(T);
      ctx.save();
      ctx.strokeStyle = rgba(color, alpha); ctx.lineWidth = w * this.dpr;
      ctx.shadowBlur = 14 * this.dpr; ctx.shadowColor = rgba(color, 0.9);
      ctx.beginPath(); P.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (closed) ctx.closePath();
      ctx.stroke(); ctx.restore();
      ctx.fillStyle = "#dff3ff";
      P.forEach((p) => this.dot(p, 2.4));
    };
    poly(groups.oval, COLORS.oval, 0.7, 2);
    poly(shift(brow(-1)), COLORS.brow, 0.45 + 0.55 * ind.brow, 3, false);
    poly(shift(brow(1)), COLORS.brow, 0.45 + 0.55 * ind.brow, 3, false);
    poly(shift(eye(-1)), COLORS.eye, 0.5 + 0.5 * ind.eye, 2.5);
    poly(shift(eye(1)), COLORS.eye, 0.5 + 0.5 * ind.eye, 2.5);
    poly(groups.lips, COLORS.lips, 0.45 + 0.55 * Math.max(ind.mouth, ind.smile), 3);
    poly(groups.nose, COLORS.mesh, 0.5, 2, false);
  }
}
