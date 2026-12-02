// Vista de sesión: ver y controlar el equipo remoto.
import { icon } from './icons.js';
import { t } from './i18n.js';
import { store, formatId, pickColor } from './store.js';
import { esc, h, toast, popMenu, initials, duration, chime } from './ui.js';
import { isTouch, platform } from './platform.js';
import { Ink } from './ink.js';
import { formatBytes } from './files.js';
import { sendToPrint, receivePrintJob } from './print.js';
import { inboundVideo, frameBrightness, classify } from './videocheck.js';

const MOD_CODES = new Set(['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight']);
const INK_COLORS = ['#FF0A9C', '#00E0A4', '#FFD60A', '#00B2FF', '#FFFFFF'];

export class SessionView {
  constructor(app, viewer, mgr, pane) {
    this.app = app;
    this.viewer = viewer;
    this.mgr = mgr;
    this.root = pane;
    this.userMuted = false;
    this.drawer = null;
    this.unread = 0;
    this.files = new Map();

    viewer.on('state', (s) => { this._onState(s); mgr.changed(); });
    viewer.on('code', (code) => this._setCode(code));
    viewer.on('stream', (stream) => this._onStream(stream));
    viewer.on('chat', (m) => this._onChat(m));
    viewer.on('perms', () => this._renderBar());
    viewer.on('screen', () => this._renderBar());
    viewer.on('clipboard', async (text) => {
      if (await platform.clipboardWrite(text)) toast(t('sess.clipRecv'), 'ok', 1600);
    });
    viewer.on('file', (item) => this._onFile(item));
    viewer.on('files-denied', () => toast(t('files.denied'), 'err'));
    viewer.on('print', (item) => receivePrintJob(item, viewer.s?.remoteName || formatId(this.remoteId)));
    viewer.on('ended', (reason, s) => this._onEnded(reason, s));
    viewer.on('warn', (reason) => { if (reason === 'capture-black') this._videoHelp('capture-black'); });
  }

  open(remoteId) {
    this.remoteId = remoteId;
    this.unread = 0;
    this.files.clear();
    this.drawMode = false;
    this.fill = false;
    this.zoom = { z: 1, x: 0, y: 0 };
    this.root.innerHTML = '';
    this.stage = h(`<div class="stage"></div>`);
    this.root.append(this.stage);
    this._renderState({ state: 'connecting', remoteId });
    this.viewer.connect(remoteId);
  }

  /** ¿Es la pestaña que se ve ahora mismo? */
  get front() { return this.mgr.active === this && this.mgr.visible; }

  onFocusTab() {
    this._applyMute();
    requestAnimationFrame(() => this._layoutInk());
    if (this.bar) this._showBar(true);
  }

  onBlurTab() {
    this._releaseHeld();
    this._applyMute();
    this.root.querySelectorAll('.menu').forEach((m) => m.remove());
  }

  /** Solo suena la pestaña visible (y solo si el usuario no la ha silenciado). */
  _applyMute() {
    if (!this.video) return;
    this.video.muted = this.userMuted || !this.front;
  }

  // ---------- Estados previos a la imagen ----------
  _onState(s) {
    if (s.state === 'live') return;
    this._renderState(s);
  }

  _renderState(s) {
    this.stateEl?.remove();
    const name = s.remoteName && s.remoteName !== s.remoteId ? s.remoteName : formatId(s.remoteId);
    let body;
    if (s.state === 'connecting') {
      body = `<div class="spinner"></div><h3>${esc(t('conn.connecting', { id: formatId(s.remoteId) }))}</h3><p class="muted">${t('home.connectHint')}</p>`;
    } else if (s.state === 'waiting') {
      const pw = s.hello?.unattended ? `
        <div class="pw-box" style="margin-top:18px;text-align:left">
          <div class="tiny">${t('conn.havePassword')}</div>
          <div class="pw-row"><input type="password" class="field" id="sess-pw" placeholder="${t('settings.password')}" autocomplete="current-password" /><button class="btn btn-primary btn-sm" id="sess-pw-go">${t('conn.enter')}</button></div>
          <label class="check"><input type="checkbox" id="sess-pw-rem" /> ${t('conn.remember')}</label>
        </div>` : '';
      body = `<div class="spinner"></div><h3>${esc(name)}</h3><p class="muted">${t('conn.waiting')}<br>${t('conn.waitingHint')}</p>
        <div class="code-box" style="justify-content:center"><span class="tiny">${t('req.code')}</span><span class="moon-code" data-code>${this.code ? this.code.join('') : '· · · ·'}</span></div>${pw}`;
    } else {
      body = `<div class="spinner"></div><h3>${esc(name)}</h3><p class="muted">${t('conn.waitingHint')}</p>`;
    }
    this.stateEl = h(`<div class="sess-state"><div class="card">${body}
      <div class="modal-actions"><button class="btn btn-ghost" data-cancel>${t('conn.cancel')}</button></div></div></div>`);
    this.stateEl.querySelector('[data-cancel]').addEventListener('click', () => this.viewer.disconnect('user'));
    const go = this.stateEl.querySelector('#sess-pw-go');
    if (go) {
      const submit = async () => {
        const pw = this.stateEl.querySelector('#sess-pw').value;
        if (!pw) return;
        go.disabled = true;
        await this.viewer.loginWithPassword(pw, this.stateEl.querySelector('#sess-pw-rem').checked);
      };
      go.addEventListener('click', submit);
      this.stateEl.querySelector('#sess-pw').addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    }
    this.root.append(this.stateEl);
  }

  _setCode(code) {
    this.code = code;
    this.root.querySelectorAll('[data-code]').forEach((el) => { el.textContent = code ? code.join('') : '—'; });
  }

