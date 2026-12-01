// Todas las traducciones tienen las mismas frases y los mismos huecos {variable} que el español.
import test from 'node:test';
import assert from 'node:assert/strict';

const langs = ['es', 'en', 'pt', 'fr', 'de', 'it'];
const load = async (l) => (await import(`../../src/js/locales/${l}.js`)).default;
const holes = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('cada idioma traduce todas las frases', async () => {
  const es = await load('es');
  for (const l of langs) {
    const d = await load(l);
    const missing = Object.keys(es).filter((k) => !(k in d));
    const extra = Object.keys(d).filter((k) => !(k in es));
    assert.deepEqual(missing, [], `${l}: faltan ${missing.join(', ')}`);
    assert.deepEqual(extra, [], `${l}: sobran ${extra.join(', ')}`);
    for (const k of Object.keys(es)) {
      assert.equal(holes(d[k]), holes(es[k]), `${l} · ${k}: huecos distintos`);
      assert.ok(String(d[k]).trim(), `${l} · ${k}: vacía`);
    }
  }
});
