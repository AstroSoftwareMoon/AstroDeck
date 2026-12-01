// Estado local de AstroDeck: ajustes, favoritos e historial. Todo se queda en el dispositivo.
const KEY = 'astrodeck.v1';

export function randomId() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String(100000000 + (a[0] % 900000000));
}

export function formatId(id) {
  const s = String(id).replace(/\D/g, '');
  return s.replace(/(\d{3})(?=\d)/g, '$1 ').trim();
}

export function cleanId(text) {
  return String(text || '').replace(/\D/g, '');
}

export function isValidId(id) {
  return /^\d{9}$/.test(id);
}

function guessName() {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad/i.test(ua)) return 'iPhone';
  if (/Mac/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'PC con Windows';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'AstroDeck';
}

export const DEFAULT_PERMS = { control: true, clipboard: true, files: true, audio: false, draw: true };

function defaults() {
  return {
    id: randomId(),
    name: guessName(),
    lang: 'auto',
    theme: 'dark',
    accent: 'luna',
    glass: true,
    quality: 'balanced',
    sounds: true,
    keepAwake: true,
    touchMode: 'trackpad',
    server: { mode: 'cloud', host: '', port: 443, path: '/', secure: true, key: 'peerjs' },
    turn: { urls: '', username: '', credential: '' },
    unattended: { enabled: false, salt: null, key: null, perms: { ...DEFAULT_PERMS } },
    defaultPerms: { ...DEFAULT_PERMS },
    wakeRelay: true,
    autoUpdate: true,
    wake: {}, // AstroID -> [{ mac, broadcast }] para despertar equipos con Wake-on-LAN
    favorites: [],
    recents: [],
    transfers: [],
  };
}

let state;
const listeners = new Set();

function load() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { saved = null; }
  const d = defaults();
  state = saved ? { ...d, ...saved, server: { ...d.server, ...saved.server }, turn: { ...d.turn, ...saved.turn },
    unattended: { ...d.unattended, ...saved.unattended }, defaultPerms: { ...d.defaultPerms, ...saved.defaultPerms } } : d;
  if (!isValidId(state.id)) state.id = randomId();
  persist();
}

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* almacenamiento lleno o bloqueado */ }
}

export const store = {
  get() { if (!state) load(); return state; },
  set(patch) {
    if (!state) load();
    state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
    persist();
    listeners.forEach((fn) => fn(state));
  },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  reset() { localStorage.removeItem(KEY); state = null; load(); listeners.forEach((fn) => fn(state)); },

  favorite(id) { return store.get().favorites.find((f) => f.id === id); },
  upsertFavorite(fav) {
    store.set((s) => {
      const list = s.favorites.filter((f) => f.id !== fav.id);
      const prev = s.favorites.find((f) => f.id === fav.id) || {};
      return { favorites: [{ color: pickColor(fav.id), addedAt: Date.now(), ...prev, ...fav }, ...list] };
    });
  },
  removeFavorite(id) { store.set((s) => ({ favorites: s.favorites.filter((f) => f.id !== id) })); },
  addRecent(entry) {
    store.set((s) => ({ recents: [entry, ...s.recents.filter((r) => !(r.id === entry.id && r.dir === entry.dir))].slice(0, 30) }));
  },
  /** Datos de red de un equipo para poder despertarlo (Wake-on-LAN). */
  setWake(id, list) {
    const clean = (Array.isArray(list) ? list : []).filter((x) => x && /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(x.mac)).slice(0, 4)
      .map((x) => ({ mac: x.mac, broadcast: /^\d{1,3}(\.\d{1,3}){3}$/.test(x.broadcast || '') ? x.broadcast : '' }));
    if (!clean.length) return;
    store.set((s) => ({ wake: { ...s.wake, [id]: clean } }));
  },
  wakeTargets(id) {
    const s = store.get();
    const list = [...(s.wake?.[id] || [])];
    const fav = s.favorites.find((f) => f.id === id);
    if (fav?.mac && !list.some((x) => x.mac === fav.mac)) list.unshift({ mac: fav.mac, broadcast: '' });
    return list;
  },
  addTransfer(entry) {
    store.set((s) => ({ transfers: [entry, ...s.transfers].slice(0, 50) }));
  },
};

const PALETTE = ['#FF0A9C', '#B000FF', '#6A00FF', '#00C2FF', '#00D69A', '#FFB020', '#FF5A36', '#7B5CFF'];
export function pickColor(id) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
