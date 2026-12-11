import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = new URL('../dist/', import.meta.url);
const root = fileURLToPath(dist);
const source = await readFile(new URL('./service-worker.js', import.meta.url), 'utf8');
const files = (await readdir(dist, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile())
  .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'))
  .sort();
const hash = createHash('sha256').update(source);
for (const name of files) hash.update(await readFile(new URL(name, dist)));

await writeFile(new URL('sw.js', dist), source
  .replace('__CACHE_VERSION__', hash.digest('hex').slice(0, 16))
  .replace('__PRECACHE_FILES__', JSON.stringify(files.map((file) => `/${file}`))));
