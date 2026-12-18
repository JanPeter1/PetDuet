// Bundles tests/web/progression_check.ts with esbuild (handles the `?raw` JSON import) and runs it.
// Usage: node tests/web/run_progression_check.mjs
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'petduet-progression-')), 'check.mjs');

const rawPlugin = {
  name: 'raw',
  setup(b) {
    b.onResolve({ filter: /\?raw$/ }, (a) => ({
      path: path.resolve(a.resolveDir, a.path.replace(/\?raw$/, '')),
      namespace: 'raw',
    }));
    b.onLoad({ filter: /.*/, namespace: 'raw' }, (a) => ({
      contents: 'export default ' + JSON.stringify(fs.readFileSync(a.path, 'utf8')),
      loader: 'js',
    }));
  },
};

await build({
  entryPoints: [path.join(here, 'progression_check.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: out,
  plugins: [rawPlugin],
  logLevel: 'error',
});

const res = spawnSync(process.execPath, [out], { stdio: 'inherit' });
process.exit(res.status ?? 1);
