// Deploys the built frontend (dist/) as a Cloudflare Pages *preview* (never production).
// Project: gacha-dapp (NEW project — never seers / seersadmin).
// The token is read from ~/workspace/.secrets/cloudflare-pages-token and never printed.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const token = fs.readFileSync('/home/hatch/workspace/.secrets/cloudflare-pages-token', 'utf8').trim();
const run = spawnSync(
  'npx',
  ['wrangler', 'pages', 'deploy', '/home/hatch/workspace/gacha-dapp/dist', '--project-name', 'gacha-dapp', '--branch', 'main', '--commit-dirty=true', '--commit-message', 'preview: gacha-dapp frontend'],
  {
    cwd: '/home/hatch/workspace/gacha-dapp',
    encoding: 'utf8',
    env: { ...process.env, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: 'da5cbe9d289b3becd865413633f09b2f' },
    maxBuffer: 64 * 1024 * 1024,
  },
);
const out = `${run.stdout}\n${run.stderr}`.split(token).join('[token]');
console.log(out.split('\n').filter((l) => l.trim()).slice(-20).join('\n'));
process.exit(run.status ?? 1);