  // ---------- Imagen en directo ----------
  _onStream(stream) {
    const s = this.viewer.s;
    this.stateEl?.remove();
    this.stateEl = null;
    chime('in');
    this.stage.innerHTML = '';
    this.video = h(`<video autoplay playsinline></video>`);
    this.video.srcObject = stream;
    this._applyMute();
    const video = this.video;
    video.play().catch(() => {
      if (this.video !== video) return; // la sesión ya se cerró
      video.muted = true; this.userMuted = true; video.play().catch(() => {}); this._renderBar();
    });
    this.inkCanvas = h(`<canvas class="draw-layer"></canvas>`);
    this.ink = new Ink(this.inkCanvas);
    this.touchCursor = h(`<div class="touch-cursor" hidden></div>`);
    this.stage.append(this.video, this.inkCanvas, this.touchCursor);
    this.stage.classList.toggle('control', !!s.perms.control && !isTouch);
    this.cursor = { x: 0.5, y: 0.5 };

    this.bar = h(`<div class="sess-bar glass"></div>`);
    this.handle = h(`<button class="bar-handle" aria-label="menu"><i></i></button>`);
    this.handle.addEventListener('click', () => this._showBar(true));
    this.root.append(this.bar, this.handle);
    this._renderBar();
    this._bindInput();
    this._layoutInk();
    this.video.addEventListener('loadedmetadata', () => this._layoutInk());
    this.resizeObs = new ResizeObserver(() => this._layoutInk());
    this.resizeObs.observe(this.stage);
    this._showBar(true);
    this.mgr.changed();
    this.viewer.quality(store.get().quality);
    this.timer = setInterval(() => this._tick(), 1000);
    setTimeout(() => this._snapshotThumb(), 2500);
    this._watchVideo();
  }

  /** Vigila los primeros segundos: si la imagen no llega o sale en negro, pide un arreglo y, si no basta, lo explica. */
  async _watchVideo() {
    const video = this.video;
    const pc = this.viewer.s?.call?.peerConnection;
    let asked = false;
    for (const wait of [5000, 5000, 6000, 8000]) {
      await new Promise((r) => setTimeout(r, wait));
      if (this.video !== video || !this.viewer.s) return;
      const st = await inboundVideo(pc).catch(() => null);
      const verdict = classify(st, frameBrightness(video));
      this.lastVideoCheck = { verdict, ...st };
      if (verdict === 'ok') { this._videoHelp(null); return; }
      if (!asked && verdict !== 'nodata') { asked = true; this.viewer.requestFix(verdict); continue; }
      this._videoHelp(verdict, st);
    }
  }

  /** Mensaje sobre la imagen cuando no se ve nada (null = quitarlo). */
  _videoHelp(kind, st = this.lastVideoCheck) {
    this.helpEl?.remove();
    this.helpEl = null;
    if (!kind || !this.stage) return;
    const detail = st ? `${st.codec || '—'} · ${st.width || 0}×${st.height || 0} · ${formatBytes(st.bytes || 0)} · ${st.decoded || 0} fr${st.decoder ? ` · ${st.decoder}` : ''}` : '';
    this.helpEl = h(`<div class="video-help glass" role="alert">
      <b>${icon('info', 18)} ${t(`vhelp.${kind}`)}</b>
      <p>${t(`vhelp.${kind}.d`)}</p>
      ${detail ? `<small>${esc(detail)}</small>` : ''}
      <div class="modal-actions"><button class="btn btn-ghost btn-sm" data-wait>${t('vhelp.wait')}</button><button class="btn btn-primary btn-sm" data-retry>${t('vhelp.retry')}</button></div>
    </div>`);
    this.helpEl.querySelector('[data-wait]').addEventListener('click', () => { this.helpEl?.remove(); this.helpEl = null; });
    this.helpEl.querySelector('[data-retry]').addEventListener('click', () => {
      this.helpEl?.remove(); this.helpEl = null;
      this.viewer.requestFix('retry');
      this._watchVideo();
    });
    this.stage.append(this.helpEl);
  }

  _tick() {
    const s = this.viewer.s;
    if (!s) return;
    const el = this.bar?.querySelector('[data-elapsed]');
    if (el) el.textContent = `${formatId(s.remoteId)} · ${duration(Date.now() - s.startedAt)}`;
    if (this.hud) {
      this.viewer.stats().then((st) => {
        if (!st || !this.hud) return;
        this.hud.innerHTML = `
          <span>${t('sess.p2p').split(' ')[0]}</span><b>${st.relay ? t('sess.relay') : t('sess.p2p')}</b>
          <span>Ping</span><b>${st.rtt != null ? `${st.rtt} ms` : '—'}</b>
          <span>FPS</span><b>${st.fps}</b>
          <span>Bitrate</span><b>${(st.kbps / 1000).toFixed(1)} Mbps</b>
          <span>Res.</span><b>${st.width}×${st.height}</b>
          <span>Lost</span><b>${st.lost}</b>`;
      });
    }
  }

