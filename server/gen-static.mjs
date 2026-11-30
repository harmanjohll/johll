// Packs the app's own files into one module, so the Worker can serve them itself.
// Run by build.sh. Usage: node gen-static.mjs <folder of files> <output module>
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', webmanifest: 'application/manifest+json', woff2: 'font/woff2', png: 'image/png', svg: 'image/svg+xml', ico: 'image/x-icon' };
// The public demo's sealed names file belongs to the demo only; the portal never reads it.
const SKIP = [/names\.enc\.json$/];

const [, , root, out] = process.argv;
const files = {};
const walk = (dir) => {
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { walk(path); continue; }
    const type = TYPES[name.split('.').pop()];
    if (!type || SKIP.some((re) => re.test(path))) continue;
    const bytes = readFileSync(path);
    files[`/${relative(root, path).split('\\').join('/')}`] = [type, createHash('sha256').update(bytes).digest('hex').slice(0, 16), bytes.toString('base64')];
  }
};
walk(root);
// The build id: the commit being built where the builder says, else the time.
const build = (process.env.WORKERS_CI_COMMIT_SHA || process.env.BUILD_ID || new Date().toISOString()).slice(0, 19);
writeFileSync(out, `// Made by gen-static.mjs at build time. Do not edit.\nexport const BUILD = ${JSON.stringify(build)};\nexport const FILES = ${JSON.stringify(files)};\n`);
const total = Object.values(files).reduce((n, f) => n + f[2].length, 0);
console.log(`Packed ${Object.keys(files).length} files, ${(total / 1024).toFixed(0)} KB. Build ${build}.`);
