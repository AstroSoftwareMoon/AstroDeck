// Comprobaciones de la imagen en directo: ¿llegan datos?, ¿se pueden decodificar?, ¿es todo negro?
// Las usa quien mira (para explicar por qué no ve nada y pedir un arreglo) y quien comparte
// (para detectar que la captura del sistema sale en negro).

/** Brillo máximo (0-255) de una imagen de vídeo reducida a 32×18. null si aún no hay imagen. */
export function frameBrightness(video) {
  if (!video || !video.videoWidth || video.readyState < 2) return null;
  const c = document.createElement('canvas');
  c.width = 32; c.height = 18;
  const g = c.getContext('2d', { willReadFrequently: true });
  try { g.drawImage(video, 0, 0, c.width, c.height); } catch { return null; }
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let max = 0;
  for (let i = 0; i < d.length; i += 4) max = Math.max(max, d[i], d[i + 1], d[i + 2]);
  return max;
}

/** Lo que dicen las estadísticas WebRTC del vídeo que entra. */
export async function inboundVideo(pc) {
  if (!pc?.getStats) return null;
  const report = await pc.getStats();
  let v = null;
  const codecs = {};
  report.forEach((s) => {
    if (s.type === 'inbound-rtp' && s.kind === 'video') v = s;
    if (s.type === 'codec') codecs[s.id] = s.mimeType;
  });
  if (!v) return { bytes: 0, received: 0, decoded: 0, width: 0, height: 0, codec: '', decoder: '' };
  return {
    bytes: v.bytesReceived || 0,
    received: v.framesReceived || 0,
    decoded: v.framesDecoded || 0,
    width: v.frameWidth || 0,
    height: v.frameHeight || 0,
    codec: String(codecs[v.codecId] || '').replace('video/', ''),
    decoder: v.decoderImplementation || '',
  };
}

/**
 * Diagnóstico de quien mira, unos segundos después de recibir la imagen:
 *  'ok' · 'nodata' (no llega nada: red) · 'decode' (llega pero no se decodifica) · 'black' (llega en negro)
 */
export function classify(stats, brightness) {
  if (!stats) return 'ok';
  if (stats.bytes < 2000) return 'nodata';
  if (stats.decoded === 0) return 'decode';
  if (brightness !== null && brightness < 10) return 'black';
  return 'ok';
}

/** ¿La pista capturada sale completamente negra? Mira varias imágenes durante ~`ms`. */
export async function isTrackBlack(track, { ms = 2500, samples = 4 } = {}) {
  if (!track || track.readyState !== 'live') return false;
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = new MediaStream([track]);
  try { await video.play(); } catch { return false; }
  let black = 0;
  let seen = 0;
  for (let i = 0; i < samples; i++) {
    await new Promise((r) => setTimeout(r, ms / samples));
    const b = frameBrightness(video);
    if (b === null) continue;
    seen++;
    if (b < 10) black++;
  }
  video.srcObject = null;
  return seen >= 2 && black === seen;
}