  _renderBar() {
    const s = this.viewer.s;
    if (!this.bar || !s) return;
    const fav = store.favorite(s.remoteId);
    const touch = isTouch;
    const android = s.remoteOs === 'Android';
    const btn = (act, ic, title, extra = '') => `<button class="icon-btn ${extra}" data-act="${act}" title="${esc(title)}" aria-label="${esc(title)}">${icon(ic, 20)}</button>`;
    this.bar.innerHTML = `
      <div class="sess-who">
        <div class="avatar" style="--c:${pickColor(s.remoteId)}">${initials(s.remoteName)}</div>
        <div><b>${esc(s.remoteName)}</b><small data-elapsed>${formatId(s.remoteId)}</small></div>
      </div>
      <div class="sess-scroll">
        ${btn('code', 'moon', `${t('sess.code')}: ${this.code ? this.code.join('') : ''}`)}
        <span class="sep"></span>
        ${btn('quality', 'gauge', t('sess.quality'))}
        ${touch ? '' : btn('fit', this.fill ? 'shrink' : 'fit', this.fill ? t('sess.fit') : t('sess.fill'), this.fill ? 'on' : '')}
        ${s.screens?.length > 1 ? btn('screens', 'layers', t('sess.screens')) : ''}
        ${android && s.perms.control ? `${btn('a-back', 'back', t('android.back'))}${btn('a-home', 'circle', t('android.home'))}${btn('a-recents', 'square', t('android.recents'))}` : ''}
        ${s.perms.control && !touch && !android ? btn('keys', 'keyboard', t('sess.keys')) : ''}
        ${touch && s.perms.control && !android ? btn('touchmode', store.get().touchMode === 'direct' ? 'hand' : 'mouse', t('sess.mouse')) : ''}
        ${touch && s.perms.control ? btn('softkbd', 'keyboard', t('sess.keyboard'), this.keysBar ? 'on' : '') : ''}
        ${s.perms.draw ? btn('draw', 'pen', t('sess.draw'), this.drawMode ? 'on' : '') : ''}
        ${s.perms.clipboard ? btn('clip', 'clipboard', t('sess.clipboard')) : ''}
        ${btn('shot', 'camera', t('sess.screenshot'))}
        ${btn('rec', 'record', this.rec ? t('sess.recording') : t('sess.record'), this.rec ? 'rec-dot' : '')}
        <span class="sep"></span>
        <button class="icon-btn" data-act="chat" title="${t('sess.chat')}">${icon('chat', 20)}${this.unread ? `<span class="badge-dot">${this.unread}</span>` : ''}</button>
        ${s.perms.files ? btn('files', 'folder', t('sess.files')) : ''}
        ${s.perms.files ? btn('print', 'printer', t('print.remote')) : ''}
        ${btn('stats', 'signal', t('sess.stats'), this.hud ? 'on' : '')}
        ${btn('sound', this.userMuted ? 'mute' : 'volume', t('sess.audio'))}
        ${btn('fav', fav ? 'starFill' : 'star', t('sess.addFav'), fav ? 'accent' : '')}
        ${btn('full', document.fullscreenElement ? 'shrink' : 'expand', t('sess.fullscreen'))}
      </div>
      <span class="sep"></span>
      ${btn('bye', 'power', t('sess.disconnect'), 'disc')}`;
    this.bar.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); this._action(b.dataset.act, b); }));
    this.stage.classList.toggle('control', !!s.perms.control && !isTouch && !this.drawMode);
    // Android no dibuja puntero en la imagen: mostramos el nuestro.
    this.stage.classList.toggle('show-cursor', android);
    this.stage.classList.toggle('draw', !!this.drawMode);
  }

  _showBar(sticky = false) {
    if (!this.bar) return;
    this.bar.classList.remove('hide');
    this.handle.hidden = true;
    if (this.front) this.mgr.peekDock(sticky ? 4000 : 2500);
    clearTimeout(this.barTimer);
    if (!isTouch || !sticky) {
      this.barTimer = setTimeout(() => {
        if (this.bar.matches(':hover') || document.querySelector('.menu')) return this._showBar();
        this.bar.classList.add('hide');
        this.handle.hidden = false;
      }, sticky ? 4000 : 2500);
    }
  }

  async _action(act, el) {
    const s = this.viewer.s;
    if (!s) return;
    switch (act) {
      case 'bye': this.viewer.disconnect('user'); break;
      case 'code': toast(`${t('sess.code')}: ${this.code ? this.code.join(' ') : '—'}`, 'info', 5000); break;
      case 'quality': {
        const cur = this.quality || store.get().quality;
        popMenu(el, [{ title: t('sess.quality') }, ...['auto', 'speed', 'balanced', 'quality'].map((q) => ({
          label: t(`sess.q.${q}`), icon: { auto: 'sparkle', speed: 'bolt', balanced: 'gauge', quality: 'eye' }[q], on: cur === q,
          action: () => { this.quality = q; this.viewer.quality(q); },
        }))], this.root);
        break;
      }
      case 'fit':
        this.fill = !this.fill;
        this.stage.classList.toggle('fill', this.fill);
        this._renderBar(); this._layoutInk();
        break;
      case 'screens':
        popMenu(el, [{ title: t('sess.screens') }, ...s.screens.map((x, i) => ({
          label: x.name || `${i + 1}`, icon: 'monitor', on: x.id === s.screen, action: () => this.viewer.switchScreen(x.id),
        }))], this.root);
        break;
      case 'keys': {
        const isMac = /Mac/.test(s.remoteOs || '');
        const meta = isMac ? 'command' : 'command';
        const combos = [
          ['Esc', ['escape']], ['Tab', ['tab']], [isMac ? '⌘ Cmd' : '⊞ Win', [meta]],
          ['Alt + Tab', ['alt', 'tab']], ['Alt + F4', ['alt', 'f4']],
          [isMac ? '⌘ + Space' : 'Win + D', isMac ? ['command', 'space'] : ['command', 'd']],
          [isMac ? '⌥⌘ Esc' : 'Ctrl + Shift + Esc', isMac ? ['alt', 'command', 'escape'] : ['control', 'shift', 'escape']],
          [isMac ? '⌘ C' : 'Ctrl + C', [isMac ? 'command' : 'control', 'c']], [isMac ? '⌘ V' : 'Ctrl + V', [isMac ? 'command' : 'control', 'v']],
          [isMac ? '⌘ Z' : 'Ctrl + Z', [isMac ? 'command' : 'control', 'z']], ['Impr Pant', ['printscreen']],
        ];
        popMenu(el, [{ title: t('sess.keys') }, ...combos.map(([label, keys]) => ({ label, icon: 'keyboard', action: () => this.viewer.input({ t: 'combo', keys }) }))], this.root);
        break;
      }
      case 'touchmode': {
        const next = store.get().touchMode === 'direct' ? 'trackpad' : 'direct';
        store.set({ touchMode: next });
        toast(`${t('sess.mouse')}: ${t(`sess.mouse.${next}`)}`);
        this._renderBar();
        this._placeTouchCursor();
        break;
      }
      case 'softkbd': this._toggleKeysBar(); break;
      case 'a-back': this.viewer.input({ t: 'combo', keys: ['android_back'] }); break;
      case 'a-home': this.viewer.input({ t: 'combo', keys: ['android_home'] }); break;
      case 'a-recents': this.viewer.input({ t: 'combo', keys: ['android_recents'] }); break;
      case 'draw':
        this.drawMode = !this.drawMode;
        this._renderBar();
        this._toggleInkPalette();
        break;
      case 'clip':
        popMenu(el, [{ title: t('sess.clipboard') }, {
          label: '→ ' + formatId(s.remoteId), icon: 'upload', action: async () => {
            const text = await platform.clipboardRead();
            if (text) { this.viewer.sendClipboard(text); toast(t('sess.clipSent'), 'ok', 1600); }
          },
        }, { label: '← ' + t('common.you'), icon: 'download', action: () => this.viewer.requestClipboard() }], this.root);
        break;
      case 'shot': this._screenshot(); break;
      case 'rec': this._toggleRecord(); break;
      case 'chat': this._openDrawer('chat'); break;
      case 'files': this._openDrawer('files'); break;
      case 'print': sendToPrint(el, this.root, s.printers, (files, opts) => { const ok = this.viewer.sendFiles(files, opts); if (ok) this._openDrawer('files'); return ok; }); break;
      case 'stats':
        if (this.hud) { this.hud.remove(); this.hud = null; } else { this.hud = h(`<div class="hud glass"></div>`); this.root.append(this.hud); this._tick(); }
        this._renderBar();
        break;
      case 'sound':
        this.userMuted = !this.userMuted;
        this._applyMute();
        this._renderBar();
        break;
      case 'fav':
        if (store.favorite(s.remoteId)) store.removeFavorite(s.remoteId);
        else { store.upsertFavorite({ id: s.remoteId, alias: s.remoteName, thumb: s.thumb }); toast(t('book.added'), 'ok'); }
        this._renderBar();
        break;
      case 'full':
        if (document.fullscreenElement) await document.exitFullscreen();
        else await this.mgr.root.requestFullscreen?.().catch(() => {});
        setTimeout(() => this._renderBar(), 200);
        break;
      default: break;
    }
  }

  // ---------- Coordenadas ----------
  /** Rectángulo real del contenido del vídeo en pantalla (descontando las bandas negras). */
  _contentRect() {
    const v = this.video;
    if (!v?.videoWidth) return null;
    const r = v.getBoundingClientRect();
    const sc = Math.min(r.width / v.videoWidth, r.height / v.videoHeight);
    const w = v.videoWidth * sc; const hgt = v.videoHeight * sc;
    return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - hgt) / 2, width: w, height: hgt };
  }

  _norm(clientX, clientY) {
    const r = this._contentRect();
    if (!r) return null;
    const x = (clientX - r.left) / r.width; const y = (clientY - r.top) / r.height;
    return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)), inside: x >= 0 && x <= 1 && y >= 0 && y <= 1 };
  }

  _layoutInk() {
    const r = this._contentRect();
    if (!r || !this.inkCanvas) return;
    const sr = this.stage.getBoundingClientRect();
    Object.assign(this.inkCanvas.style, {
      left: `${r.left - sr.left + this.stage.scrollLeft}px`, top: `${r.top - sr.top + this.stage.scrollTop}px`, width: `${r.width}px`, height: `${r.height}px`,
    });
    this._placeTouchCursor();
  }

  // ---------- Entrada ----------
  _bindInput() {
    const stage = this.stage;
    let raf = 0; let pendingMove = null;
    const sendMove = () => { raf = 0; if (pendingMove) { this.viewer.input({ t: 'mm', ...pendingMove }); pendingMove = null; } };
    this.held = new Set();
    let stroke = null; let strokeBuf = []; let strokeTimer = 0;
    const flushStroke = (end = false) => {
      if (!stroke) return;
      const msg = { id: stroke.id, color: stroke.color, pts: strokeBuf, end };
      strokeBuf = [];
      this.ink.apply(msg);
      this.viewer.draw(msg);
      if (end) stroke = null;
    };

    // Ratón y lápiz (en táctil lo gestiona _touch)
    stage.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return this._touch.down(e);
      const p = this._norm(e.clientX, e.clientY);
      if (!p?.inside) return;
      stage.setPointerCapture(e.pointerId);
      if (this.drawMode) {
        stroke = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, color: this.inkColor || INK_COLORS[0] };
        strokeBuf = [[p.x, p.y]];
        strokeTimer = setInterval(() => flushStroke(false), 40);
        return;
      }
      e.preventDefault();
      this.video.focus?.();
      this.viewer.input({ t: 'md', b: ['left', 'middle', 'right'][e.button] || 'left', x: p.x, y: p.y });
    });
    stage.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return this._touch.move(e);
      if (e.clientY < 70) this._showBar();
      else if (e.clientY > window.innerHeight - 70) this.mgr.peekDock();
      const p = this._norm(e.clientX, e.clientY);
      if (!p) return;
      if (this.drawMode) { if (stroke) strokeBuf.push([p.x, p.y]); return; }
      if (!p.inside) return;
      pendingMove = { x: p.x, y: p.y };
      if (!raf) raf = requestAnimationFrame(sendMove);
    });
    stage.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'touch') return this._touch.up(e);
      if (this.drawMode) { clearInterval(strokeTimer); if (stroke) { strokeBuf.push(...[]); flushStroke(true); } return; }
      const p = this._norm(e.clientX, e.clientY);
      if (!p) return;
      this.viewer.input({ t: 'mu', b: ['left', 'middle', 'right'][e.button] || 'left', x: p.x, y: p.y });
    });
    stage.addEventListener('pointercancel', (e) => { if (e.pointerType === 'touch') this._touch.cancel(e); });
    stage.addEventListener('contextmenu', (e) => e.preventDefault());
    let wheelAcc = { x: 0, y: 0 }; let wheelRaf = 0;
    stage.addEventListener('wheel', (e) => {
      if (this.fill && !this.viewer.s?.perms.control) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 1 / 3 : e.deltaMode === 2 ? 3 : 1 / 100;
      wheelAcc.x += e.deltaX * unit; wheelAcc.y += e.deltaY * unit;
      if (!wheelRaf) wheelRaf = requestAnimationFrame(() => {
        wheelRaf = 0;
        this.viewer.input({ t: 'wh', dx: +wheelAcc.x.toFixed(2), dy: +wheelAcc.y.toFixed(2) });
        wheelAcc = { x: 0, y: 0 };
      });
    }, { passive: false });

    // Teclado
    this.onKey = (e) => {
      if (!this.front || !this.viewer.s || this.viewer.s.state !== 'live') return;
      const tgt = e.target;
      // Ctrl + Alt + ← / → cambia de pestaña sin mandar nada al equipo remoto.
      if (e.ctrlKey && e.altKey && (e.code === 'ArrowLeft' || e.code === 'ArrowRight') && this.mgr.count > 1) {
        e.preventDefault();
        if (e.type === 'keydown') this.mgr.cycle(e.code === 'ArrowLeft' ? -1 : 1);
        return;
      }
      if (tgt.closest?.('.drawer, .modal, .menu') || (tgt.tagName === 'INPUT' && !tgt.classList.contains('kbd-proxy')) || tgt.tagName === 'TEXTAREA') return;
      if (tgt.classList?.contains('kbd-proxy') && e.key === 'Unidentified') return;
      if (!this.viewer.s.perms.control) return;
      e.preventDefault();
      const down = e.type === 'keydown';
      const mods = { ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey };
      if (MOD_CODES.has(e.code)) {
        if (down) { if (e.repeat) return; this.held.add(e.code); } else this.held.delete(e.code);
        this.viewer.input({ t: down ? 'kd' : 'ku', code: e.code, key: e.key });
        return;
      }
      const printable = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !(e.altKey && !e.getModifierState?.('AltGraph'));
      if (printable || (e.key.length === 1 && e.getModifierState?.('AltGraph'))) {
        if (down) this.viewer.input({ t: 'type', text: e.key });
        return;
      }
      this.viewer.input({ t: down ? 'kd' : 'ku', code: e.code, key: e.key, mods });
    };
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('keyup', this.onKey, true);
    this.onBlur = () => this._releaseHeld();
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onBlur);

    // Arrastrar archivos sobre la sesión
    let dragDepth = 0; let cover = null;
    this.root.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
      if (dragDepth++ === 0 && this.viewer.s?.perms.files) { cover = h(`<div class="drop-cover">${icon('upload', 40)}&nbsp;${t('sess.dropFiles')}</div>`); this.root.append(cover); }
    });
    this.root.addEventListener('dragover', (e) => e.preventDefault());
    this.root.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; cover?.remove(); } });
    this.root.addEventListener('drop', (e) => {
      e.preventDefault(); dragDepth = 0; cover?.remove();
      const files = [...(e.dataTransfer?.files || [])];
      if (files.length && this.viewer.sendFiles(files)) this._openDrawer('files');
    });

    this._touch = this._touchController();
  }

  _releaseHeld() {
    for (const code of this.held || []) this.viewer.input({ t: 'ku', code, key: '' });
    this.held?.clear();
  }

  /** Gestos táctiles: trackpad o toque directo, dos dedos = desplazar/clic derecho, pellizco = zoom local. */
  _touchController() {
    const pts = new Map();
    let g = null; let lastTap = 0; let longTimer = 0;
    const sens = 1.6;
    const viewer = this.viewer;
    const mode = () => this._touchMode();
    const click = (b, x, y) => { viewer.input({ t: 'mm', x, y }); viewer.input({ t: 'md', b, x, y }); viewer.input({ t: 'mu', b, x, y }); };
    const applyZoom = () => {
      const { z, x, y } = this.zoom;
      this.video.style.transform = z === 1 ? '' : `translate(${x}px, ${y}px) scale(${z})`;
      this._layoutInk();
    };
    const clampPan = () => {
      const r = this.stage.getBoundingClientRect();
      const z = this.zoom.z;
      this.zoom.x = Math.min(0, Math.max(r.width - r.width * z, this.zoom.x));
      this.zoom.y = Math.min(0, Math.max(r.height - r.height * z, this.zoom.y));
    };
    return {
      down: (e) => {
        e.preventDefault();
        this.stage.setPointerCapture(e.pointerId);
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
        if (this.drawMode) return this._touchDrawStart(e);
        if (pts.size === 1) {
          const now = Date.now();
          g = { type: 'one', t0: now, moved: false, drag: false };
          if (mode() === 'trackpad' && now - lastTap < 280) {
            g.drag = true;
            viewer.input({ t: 'md', b: 'left', ...this.cursor });
            this.touchCursor.classList.add('down');
          }
          if (mode() === 'direct') {
            const p = this._norm(e.clientX, e.clientY);
            if (p?.inside) { this.cursor = { x: p.x, y: p.y }; this._placeTouchCursor(); }
          }
          clearTimeout(longTimer);
          longTimer = setTimeout(() => {
            if (g?.type === 'one' && !g.moved && !g.drag) {
              if (mode() === 'direct') { g.drag = true; viewer.input({ t: 'md', b: 'left', ...this.cursor }); this.touchCursor.classList.add('down'); navigator.vibrate?.(15); }
              else { click('right', this.cursor.x, this.cursor.y); g.done = true; navigator.vibrate?.(15); }
            }
          }, 480);
        } else if (pts.size === 2) {
          clearTimeout(longTimer);
          if (g?.drag) viewer.input({ t: 'mu', b: 'left', ...this.cursor });
          const [a, b] = [...pts.values()];
          g = { type: 'two', t0: Date.now(), d0: Math.hypot(a.x - b.x, a.y - b.y), m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, z0: { ...this.zoom }, mode: null, acc: 0, moved: false };
        }
      },
      move: (e) => {
        const p = pts.get(e.pointerId);
        if (!p) return;
        const dx = e.clientX - p.x; const dy = e.clientY - p.y;
        p.x = e.clientX; p.y = e.clientY;
        if (this.drawMode) return this._touchDrawMove(e);
        if (!g) return;
        if (g.type === 'one') {
          if (Math.hypot(p.x - p.sx, p.y - p.sy) > 8) { g.moved = true; clearTimeout(longTimer); }
          if (mode() === 'trackpad') {
            const r = this._contentRect();
            if (!r) return;
            this.cursor.x = Math.min(1, Math.max(0, this.cursor.x + (dx * sens) / r.width * this.zoom.z));
            this.cursor.y = Math.min(1, Math.max(0, this.cursor.y + (dy * sens) / r.height * this.zoom.z));
          } else {
            const n = this._norm(e.clientX, e.clientY);
            if (!n) return;
            this.cursor = { x: n.x, y: n.y };
          }
          this._placeTouchCursor();
          viewer.input({ t: 'mm', ...this.cursor });
        } else if (g.type === 'two' && pts.size === 2) {
          const [a, b] = [...pts.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          if (!g.mode) {
            if (Math.abs(d - g.d0) > 28) g.mode = 'pinch';
            else if (Math.hypot(m.x - g.m0.x, m.y - g.m0.y) > 10) g.mode = 'scroll';
          }
          if (g.mode) g.moved = true;
          if (g.mode === 'pinch') {
            const z = Math.min(4, Math.max(1, g.z0.z * (d / g.d0)));
            const sr = this.stage.getBoundingClientRect();
            const cx = g.m0.x - sr.left; const cy = g.m0.y - sr.top;
            this.zoom.z = z;
            this.zoom.x = cx - ((cx - g.z0.x) * z) / g.z0.z + (m.x - g.m0.x);
            this.zoom.y = cy - ((cy - g.z0.y) * z) / g.z0.z + (m.y - g.m0.y);
            clampPan(); applyZoom();
          } else if (g.mode === 'scroll') {
            g.acc += -dy / 2 / 40;
            if (Math.abs(g.acc) >= 0.5) { viewer.input({ t: 'wh', dx: 0, dy: +g.acc.toFixed(2) }); g.acc = 0; }
          }
        }
      },
      up: (e) => {
        const had = pts.get(e.pointerId);
        pts.delete(e.pointerId);
        if (this.drawMode) return this._touchDrawEnd(e);
        clearTimeout(longTimer);
        if (!g || !had) return;
        if (g.type === 'one') {
          if (g.drag) { viewer.input({ t: 'mu', b: 'left', ...this.cursor }); this.touchCursor.classList.remove('down'); }
          else if (!g.moved && !g.done && Date.now() - g.t0 < 350) { click('left', this.cursor.x, this.cursor.y); lastTap = Date.now(); }
          g = null;
        } else if (g.type === 'two' && pts.size === 0) {
          if (!g.moved && Date.now() - g.t0 < 400) click('right', this.cursor.x, this.cursor.y);
          if (this.zoom.z < 1.05) { this.zoom = { z: 1, x: 0, y: 0 }; applyZoom(); }
          g = null;
        }
      },
      cancel: (e) => { pts.delete(e.pointerId); clearTimeout(longTimer); g = null; },
    };
  }

  _touchDrawStart(e) {
    const p = this._norm(e.clientX, e.clientY);
    if (!p) return;
    this.tstroke = { id: `${Date.now()}-t`, color: this.inkColor || INK_COLORS[0], buf: [[p.x, p.y]] };
    this.tstrokeTimer = setInterval(() => this._touchDrawFlush(false), 40);
  }
  _touchDrawMove(e) { const p = this._norm(e.clientX, e.clientY); if (p && this.tstroke) this.tstroke.buf.push([p.x, p.y]); }
  _touchDrawEnd() { clearInterval(this.tstrokeTimer); this._touchDrawFlush(true); }
  _touchDrawFlush(end) {
    const s = this.tstroke;
    if (!s) return;
    const msg = { id: s.id, color: s.color, pts: s.buf, end };
    s.buf = [];
    this.ink.apply(msg); this.viewer.draw(msg);
    if (end) this.tstroke = null;
  }

  /** Con un Android al otro lado se toca directamente (como en el propio móvil). */
  _touchMode() { return this.viewer.s?.remoteOs === 'Android' ? 'direct' : store.get().touchMode; }

  _placeTouchCursor() {
    if (!this.touchCursor) return;
    const show = isTouch && this._touchMode() === 'trackpad' && !!this.viewer.s?.perms.control && !this.drawMode;
    this.touchCursor.hidden = !show;
    if (!show) return;
    const r = this._contentRect();
    if (!r) return;
    const sr = this.stage.getBoundingClientRect();
    this.touchCursor.style.left = `${r.left - sr.left + this.cursor.x * r.width}px`;
    this.touchCursor.style.top = `${r.top - sr.top + this.cursor.y * r.height}px`;
  }

  _toggleInkPalette() {
    this.palette?.remove();
    this.palette = null;
    this._placeTouchCursor();
    if (!this.drawMode) { this.ink.apply({ clear: true }); this.viewer.draw({ clear: true, id: 'x', pts: [] }); return; }
    this.inkColor ||= INK_COLORS[0];
    this.palette = h(`<div class="draw-palette glass">${INK_COLORS.map((c) => `<button class="swatch ${c === this.inkColor ? 'on' : ''}" style="background:${c}" data-c="${c}"></button>`).join('')}</div>`);
    this.palette.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => {
      this.inkColor = b.dataset.c;
      this.palette.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('on', x === b));
    }));
    this.root.append(this.palette);
  }

  _toggleKeysBar() {
    if (this.keysBar) { this.keysBar.remove(); this.keysBar = null; this.kbd?.blur(); this._renderBar(); return; }
    this.sticky = new Set();
    const keys = [['⌨', 'kbd'], ['Esc', 'escape'], ['Tab', 'tab'], ['Ctrl', 'control', 1], ['Alt', 'alt', 1], ['Win/⌘', 'command', 1], ['Shift', 'shift', 1],
      ['←', 'left'], ['↑', 'up'], ['↓', 'down'], ['→', 'right'], ['⌫', 'backspace'], ['Supr', 'delete'], ['↵', 'enter'], ['Inicio', 'home'], ['Fin', 'end'],
      ...Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, `f${i + 1}`])];
    this.keysBar = h(`<div class="keys-bar glass">${keys.map(([l, k, st]) => `<button data-k="${k}" ${st ? 'data-sticky="1"' : ''}>${l}</button>`).join('')}</div>`);
    this.kbd = h(`<input class="kbd-proxy" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" />`);
    this.root.append(this.keysBar, this.kbd);
    const pressKey = (key) => {
      const keys2 = [...this.sticky, key];
      this.viewer.input({ t: 'combo', keys: keys2 });
      this._clearSticky();
    };
    this.keysBar.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const k = b.dataset.k;
      if (k === 'kbd') { this.kbd.focus(); return; }
      if (b.dataset.sticky) { if (this.sticky.has(k)) this.sticky.delete(k); else this.sticky.add(k); b.classList.toggle('on', this.sticky.has(k)); return; }
      pressKey(k);
    }));
    this.kbd.addEventListener('input', (e) => {
      const ie = e;
      if (ie.inputType === 'deleteContentBackward') pressKey('backspace');
      else if (ie.inputType === 'insertLineBreak') pressKey('enter');
      else if (ie.data) {
        if (this.sticky.size) pressKey(ie.data.slice(-1).toLowerCase());
        else this.viewer.input({ t: 'type', text: ie.data });
      }
      this.kbd.value = '';
    });
    this.kbd.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); pressKey('enter'); } });
    this.kbd.focus();
    this._renderBar();
  }

  _clearSticky() {
    this.sticky?.clear();
    this.keysBar?.querySelectorAll('[data-sticky]').forEach((b) => b.classList.remove('on'));
  }

  // ---------- Chat y archivos ----------
  _openDrawer(tab) {
    if (this.drawer && this.drawerTab === tab) { this._closeDrawer(); return; }
    this._closeDrawer();
    this.drawerTab = tab;
    if (tab === 'chat') { this.unread = 0; this._renderBar(); this.mgr.changed(); }
    const s = this.viewer.s;
    this.drawer = h(`<aside class="drawer">
      <div class="drawer-head"><b>${esc(s.remoteName)}</b><button class="icon-btn" data-close>${icon('x', 20)}</button></div>
      <div class="drawer-tabs"><button data-tab="chat" class="${tab === 'chat' ? 'on' : ''}">${t('sess.chat')}</button>${s.perms.files ? `<button data-tab="files" class="${tab === 'files' ? 'on' : ''}">${t('sess.files')}</button>` : ''}</div>
      <div class="drawer-body"></div>
      <div class="drawer-foot"></div>
    </aside>`);
    this.drawer.querySelector('[data-close]').addEventListener('click', () => this._closeDrawer());
    this.drawer.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => this._openDrawer(b.dataset.tab)));
    this.root.append(this.drawer);
    if (tab === 'chat') this._renderChat(); else this._renderFiles();
    setTimeout(() => this._layoutInk(), 320);
  }

  _closeDrawer() { this.drawer?.remove(); this.drawer = null; this.drawerTab = null; setTimeout(() => this._layoutInk(), 50); }

  _renderChat() {
    const s = this.viewer.s;
    const body = this.drawer.querySelector('.drawer-body');
    body.innerHTML = s.chat.map(msgHtml).join('');
    body.scrollTop = body.scrollHeight;
    const foot = this.drawer.querySelector('.drawer-foot');
    foot.innerHTML = `<input class="field" placeholder="${t('sess.chatPlaceholder')}" maxlength="2000" /><button class="icon-btn">${icon('send', 20)}</button>`;
    const input = foot.querySelector('input');
    const send = () => { this.viewer.chat(input.value); input.value = ''; input.focus(); };
    foot.querySelector('button').addEventListener('click', send);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
    if (!isTouch) input.focus();
  }

  _onChat(m) {
    if (m.from === 'remote') chime('msg');
    if (this.drawer && this.drawerTab === 'chat') {
      const body = this.drawer.querySelector('.drawer-body');
      body.insertAdjacentHTML('beforeend', msgHtml(m));
      body.scrollTop = body.scrollHeight;
    } else if (m.from === 'remote') {
      this.unread++;
      this._renderBar();
      if (this.front) this._showBar();
      this.mgr.changed();
      toast(`${this.viewer.s?.remoteName}: ${m.text.slice(0, 80)}`, 'info', 4000);
    }
  }

  _renderFiles() {
    const body = this.drawer.querySelector('.drawer-body');
    body.innerHTML = `<label class="dropzone" id="dz">${icon('upload', 30)}<b>${t('sess.dropFiles')}</b><span class="btn btn-primary btn-sm">${t('sess.sendFiles')}</span><input type="file" multiple hidden /></label><div class="list" id="flist"></div>`;
    const dz = body.querySelector('#dz');
    const fi = dz.querySelector('input');
    fi.addEventListener('change', () => { if (fi.files.length) this.viewer.sendFiles([...fi.files]); fi.value = ''; });
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('over'));
    this.drawer.querySelector('.drawer-foot').innerHTML = `<span class="tiny">${t('privacy.p2')}</span>`;
    for (const item of this.files.values()) this._drawFile(item);
  }

  _onFile(item) {
    this.files.set(item.id, item);
    if (item.state === 'done') {
      store.addTransfer({ name: item.name, size: item.size, dir: item.dir, at: Date.now(), path: item.path, peer: this.viewer.s?.remoteId });
      if (item.dir === 'in') toast(t('files.saved', { path: item.path || item.name }), 'ok');
    }
    if (item.dir === 'in' && (!this.drawer || this.drawerTab !== 'files') && item.state === 'active' && !item._announced) {
      item._announced = true;
      toast(`${t('files.receiving')}: ${item.name}`);
    }
    if (this.drawer && this.drawerTab === 'files') this._drawFile(item);
  }

  _drawFile(item) {
    const list = this.drawer?.querySelector('#flist');
    if (!list) return;
    const pct = item.size ? Math.round((item.done / item.size) * 100) : 100;
    const label = item.state === 'done' ? t('files.done') : item.state === 'failed' ? t('files.failed') : `${item.dir === 'in' ? t('files.receiving') : t('files.sending')} · ${pct}%`;
    const html = `<div class="file-item" data-fid="${esc(item.id)}"><div class="f-ico">${icon(item.dir === 'in' ? 'download' : 'upload', 20)}</div>
      <div class="row-main" style="flex:1"><div class="row-title">${esc(item.name)}</div><div class="row-sub">${formatBytes(item.size)} · ${esc(label)}</div>
      <div class="progress"><i style="width:${pct}%"></i></div></div></div>`;
    const ex = list.querySelector(`[data-fid="${CSS.escape(item.id)}"]`);
    if (ex) ex.outerHTML = html; else list.insertAdjacentHTML('afterbegin', html);
  }

  // ---------- Captura y grabación ----------
  _frameCanvas(maxW = 0) {
    const v = this.video;
    if (!v?.videoWidth) return null;
    const sc = maxW ? Math.min(1, maxW / v.videoWidth) : 1;
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * sc); c.height = Math.round(v.videoHeight * sc);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    return c;
  }

  _snapshotThumb() {
    const s = this.viewer.s;
    const c = this._frameCanvas(360);
    if (!s || !c) return;
    s.thumb = c.toDataURL('image/jpeg', 0.72);
    if (store.favorite(s.remoteId)) store.upsertFavorite({ id: s.remoteId, thumb: s.thumb });
  }

  _screenshot() {
    const c = this._frameCanvas();
    if (!c) return;
    c.toBlob(async (blob) => {
      const name = `AstroDeck-${this.viewer.s?.remoteId}-${stamp()}.png`;
      const where = await platform.saveBlob(name, blob);
      toast(t('files.saved', { path: where || name }), 'ok');
    }, 'image/png');
  }

  _toggleRecord() {
    if (this.rec) { this.rec.stop(); return; }
    const stream = this.video?.srcObject;
    if (!stream || !window.MediaRecorder) return;
    const type = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
    const chunks = [];
    const rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 8_000_000 } : undefined);
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = async () => {
      this.rec = null;
      this._renderBar();
      const ext = (type || '').includes('mp4') ? 'mp4' : 'webm';
      const where = await platform.saveBlob(`AstroDeck-${this.remoteId}-${stamp()}.${ext}`, new Blob(chunks, { type: type || 'video/webm' }));
      toast(t('files.saved', { path: where }), 'ok');
    };
    rec.start(1000);
    this.rec = rec;
    this._renderBar();
  }

  // ---------- Fin ----------
  _onEnded(reason, s) {
    this.app.lastEnd = reason;
    const msgs = {
      'not-online': 'conn.notOnline', timeout: 'conn.timeout', rejected: 'conn.rejected', busy: 'conn.busy', 'bad-password': 'conn.badPassword',
      locked: 'conn.locked', unsupported: 'conn.unsupported', closed: 'conn.closed', 'server-down': 'conn.serverDown', media: 'conn.media',
    };
    if (reason === 'bad-password' && s?.hello) {
      // Contraseña incorrecta: volvemos a pedir permiso de forma normal.
      toast(t('conn.badPassword'), 'err');
    } else if (reason !== 'user' && reason !== 'replaced') {
      toast(t(msgs[reason] || 'conn.closed'), reason === 'closed' ? 'info' : 'err', 4200);
    }
    if (s?.startedAt) chime('out');
    if (this.rec) { try { this.rec.stop(); } catch { /* */ } }
    if (s?.startedAt && this.video) this._snapshotThumb();
    this._teardown();
    if (reason === 'bad-password' && s?.remoteId) { this.open(s.remoteId); return; }
    this.mgr.remove(this);
  }

  _teardown() {
    clearInterval(this.timer);
    clearTimeout(this.barTimer);
    this.resizeObs?.disconnect();
    if (this.onKey) {
      window.removeEventListener('keydown', this.onKey, true);
      window.removeEventListener('keyup', this.onKey, true);
      window.removeEventListener('blur', this.onBlur);
      document.removeEventListener('visibilitychange', this.onBlur);
    }
    this._closeDrawer();
    this.root.querySelectorAll('.menu').forEach((m) => m.remove());
    this.root.innerHTML = '';
    Object.assign(this, { helpEl: null, video: null, bar: null, hud: null, drawer: null, keysBar: null, palette: null, code: null, onKey: null, rec: null });
    // Clonamos para soltar todos los listeners del contenedor.
    const fresh = this.root.cloneNode(false);
    this.root.replaceWith(fresh);
    this.root = fresh;
  }
}

function msgHtml(m) {
  const time = new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `<div class="msg ${m.from === 'me' ? 'me' : 'remote'}">${esc(m.text)}<time>${time}</time></div>`;
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
