import { test } from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const wol = require('../../electron/wol.cjs');

test('parseMac acepta formatos habituales y rechaza basura', () => {
  assert.equal(wol.parseMac('AA-BB-CC-DD-EE-0F'), 'aa:bb:cc:dd:ee:0f');
  assert.equal(wol.parseMac('aabbccddee0f'), 'aa:bb:cc:dd:ee:0f');
  assert.equal(wol.parseMac('aa:bb:cc:dd:ee'), null);
  assert.equal(wol.parseMac('00:00:00:00:00:00'), null);
  assert.equal(wol.parseMac('zz:bb:cc:dd:ee:ff'), null);
});

test('el paquete mágico tiene 6×FF y 16 repeticiones de la MAC', () => {
  const p = wol.magicPacket('01:23:45:67:89:ab');
  assert.equal(p.length, 102);
  assert.deepEqual([...p.subarray(0, 6)], [255, 255, 255, 255, 255, 255]);
  for (let i = 0; i < 16; i++) assert.equal(p.subarray(6 + i * 6, 12 + i * 6).toString('hex'), '0123456789ab');
});

test('dirección de difusión a partir de IP y máscara', () => {
  assert.equal(wol.broadcastOf('192.168.1.37', '255.255.255.0'), '192.168.1.255');
  assert.equal(wol.broadcastOf('10.4.5.6', '255.255.0.0'), '10.4.255.255');
});

test('wake() envía el paquete por UDP', async (t) => {
  const sock = dgram.createSocket('udp4');
  const ok = await new Promise((r) => { sock.once('error', () => r(false)); sock.bind(9, '127.0.0.1', () => r(true)); });
  if (!ok) { t.skip('sin permiso para el puerto 9'); return; }
  const got = new Promise((r) => sock.once('message', (m) => r(m)));
  const sent = await wol.wake('01:23:45:67:89:ab', ['127.0.0.1']);
  const msg = await got;
  sock.close();
  assert.ok(sent > 0);
  assert.equal(msg.length, 102);
});
