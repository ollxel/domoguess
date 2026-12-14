import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureRoundTokenSecret } from './ensure-round-token-secret-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
ensureRoundTokenSecret(root);
