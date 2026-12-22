/**
 * Lists the Python packages served from public/py so that the browser can fetch one when it is imported.
 *   node src/modules/runtime/python/manifest.mjs      after adding or removing files in public/py/lib or public/py/stack
 */
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../../../public/py');

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === '__pycache__' || entry.name.startsWith('.')) return [];
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });

export function listPackages() {
  const manifest = {};
  for (const folder of ['lib', 'stack']) {
    const base = join(root, folder);
    if (!existsSync(base)) continue;
    const packages = {};
    for (const file of walk(base)
      .map((path) => relative(base, path))
      .sort()) {
      const name = file.split('/')[0].replace(/\.py$/, '');
      if (/^\w+$/.test(name)) (packages[name] ??= []).push(file);
    }
    manifest[folder] = packages;
  }
  return manifest;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(join(root, 'manifest.json'), `${JSON.stringify(listPackages(), null, 1)}\n`);
}
