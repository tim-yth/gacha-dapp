# 後端 API（Cloudflare Workers + D1 + KV）

計劃書第 13、16 章的後端實作。正式部署走 Cloudflare，不用常駐主機。

## 架構

- `src/index.ts` — Hono API：`/v1/pools`、`/v1/pools/:id/cards`、`/v1/plays/me`、`/v1/plays/:id/proof`、`/v1/redemptions`、`/v1/treasury`、`/health`、`/metrics`。地區封鎖（`src/geo-block.json`）、速率限制（KV）、統一錯誤格式。
- `src/actuary.ts` — 精算器（純函數）：算 EV / 莊家優勢、庫存不足禁止開賣。測試見 `test/actuary.test.ts`。
- `src/indexer.ts` — Cron 每 5 分鐘用 JSON-RPC `eth_getLogs` 同步鏈上 Event，lastBlock 存 KV 斷點續跑。
- `src/admin.ts` — 管理後台 API：鎖池（Merkle Root 寫入後唯讀）、暫停、日報表（實際 RTP、回購率）；所有寫入進 `audit_logs`。
- `migrations/0001_init.sql` — D1 建表：users / pools / cards / plays / buybacks / redemptions / audit_logs。

## 本地開發

```bash
npm install
npm test            # 精算器單元測試
npm run typecheck
npx wrangler d1 create gacha-dapp-db   # 把 database_id 填進 wrangler.toml
npx wrangler kv namespace create CACHE
npx wrangler kv namespace create RATE_LIMIT
npm run db:migrate:local
cp .dev.vars.example .dev.vars        # 填本地假值
npm run dev
```

## 部署（Tim 的 Cloudflare）

```bash
npx wrangler d1 migrations apply gacha-dapp-db --remote
npx wrangler secret put ADMIN_KEY
npx wrangler secret put BSC_RPC_URL
npm run deploy
```

前端 Pages 專案（`gacha-dapp`）用環境變數 `VITE_API_URL` 指到這個 Workers 的 URL。

## 已知限制

- Indexer 的 Event topic 目前為佔位值，部署後以合約 ABI 產生的實際 keccak 取代，再補解碼邏輯。
- 管理員認證目前是 Admin Key；正式版改為錢包簽名 + 多簽地址白名單。
- 金庫餘額以鏈上 BuybackVault 合約為準，本 API 只是索引與精算參數。
