// Wake-on-LAN: "paquete mágico" (6 × 0xFF + 16 × MAC) enviado por UDP a la difusión de la red local.
const dgram = require('node:dgram');
const os = require('node:os');

const MAC_RE = /^([0-9a-f]{2})[:-]?([0-9a-f]{2})[:-]?([0-9a-f]{2})[:-]?([0-9a-f]{2})[:-]?([0-9a-f]{2})[:-]?([0-9a-f]{2})$/i;

/** Normaliza "AA-BB-CC-DD-EE-FF", "aabbccddeeff"… a "aa:bb:cc:dd:ee:ff". Devuelve null si no es válida. */
function parseMac(text) {
  const m = MAC_RE.exec(String(text || '').trim());
  if (!m) return null;
  const mac = m.slice(1).join(':').toLowerCase();
  return mac === '00:00:00:00:00:00' || mac === 'ff:ff:ff:ff:ff:ff' ? null : mac;
}

function magicPacket(mac) {
  const norm = parseMac(mac);
  if (!norm) throw new Error('MAC no válida');
  const bytes = Buffer.from(norm.replace(/:/g, ''), 'hex');
  const buf = Buffer.alloc(102, 0xff);
  for (let i = 0; i < 16; i++) bytes.copy(buf, 6 + i * 6);
  return buf;
}

function broadcastOf(address, netmask) {
  const a = address.split('.').map(Number);
  const m = netmask.split('.').map(Number);
  if (a.length !== 4 || m.length !== 4 || a.some(Number.isNaN) || m.some(Number.isNaN)) return null;
  return a.map((x, i) => (x | (~m[i] & 255)) & 255).join('.');
}

const isIPv4 = (x) => x.family === 'IPv4' || x.family === 4;

/** Tarjetas de red de este equipo (para que otros puedan despertarlo más tarde). */
function localNetwork() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const x of list || []) {
      if (!isIPv4(x) || x.internal) continue;
      const mac = parseMac(x.mac);
      if (!mac) continue;
      if (/^(docker|br-|veth|virbr|vmnet|vbox|zt|tailscale|utun|lo)/i.test(name)) continue;
      out.push({ iface: name, mac, address: x.address, broadcast: broadcastOf(x.address, x.netmask) });
    }
  }
  return out;
}

/** Envía el paquete mágico varias veces a todas las direcciones de difusión útiles. */
function wake(mac, extraBroadcasts = []) {
  const packet = magicPacket(mac);
  const targets = new Set(['255.255.255.255']);
  for (const n of localNetwork()) if (n.broadcast) targets.add(n.broadcast);
  for (const b of extraBroadcasts || []) if (/^\d{1,3}(\.\d{1,3}){3}$/.test(String(b))) targets.add(String(b));
  return new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    let sent = 0;
    sock.on('error', () => { try { sock.close(); } catch { /* */ } resolve(sent); });
    sock.bind(() => {
      sock.setBroadcast(true);
      const jobs = [];
      for (let round = 0; round < 3; round++) {
        for (const host of targets) {
          for (const port of [9, 7]) {
            jobs.push(new Promise((r) => sock.send(packet, port, host, (err) => { if (!err) sent++; r(); })));
          }
        }
      }
      Promise.all(jobs).then(() => { try { sock.close(); } catch { /* */ } resolve(sent); });
    });
  });
}

module.exports = { parseMac, magicPacket, broadcastOf, localNetwork, wake };
