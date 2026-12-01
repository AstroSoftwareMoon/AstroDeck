// Aviso siempre visible mientras alguien está conectado a este equipo.
let state = null;
const fmt = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const es = (navigator.language || 'es').startsWith('es');
document.getElementById('stop').textContent = es ? 'Desconectar' : 'Disconnect';
document.getElementById('stop').addEventListener('click', () => window.deckOverlay.stop());
window.deckOverlay.onState((s) => { state = s; render(); });
function render() {
  if (!state) return;
  const id = String(state.id).replace(/(\d{3})(?=\d)/g, '$1 ');
  document.getElementById('t').textContent = `${state.name} · ${id}`;
  document.getElementById('s').textContent = `${state.control ? (es ? 'Puede controlar este equipo' : 'Can control this computer') : (es ? 'Está viendo tu pantalla' : 'Is viewing your screen')} · ${fmt(Date.now() - state.startedAt)}`;
}
setInterval(render, 1000);
