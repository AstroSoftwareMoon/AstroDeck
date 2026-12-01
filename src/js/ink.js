// Trazos de la pizarra con desvanecido suave. Coordenadas normalizadas (0..1).
export class Ink {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.strokes = new Map();
    this.running = false;
  }

  apply(msg) {
    if (msg.clear) { this.strokes.clear(); this._kick(); return; }
    if (!msg.id || !Array.isArray(msg.pts)) return;
    let s = this.strokes.get(msg.id);
    if (!s) { s = { color: /^#[0-9a-f]{6}$/i.test(msg.color) ? msg.color : '#FF0A9C', pts: [], end: 0 }; this.strokes.set(msg.id, s); }
    for (const p of msg.pts.slice(0, 500)) if (Array.isArray(p)) s.pts.push([+p[0] || 0, +p[1] || 0]);
    if (msg.end) s.end = performance.now();
    this._kick();
  }

  _kick() {
    if (this.running) return;
    this.running = true;
    requestAnimationFrame(() => this._frame());
  }

  _frame() {
    const { canvas, ctx } = this;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth; const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const now = performance.now();
    for (const [id, s] of this.strokes) {
      const alpha = s.end ? 1 - Math.max(0, (now - s.end - 1800) / 700) : 1;
      if (alpha <= 0) { this.strokes.delete(id); continue; }
      if (s.pts.length < 1) continue;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = Math.max(3, Math.min(w, h) * 0.006);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.shadowColor = s.color; ctx.shadowBlur = 14;
      ctx.beginPath();
      s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h)));
      if (s.pts.length === 1) ctx.lineTo(s.pts[0][0] * w + 0.1, s.pts[0][1] * h);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (this.strokes.size) requestAnimationFrame(() => this._frame());
    else { ctx.clearRect(0, 0, w, h); this.running = false; }
  }
}
