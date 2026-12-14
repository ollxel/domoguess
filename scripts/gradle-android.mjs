import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wrapper = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
const result = spawnSync(wrapper, process.argv.slice(2), {
  cwd: path.join(root, 'android'),
  stdio: 'inherit',
  shell: process.platform === 'win32'
});
if (result.error) throw result.error;
if (result.status !== 0) process.exitCode = result.status ?? 1;
