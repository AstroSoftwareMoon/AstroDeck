// Dibuja en la pantalla del anfitrión lo que trazan desde el otro lado. Los trazos se desvanecen solos.
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const strokes = new Map();
let running = false;

function frame() {
  const dpr = window.devicePixelRatio || 1;
  const w = innerWidth; const h = innerHeight;
  if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const now = performance.now();
  for (const [id, s] of strokes) {
    const a = s.end ? 1 - Math.max(0, (now - s.end - 1800) / 700) : 1;
    if (a <= 0) { strokes.delete(id); continue; }
    ctx.globalAlpha = a;
    ctx.strokeStyle = s.color; ctx.shadowColor = s.color; ctx.shadowBlur = 16;
    ctx.lineWidth = Math.max(4, Math.min(w, h) * 0.005); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h)));
    if (s.pts.length === 1) ctx.lineTo(s.pts[0][0] * w + 0.1, s.pts[0][1] * h);
    ctx.stroke();
  }
  if (strokes.size) requestAnimationFrame(frame); else { ctx.clearRect(0, 0, w, h); running = false; }
}

window.deckOverlay.onInk((msg) => {
  if (!msg) return;
  if (msg.clear) strokes.clear();
  else if (msg.id && Array.isArray(msg.pts)) {
    let s = strokes.get(msg.id);
    if (!s) { s = { color: /^#[0-9a-f]{6}$/i.test(msg.color) ? msg.color : '#FF0A9C', pts: [], end: 0 }; strokes.set(msg.id, s); }
    for (const p of msg.pts.slice(0, 500)) if (Array.isArray(p)) s.pts.push([+p[0] || 0, +p[1] || 0]);
    if (msg.end) s.end = performance.now();
  }
  if (!running) { running = true; requestAnimationFrame(frame); }
});
