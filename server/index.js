// Servidor de señalización de AstroDeck.
// Solo intercambia ofertas/respuestas WebRTC entre AstroIDs; la imagen, el sonido y los archivos
// viajan directamente entre los equipos, cifrados de extremo a extremo.
import { PeerServer } from 'peer';

const port = Number(process.env.PORT || 9000);
const host = process.env.HOST || '0.0.0.0';
const path = process.env.ASTRODECK_PATH || '/';
const key = process.env.ASTRODECK_KEY || 'peerjs';
const ALLOWED = /^astrodeck-v1-\d{9}$/;

const server = PeerServer({
  port,
  host,
  path,
  key,
  proxied: process.env.PROXIED === '1',
  allow_discovery: false,
  alive_timeout: 60000,
  generateClientId: () => `astrodeck-v1-${Math.floor(100000000 + Math.random() * 900000000)}`,
});

server.on('connection', (client) => {
  // Solo aceptamos AstroIDs con el formato de la app.
  if (!ALLOWED.test(client.getId())) {
    try { client.getSocket()?.close(); } catch { /* ya cerrado */ }
    return;
  }
  if (process.env.VERBOSE === '1') console.log('+', client.getId());
});
server.on('disconnect', (client) => { if (process.env.VERBOSE === '1') console.log('-', client.getId()); });

console.log(`AstroDeck server escuchando en ${host}:${port}${path} (key="${key}")`);
