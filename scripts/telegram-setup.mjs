// Telegram bot setup for the owner's notifications and one-tap approvals
// (server/notify/, docs/money/README.md → Telegram). Run it from the repository root:
//
//   node scripts/telegram-setup.mjs --secret   only create the webhook secret file (no Telegram calls)
//   node scripts/telegram-setup.mjs            point the bot's webhook at the website and set its commands
//   node scripts/telegram-setup.mjs --check    show the bot and its webhook (changes nothing)
//   node scripts/telegram-setup.mjs --test     send the owner a short test message
//   add --rotate to make a new webhook secret (then put it on the website again)
//
// The bot token is read from ~/.config/gacha-dapp/telegram-bot-token. The webhook secret lives in
// ~/.config/gacha-dapp/telegram-webhook-secret (mode 600), created on the first run and reused
// afterwards. Neither is ever printed; only non-secret results are shown.
// TELEGRAM_OWNER_ID and TELEGRAM_WEBHOOK_URL in the environment override the defaults below.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DIR = path.join(os.homedir(), '.config', 'gacha-dapp');
const TOKEN_FILE = path.join(DIR, 'telegram-bot-token');
const SECRET_FILE = path.join(DIR, 'telegram-webhook-secret');
const OWNER_ID = process.env.TELEGRAM_OWNER_ID || '6093096032';
const WEBHOOK_URL = process.env.TELEGRAM_WEBHOOK_URL || 'https://gacha-dapp.pages.dev/api/telegram/webhook';
const COMMANDS = [
  { command: 'status', description: '現況：金額、錢包餘額' },
  { command: 'pending', description: '等你核准的提領' },
];

const args = new Set(process.argv.slice(2));
const mode = args.has('--secret') ? 'secret' : args.has('--check') ? 'check' : args.has('--test') ? 'test' : 'setup';

/** The webhook secret: Telegram allows 1–256 characters of A–Z a–z 0–9 _ -. */
function webhookSecret() {
  if (!args.has('--rotate') && fs.existsSync(SECRET_FILE)) {
    const s = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (/^[A-Za-z0-9_-]{32,256}$/.test(s)) return { value: s, created: false };
  }
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const value = randomBytes(32).toString('base64url');
  fs.writeFileSync(SECRET_FILE, value, { mode: 0o600 });
  fs.chmodSync(SECRET_FILE, 0o600);
  return { value, created: true };
}

function botToken() {
  const t = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
  if (!/^\d+:[\w-]{20,}$/.test(t)) throw new Error(`${TOKEN_FILE} does not look like a bot token`);
  return t;
}

async function api(token, method, body = {}) {
  let res;
  try {
    res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new Error(`${method}: network error`); // not the original error: it can quote the URL, which holds the token
  }
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(`${method}: ${data.error_code ?? res.status} ${data.description ?? 'error'}`);
  return data.result;
}

function showWebhook(info) {
  console.log(`webhook: ${info.url || '(none)'}`);
  if (info.url) {
    console.log(`  updates: ${(info.allowed_updates ?? ['(all)']).join(', ')} · waiting: ${info.pending_update_count ?? 0}`);
    if (info.last_error_message) console.log(`  last error: ${info.last_error_message} (${new Date(info.last_error_date * 1000).toISOString()})`);
  }
}

async function main() {
  if (mode === 'secret') {
    const s = webhookSecret();
    console.log(s.created ? `created a new webhook secret in ${SECRET_FILE} (mode 600)` : `webhook secret already in ${SECRET_FILE}`);
    return;
  }
  const token = botToken();
  const me = await api(token, 'getMe');
  console.log(`bot: @${me.username} (id ${me.id})`);

  if (mode === 'check') {
    showWebhook(await api(token, 'getWebhookInfo'));
    return;
  }

  if (mode === 'test') {
    const r = await api(token, 'sendMessage', {
      chat_id: OWNER_ID,
      text: '<b>測試訊息</b>\n星匣通知已經接好。之後有提領等你核准、出款有問題時會在這裡通知你。\n指令：/status 現況、/pending 等你核准的提領',
      parse_mode: 'HTML',
    });
    console.log(`test message sent to ${OWNER_ID} (message ${r.message_id})`);
    return;
  }

  const secret = webhookSecret();
  await api(token, 'setWebhook', {
    url: WEBHOOK_URL,
    secret_token: secret.value,
    allowed_updates: ['callback_query', 'message'],
    drop_pending_updates: true,
    max_connections: 10,
  });
  console.log(`setWebhook: ok → ${WEBHOOK_URL}`);
  await api(token, 'setMyCommands', { commands: COMMANDS, scope: { type: 'chat', chat_id: Number(OWNER_ID) } });
  console.log(`setMyCommands: ok (${COMMANDS.map((c) => `/${c.command}`).join(' ')}, shown only in the owner's chat)`);
  showWebhook(await api(token, 'getWebhookInfo'));
  if (secret.created) {
    console.log('\nThe webhook secret is new. Put it on the website and deploy again, or Telegram will be refused (403):');
    console.log(`  npx wrangler pages secret put TELEGRAM_WEBHOOK_SECRET --project-name gacha-dapp < ${SECRET_FILE}`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
