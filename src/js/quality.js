// Calidad del vídeo saliente: límites de tamaño, bitrate y fps (sin dependencias, para poder probarlo).

/** Ajusta bitrate / fps / resolución del vídeo saliente.
 *  `edge` limita el lado largo (en píxeles) para no mandar 4K a un móvil por datos;
 *  `degrade` decide qué se sacrifica cuando falta ancho de banda. */
export const QUALITY = {
  speed: { maxBitrate: 1_500_000, maxFramerate: 30, scale: 1, edge: 1280, degrade: 'maintain-framerate', hint: 'motion' },
  balanced: { maxBitrate: 4_000_000, maxFramerate: 30, scale: 1, edge: 1920, degrade: 'balanced', hint: 'detail' },
  quality: { maxBitrate: 12_000_000, maxFramerate: 60, scale: 1, edge: 0, degrade: 'maintain-resolution', hint: 'detail' },
  auto: { maxBitrate: 8_000_000, maxFramerate: 60, scale: 1, edge: 2560, degrade: 'balanced', hint: 'detail' },
};

/** Modo seguro cuando el otro lado no consigue mostrar la imagen: más pequeña y más ligera. */
export const SAFE_QUALITY = { maxBitrate: 2_500_000, maxFramerate: 30, scale: 1, edge: 1280, degrade: 'balanced', hint: 'detail' };

/** Cuánto hay que reducir una imagen de w×h para que su lado largo no pase de `edge`. */
export function scaleFor(w, h, q, viewerEdge = 0) {
  const long = Math.max(w || 0, h || 0);
  // Nunca más que la pantalla de quien mira (con un mínimo de 1920 para poder hacer zoom).
  const limits = [q.edge, viewerEdge ? Math.max(1920, viewerEdge) : 0].filter((x) => x > 0);
  const edge = limits.length ? Math.min(...limits) : 0;
  const byEdge = edge && long > edge ? long / edge : 1;
  return Math.round(Math.max(q.scale || 1, byEdge) * 100) / 100;
}
