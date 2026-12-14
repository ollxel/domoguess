import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ensureRoundTokenSecret } from './ensure-round-token-secret-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
ensureRoundTokenSecret();
const viteCli = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const result = spawnSync(process.execPath, [viteCli, 'build', '--config', 'client/vite.config.js'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, DOMOGUESS_VERCEL_WEB: '1', VITE_DOMOGUESS_RUNTIME: 'vercel' }
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
