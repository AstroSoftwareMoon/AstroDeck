// Impresión remota: enviar un documento para que salga por la impresora del otro equipo.
import { icon } from './icons.js';
import { t } from './i18n.js';
import { esc, h, toast, modal, popMenu } from './ui.js';
import { platform, isElectron, isCapacitor } from './platform.js';

export const PRINT_ACCEPT = '.pdf,.png,.jpg,.jpeg,.gif,.webp,.bmp,.svg,.txt,.md,.csv,.log,.json,.html,.htm,.doc,.docx,.odt,.rtf,.xls,.xlsx,.ods,.ppt,.pptx,.odp';

function pickFiles(onPick) {
  const fi = h(`<input type="file" multiple hidden accept="${PRINT_ACCEPT}" />`);
  fi.addEventListener('change', () => { if (fi.files.length) onPick([...fi.files]); fi.remove(); });
  document.body.append(fi);
  fi.click();
}

/**
 * Menú "Imprimir en el otro equipo": elige impresora remota y luego el documento.
 * @param printers lista que nos dio el otro lado ([] = usar su impresora predeterminada o su diálogo)
 */
export function sendToPrint(anchor, container, printers, send) {
  const go = (printer) => pickFiles((files) => { if (send(files, { print: { printer, copies: 1 } })) toast(t('print.sent'), 'ok'); });
  if (!printers?.length) { go(''); return; }
  popMenu(anchor, [{ title: t('print.remote') }, ...printers.map((p) => ({
    label: `${p.label || p.name}${p.isDefault ? ` · ${t('print.default')}` : ''}`, icon: 'printer', on: p.isDefault, action: () => go(p.name),
  }))], container);
}

/**
 * Ha llegado un documento para imprimir aquí.
 * @param auto true = imprimir sin preguntar en la impresora pedida (equipo anfitrión de escritorio)
 */
export async function receivePrintJob(item, from, { auto = false } = {}) {
  if (isCapacitor) { toast(t('print.savedOnly', { name: item.name }), 'info', 5000); return; }
  if (auto && isElectron) {
    try {
      await platform.printReceived(item, item.print || {});
      toast(t('print.printing', { name: item.name, from }), 'ok', 5000);
    } catch (e) { toast(`${t('print.failed')}: ${e.message || e}`, 'err', 6000); }
    return;
  }
  const printers = isElectron ? await platform.printers() : [];
  const wanted = item.print?.printer;
  const def = printers.find((p) => p.name === wanted) || printers.find((p) => p.isDefault) || printers[0];
  const m = modal(`
    <button class="icon-btn close-x" data-close>${icon('x', 20)}</button>
    <h3>${icon('printer', 22)} ${t('print.incomingTitle')}</h3>
    <p>${t('print.incoming', { from: esc(from), name: esc(item.name) })}</p>
    ${printers.length ? `<label class="setting-text" style="display:block;margin-top:14px"><small>${t('print.printer')}</small>
      <select class="field" style="width:100%" id="pr-sel">${printers.map((p) => `<option value="${esc(p.name)}" ${p === def ? 'selected' : ''}>${esc(p.label || p.name)}</option>`).join('')}</select></label>
      <label class="setting-text" style="display:block;margin-top:10px"><small>${t('print.copies')}</small><input class="field num" id="pr-copies" type="number" min="1" max="20" value="${item.print?.copies || 1}" /></label>` : ''}
    <div class="modal-actions">
      <button class="btn btn-ghost" data-close>${t('print.keep')}</button>
      <button class="btn btn-primary" data-print autofocus>${icon('printer', 18)} ${t('print.print')}</button>
    </div>`);
  m.el.querySelector('[data-print]').addEventListener('click', async () => {
    const printer = m.el.querySelector('#pr-sel')?.value || '';
    const copies = Number(m.el.querySelector('#pr-copies')?.value) || 1;
    m.close(true);
    try {
      await platform.printReceived(item, { printer, copies });
      if (isElectron) toast(t('print.printing', { name: item.name, from }), 'ok', 4000);
    } catch (e) { toast(`${t('print.failed')}: ${e.message || e}`, 'err', 6000); }
  });
}
