import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function run(command, args, extraEnv = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, ...extraEnv }
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed (exit ${result.status}).`);
}

// The Android app keeps the same UI and starts its own embedded Node backend
// on loopback. Desktop/web builds leave VITE_API_BASE_URL empty and use same-origin APIs.
run(npm, ['run', 'build'], { VITE_API_BASE_URL: 'http://127.0.0.1:4179' });
run(process.execPath, [path.join(root, 'scripts', 'prepare-android.mjs')]);
run(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['cap', 'sync', 'android']);
