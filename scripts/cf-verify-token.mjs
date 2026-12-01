// Verifies the stored Cloudflare token directly against the API (no wrangler, no proxy).
// Token is never printed.
import fs from 'node:fs';

const token = fs.readFileSync('/home/hatch/workspace/.secrets/cloudflare-pages-token', 'utf8').trim();
try {
  const res = await fetch('https://api.cloudflare.com/client/v4/user/tokens/verify', {
    headers: { Authorization: 'Bearer ' + token },
  });
  const data = await res.json();
  console.log('HTTP', res.status);
  console.log(JSON.stringify({ success: data.success, status: data.result?.status, id: data.result?.id, expires_on: data.result?.expires_on }, null, 2));
  if (!data.success) console.log('errors:', JSON.stringify(data.errors));
} catch (e) {
  console.log('fetch failed:', String(e).slice(0, 300));
}
