// Traducciones de AstroDeck. Cada idioma vive en ./locales; si falta una frase se usa el inglés y, si no, el español.
import es from './locales/es.js';
import en from './locales/en.js';
import pt from './locales/pt.js';
import fr from './locales/fr.js';
import de from './locales/de.js';
import it from './locales/it.js';

export const dict = { es, en, pt, fr, de, it };

let lang = 'es';

/** Elige el idioma del sistema si lo tenemos; si no, inglés. */
export function detectLang(list = navigator.languages || [navigator.language || 'en']) {
  for (const l of list) {
    const code = String(l || '').slice(0, 2).toLowerCase();
    if (dict[code]) return code;
  }
  return 'en';
}

export function setLang(l) {
  lang = l === 'auto' || !dict[l] ? detectLang() : l;
  document.documentElement.lang = lang;
}

export function getLang() { return lang; }

export function t(key, vars) {
  let s = dict[lang][key] ?? dict.en[key] ?? dict.es[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
  return s;
}

export const languages = [
  { id: 'auto', label: 'Automático / Auto' },
  { id: 'es', label: 'Español' },
  { id: 'en', label: 'English' },
  { id: 'pt', label: 'Português' },
  { id: 'fr', label: 'Français' },
  { id: 'de', label: 'Deutsch' },
  { id: 'it', label: 'Italiano' },
];
