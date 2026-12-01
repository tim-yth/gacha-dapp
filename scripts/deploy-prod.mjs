// 部署 dist 到 Cloudflare Pages gacha-dapp（生產站）。Token 從 secrets 檔讀，不印出。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
const token = fs.readFileSync('/home/hatch/workspace/.secrets/cloudflare-pages-token', 'utf8').trim();
const run = spawnSync('npx', ['wrangler', 'pages', 'deploy', 'dist', '--project-name', 'gacha-dapp', '--commit-dirty=true', '--commit-message', 'deploy: d912a48 25-games-port'], {
  cwd: '/home/hatch/workspace/gacha-dapp',
  encoding: 'utf8',
  env: { ...process.env, CLOUDFLARE_API_TOKEN: token },
  maxBuffer: 64 * 1024 * 1024,
});
const out = `${run.stdout}\n${run.stderr}`.split(token).join('[token]');
console.log(out.split('\n').filter((l) => l.trim()).slice(-12).join('\n'));
process.exit(run.status ?? 1);
