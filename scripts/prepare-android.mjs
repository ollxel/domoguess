import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appRoot = path.join(root, 'client', 'dist', 'nodejs');
const nestedServer = path.join(appRoot, 'server');
const nestedClientDist = path.join(appRoot, 'client', 'dist');
const temporaryWebDist = path.join(root, '.android-web-dist-tmp');

// The embedded Node project also needs a copy of the static UI because Express
// serves client/dist relative to its own project root. Snapshot it before staging
// the Node project inside client/dist/nodejs to avoid a recursive self-copy.
await fs.rm(temporaryWebDist, { recursive: true, force: true });
await fs.cp(path.join(root, 'client', 'dist'), temporaryWebDist, {
  recursive: true,
  filter: source => !source.startsWith(path.join(root, 'client', 'dist', 'nodejs'))
});
await fs.rm(appRoot, { recursive: true, force: true });
await fs.mkdir(appRoot, { recursive: true });
await fs.cp(path.join(root, 'server'), nestedServer, {
  recursive: true,
  filter: source => !source.includes(`${path.sep}data${path.sep}`) && !source.endsWith('.test.js')
});
await fs.cp(temporaryWebDist, nestedClientDist, { recursive: true });
await fs.rm(temporaryWebDist, { recursive: true, force: true });
await fs.copyFile(path.join(root, 'scripts', 'android-bootstrap.cjs'), path.join(appRoot, 'bootstrap.cjs'));
await fs.copyFile(path.join(root, 'scripts', 'android-node-package.json'), path.join(appRoot, 'package.json'));

const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const install = spawnSync(npmCommand, [
  'install', '--omit=dev', '--no-audit', '--no-fund', '--ignore-scripts'
], { cwd: appRoot, stdio: 'inherit', shell: process.platform === 'win32' });
if (install.error) throw install.error;
if (install.status !== 0) throw new Error(`Android backend dependency install failed (exit ${install.status}).`);
console.log(`Prepared Android Node.js project at ${appRoot}`);
