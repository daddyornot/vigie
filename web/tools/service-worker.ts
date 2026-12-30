/** Après la construction : écrit sw.js avec la liste des fichiers à garder et une version tirée de leur contenu. */
import { createHash } from 'node:crypto';
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const site = join(import.meta.dirname, '../dist/web/browser');
const files = globSync('**/*.{js,css,woff2,svg,png}', { cwd: site })
  .filter((f) => f !== 'sw.js')
  .sort();
const worker = readFileSync(join(import.meta.dirname, 'sw.js'), 'utf8');
const hash = createHash('sha256').update(worker);
for (const f of ['index.html', ...files]) hash.update(f).update(readFileSync(join(site, f)));

writeFileSync(
  join(site, 'sw.js'),
  worker.replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(['/', ...files.map((f) => `/${f}`)])),
);
