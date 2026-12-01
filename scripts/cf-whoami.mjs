// Checks what the stored Cloudflare Pages token can do. Token is never printed.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const token = fs.readFileSync('/home/hatch/workspace/.secrets/cloudflare-pages-token', 'utf8').trim();
const run = spawnSync(
  'npx',
  ['wrangler', 'whoami'],
  {
    cwd: '/home/hatch/workspace/gacha-dapp',
    encoding: 'utf8',
    env: { ...process.env, CLOUDFLARE_API_TOKEN: token },
    maxBuffer: 64 * 1024 * 1024,
  },
);
const out = `${run.stdout}\n${run.stderr}`.split(token).join('[token]');
console.log(out.split('\n').filter((l) => l.trim()).slice(-25).join('\n'));
process.exit(run.status ?? 1);
