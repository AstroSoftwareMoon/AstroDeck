// Portal de escritorio remoto simulado sobre un bus D-Bus privado (para pruebas).
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const dbus = require('dbus-next');
const { Message, Variant } = dbus;

export async function startBus() {
  const cfg = path.join(os.tmpdir(), `astrodeck-dbus-${process.pid}.conf`);
  const sock = path.join(os.tmpdir(), `astrodeck-dbus-${process.pid}.sock`);
  fs.writeFileSync(cfg, `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig><type>session</type><listen>unix:path=${sock}</listen><auth>EXTERNAL</auth>
<policy context="default"><allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/><allow own="*"/></policy></busconfig>`);
  const proc = spawn('dbus-daemon', [`--config-file=${cfg}`, '--nofork', '--print-address'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const address = await new Promise((resolve) => proc.stdout.once('data', (d) => resolve(String(d).trim())));
  return { proc, address };
}

/** Portal falso: responde como xdg-desktop-portal y apunta cada llamada Notify*. */
export async function fakePortal(address, { cancel = false } = {}) {
  const bus = dbus.sessionBus({ busAddress: address });
  await bus.requestName('org.freedesktop.portal.Desktop', 0);
  const calls = [];
  let n = 0;
  const respond = (msg, results, code = 0) => {
    const sender = msg.sender.slice(1).replace(/\./g, '_');
    const opts = msg.body[msg.body.length - 1];
    const handle = `/org/freedesktop/portal/desktop/request/${sender}/${opts.handle_token.value}`;
    bus.send(Message.newMethodReturn(msg, 'o', [handle]));
    setTimeout(() => bus.send(Message.newSignal(handle, 'org.freedesktop.portal.Request', 'Response', 'ua{sv}', [code, results])), 5);
  };
  bus.addMethodHandler((msg) => {
    if (msg.interface === 'org.freedesktop.DBus.Properties' && msg.member === 'Get') {
      bus.send(Message.newMethodReturn(msg, 'v', [new Variant('u', 3)]));
      return true;
    }
    if (msg.interface === 'org.freedesktop.portal.Session' && msg.member === 'Close') {
      calls.push({ member: 'Close', path: msg.path });
      bus.send(Message.newMethodReturn(msg));
      return true;
    }
    if (!['org.freedesktop.portal.RemoteDesktop', 'org.freedesktop.portal.ScreenCast'].includes(msg.interface)) return false;
    calls.push({ member: msg.member, body: msg.body });
    switch (msg.member) {
      case 'CreateSession': respond(msg, { session_handle: new Variant('s', `/org/freedesktop/portal/desktop/session/x/s${++n}`) }); return true;
      case 'SelectDevices': respond(msg, {}); return true;
      case 'SelectSources': respond(msg, {}); return true;
      case 'Start':
        if (cancel) { respond(msg, {}, 1); return true; }
        respond(msg, {
          devices: new Variant('u', 3),
          restore_token: new Variant('s', 'token-123'),
          streams: new Variant('a(ua{sv})', [[47, { position: new Variant('(ii)', [0, 0]), size: new Variant('(ii)', [1920, 1080]) }]]),
        });
        return true;
      default:
        bus.send(Message.newMethodReturn(msg));
        return true;
    }
  });
  return { bus, calls };
}

