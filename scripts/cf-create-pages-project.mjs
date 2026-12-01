// Creates the Cloudflare Pages project gacha-dapp (once). Token is never printed.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const token = fs.readFileSync('/home/hatch/workspace/.secrets/cloudflare-pages-token', 'utf8').trim();
const run = spawnSync(
  'npx',
  ['wrangler', 'pages', 'project', 'create', 'gacha-dapp', '--production-branch', 'main'],
  {
    cwd: '/home/hatch/workspace/gacha-dapp',
    encoding: 'utf8',
    env: { ...process.env, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: 'da5cbe9d289b3becd865413633f09b2f' },
    maxBuffer: 64 * 1024 * 1024,
  },
);
const out = `${run.stdout}\n${run.stderr}`.split(token).join('[token]');
console.log(out.split('\n').filter((l) => l.trim()).slice(-15).join('\n'));
process.exit(run.status ?? 1);
