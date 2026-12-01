// Control en Wayland: se prueba contra un portal simulado en un bus D-Bus privado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const dbus = require('dbus-next');
const { PortalInput, isWaylandSession, keysymOf, EVDEV } = require('../../electron/wayland.cjs');
import { startBus, fakePortal } from '../helpers/fake-portal.mjs';

const hasDaemon = spawnSync('dbus-daemon', ['--version']).status === 0;

const until = async (fn, ms = 2000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 10)); } };

test('detecta sesiones Wayland', () => {
  assert.equal(isWaylandSession({ XDG_SESSION_TYPE: 'wayland' }), process.platform === 'linux');
  assert.equal(isWaylandSession({ XDG_SESSION_TYPE: 'x11' }), false);
});

test('keysyms: Latin-1 directo, resto en el rango Unicode', () => {
  assert.equal(keysymOf('a'), 0x61);
  assert.equal(keysymOf('ñ'), 0xf1);
  assert.equal(keysymOf('€'), 0x010020ac);
  assert.equal(keysymOf('\n'), 0xff0d);
  assert.equal(EVDEV.KeyA, 30);
  assert.equal(EVDEV.Enter, 28);
  assert.equal(EVDEV.F12, 88);
});

test('portal RemoteDesktop: sesión, ratón absoluto, clics, rueda, teclado y cierre', { skip: !hasDaemon && 'sin dbus-daemon' }, async () => {
  const { proc, address } = await startBus();
  const tokenFile = path.join(os.tmpdir(), `astrodeck-token-${process.pid}`);
  try {
    const portal = await fakePortal(address);
    const input = new PortalInput({ dbus, busAddress: address, tokenFile });
    assert.equal(await input.probe(), true, 'el portal anuncia ratón');
    assert.equal(await input.start(), true, 'la sesión del portal arranca');
    assert.equal(fs.readFileSync(tokenFile, 'utf8'), 'token-123', 'se guarda el permiso para la próxima vez');
    const sel = portal.calls.find((c) => c.member === 'SelectDevices');
    assert.equal(sel.body[1].types.value, 3);
    assert.equal(sel.body[1].persist_mode.value, 2);

    input.handle({ t: 'mm', x: 0.5, y: 0.5 });
    input.handle({ t: 'md', b: 'left', x: 1, y: 1 });
    input.handle({ t: 'mu', b: 'left', x: 1, y: 1 });
    input.handle({ t: 'wh', dx: 0, dy: 2.4 });
    input.handle({ t: 'kd', code: 'KeyA', key: 'a' });
    input.handle({ t: 'ku', code: 'KeyA', key: 'a' });
    input.handle({ t: 'type', text: 'ñ' });
    input.handle({ t: 'combo', keys: ['control', 'c'] });
    await until(() => portal.calls.filter((c) => c.member.startsWith('Notify')).length >= 14);

    const of = (m) => portal.calls.filter((c) => c.member === m).map((c) => c.body.slice(2));
    const abs = of('NotifyPointerMotionAbsolute');
    assert.deepEqual(abs[0], [47, 959.5, 539.5], 'el centro va al centro del flujo 1920×1080');
    assert.deepEqual(abs[1], [47, 1919, 1079]);
    assert.deepEqual(of('NotifyPointerButton'), [[0x110, 1], [0x110, 0]], 'clic izquierdo con BTN_LEFT');
    assert.deepEqual(of('NotifyPointerAxisDiscrete'), [[0, 2]], 'dos muescas de rueda hacia abajo');
    assert.deepEqual(of('NotifyKeyboardKeysym'), [[0xf1, 1], [0xf1, 0]], 'texto con su keysym');
    assert.deepEqual(of('NotifyKeyboardKeycode'), [[30, 1], [30, 0], [29, 1], [46, 1], [46, 0], [29, 0]], 'teclas y atajos con códigos evdev');

    input.handle({ t: 'kd', code: 'ShiftLeft', key: 'Shift' });
    await input.stop();
    await until(() => portal.calls.some((c) => c.member === 'Close'));
    assert.ok(portal.calls.some((c) => c.member === 'NotifyKeyboardKeycode' && c.body[2] === 42 && c.body[3] === 0), 'al terminar se sueltan las teclas pulsadas');

    // Segunda vez: reutiliza el permiso guardado
    await input.start();
    const sel2 = portal.calls.filter((c) => c.member === 'SelectDevices')[1];
    assert.equal(sel2.body[1].restore_token.value, 'token-123');
    await input.stop();
    input.bus?.disconnect();
    portal.bus.disconnect();
  } finally {
    proc.kill();
    fs.rmSync(tokenFile, { force: true });
  }
});

test('si el usuario cancela el diálogo del sistema, no hay control', { skip: !hasDaemon && 'sin dbus-daemon' }, async () => {
  const { proc, address } = await startBus();
  try {
    const portal = await fakePortal(address, { cancel: true });
    const input = new PortalInput({ dbus, busAddress: address });
    assert.equal(await input.start(), false);
    input.handle({ t: 'mm', x: 0.5, y: 0.5 });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(portal.calls.filter((c) => c.member.startsWith('Notify')).length, 0);
    input.bus?.disconnect();
    portal.bus.disconnect();
  } finally {
    proc.kill();
  }
});
