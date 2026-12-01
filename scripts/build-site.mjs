// Monta la web de GitHub Pages: página de presentación + AstroDeck Web en /app.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, '_site');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'site'), out, { recursive: true });
fs.cpSync(path.join(root, 'dist'), path.join(out, 'app'), { recursive: true });
fs.cpSync(path.join(root, 'docs/media'), path.join(out, 'media'), { recursive: true });
fs.copyFileSync(path.join(root, 'brand/logo.svg'), path.join(out, 'logo.svg'));
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log('Web lista en _site/');
