import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function ensureRoundTokenSecret(root = process.cwd()) {
  const destination = path.join(root, 'server', 'round-token-secret.generated.js');
  if (!existsSync(destination)) {
    const secret = randomBytes(48).toString('base64url');
    writeFileSync(destination, `// Generated locally or during the Vercel build. Never commit this file.\nexport const ROUND_TOKEN_SECRET = ${JSON.stringify(secret)};\n`, { flag: 'wx', mode: 0o600 });
    console.log('Generated a private round-token secret for this installation.');
  }
  return destination;
}
