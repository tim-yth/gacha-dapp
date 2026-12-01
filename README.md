# 星匣 StarBox — 遊戲化收藏 DApp（試玩版 → 可營運整套）

把 21 點、Crash、Dice、Mines、Plinko 包裝成「開卡 / 開箱收藏品」的多鏈 DApp。
玩法不賠 USDT，改抽收藏卡 NFT；72 小時內可按合約鎖定的回購價賣回。

完整計劃書：`~/workspace/your_files/dapp-plan-book/dapp-plan-book.pdf`（17 頁，v1.0 多鏈版）。
本 repo 是按計劃書做的完成品：前端 + 後端 + 合約 + 部署說明。

## 目錄

| 目錄 | 內容 |
| --- | --- |
| `/`（根目錄） | 前端：Vite + React + TypeScript + Tailwind（iOS 26 Liquid Glass，手機優先） |
| `server/` `functions/` `migrations/` | 後端 API：Cloudflare Pages Functions（同網域 `/api`，Hono）+ D1，見下方「後端」 |
| `contracts/` | 合約：Solidity + Hardhat（Collection / PoolManager / GameEngine / BuybackVault / Treasury / Redemption，Chainlink VRF） |
| `scripts/` | Claude 前期留下的 RTP 校準探索腳本（非正式流程） |

## 快速開始（本地試玩）

```bash
# 前端（試玩版，mock 錢包，1,000 試玩幣，不接真錢）
npm install
npm run build
npm run dev        # http://localhost:5173
```

前端功能：大廳、21 點開卡、火箭開箱 Crash、骰子寶箱 Dice、尋寶 Mines、彈珠 Plinko、
卡池、我的收藏（72h 回購倒數）、開局紀錄（VRF 證明）、公平驗證、說明中心。
試玩幣輸光可一鍵重置。

```bash
# 後端測試（Miniflare 記憶體 D1）與型別檢查
npm test && npx tsc -b

# 合約測試
cd contracts && npm install && npx hardhat compile && npx hardhat test
```

## 部署（Tim 的 Cloudflare）

- 前端 → Cloudflare Pages，新專案 **`gacha-dapp`**（不要動 AskASeer 的 `seers` / `seersadmin`）。
  Build command：`npm run build`；Output directory：`dist`；已附 SPA fallback `public/_redirects`。
- 後端 API → 同一個 Pages 專案的 Functions（`/api`）+ D1（`gacha-dapp-db`），見下方「後端」。
- 合約 → BSC Testnet 先行（Phase 1），主網須先完成 `contracts/AUDIT-CHECKLIST.md` 全部項目。部署見 `contracts/DEPLOY.md`。

部署腳本：`scripts/deploy-pages-preview.mjs`（讀 `~/workspace/.secrets/cloudflare-pages-token`，token 絕不印出、不進 repo）。

```bash
node scripts/deploy-pages-preview.mjs
```

## 後端（Pages Functions + D1）

所有 API 都在同網域的 `/api`：`functions/api/[[route]].ts` 把請求交給 `server/app.ts` 的 Hono app，資料存在 D1 `gacha-dapp-db`。
每一局由伺服器用可驗證隨機（`shared/fair.ts`）和遊戲引擎（`shared/games/`）算出結果；餘額、帳本、卡片、回購、紀錄全部在伺服器。HTTP 契約在 `shared/api-types.ts`。

### 結構

| 路徑 | 內容 |
| --- | --- |
| `functions/api/[[route]].ts` | Pages Functions 入口 |
| `server/app.ts` | 路由、錯誤格式、相依注入（測試可換引擎、火箭計時與時鐘） |
| `server/rounds.ts` | 開局、動作、結算鑄卡、火箭計時（到時自動結算）、等待結果 |
| `server/cards.ts` | 卡片清單與摘要、賣回（不會重複入帳）、收藏 |
| `server/session.ts` `server/auth.ts` | 訪客 cookie（`sb_session`，資料庫只存雜湊）、錢包簽名登入（EIP-4361） |
| `server/fairness.ts` | 種子：公開雜湊、換你的種子、換一組並公開舊的伺服器種子 |
| `server/wallet.ts` `server/feed.ts` `server/admin.ts` | 測試網儲值與明細、真實大獎、管理報表與暫停 |
| `server/geo.ts` `server/geo-block.ts` `server/ratelimit.ts` | 地區限制（名單待律師確認）、頻率限制 |
| `migrations/` | D1 schema（欄位與保證寫在 SQL 註解） |
| `src/api/` | 前端 API 用戶端與帳戶狀態（`useAccount()`） |
| `test/` | 後端測試（Miniflare 記憶體 D1，注入時鐘） |
| `scripts/simulate.ts` | 每款遊戲的 RTP 模擬檢查 |

### 本機開發

```bash
npm run db:migrate:local      # 本機 D1（.wrangler/state-main）；migrations 有新檔就再跑一次
mkdir -p /tmp/api-static
npx wrangler pages dev /tmp/api-static --port 8788 --persist-to .wrangler/state-main   # 只跑 /api
npm run dev                   # 另一個終端機：前端 http://localhost:5173，/api 代理到 8788
```

管理功能在本機需要金鑰：在專案根目錄建 `.dev.vars`（已在 .gitignore）寫一行 `ADMIN_KEY=至少16個字的隨機字串`，或在 `pages dev` 後面加 `--binding ADMIN_KEY=…`。

```bash
npm test                          # 引擎＋後端測試
npx vitest run test               # 只跑後端
npx tsc -b                        # 型別
npm run simulate                  # 每款遊戲 RTP（ROUNDS=20000 快速版；npm run simulate -- dice crash 只跑幾款）
```

### 部署

```bash
npx wrangler d1 migrations apply gacha-dapp-db --remote               # 有新的 migration 時先跑
npm run deploy                                                        # tsc + vite build + wrangler pages deploy
npx wrangler pages secret put ADMIN_KEY --project-name gacha-dapp     # 第一次部署前設定（至少 16 個字）
```

設定在 `wrangler.toml` 的 `[vars]`：`MODE`（`testnet`：新帳號送 100.00、可領測試額度；`mainnet`：不送、不能領）、`GEO_BLOCK`（`off`／`log` 記錄國家／`enforce` 擋開局、動作、賣回）。
上線後檢查：`curl -fsS https://gacha-dapp.pages.dev/api/config`；`curl -fsS -H "x-admin-key: $ADMIN_KEY" https://gacha-dapp.pages.dev/api/admin/report`。

### 規則重點

- 伺服器端金額一律是整數「分」，回應是 USDT 數字（2 位小數）。
- 每次餘額變動都和帳本寫在同一個 D1 batch；餘額不會變負（資料庫 CHECK）；開局與動作用 compare-and-swap，不會重複套用；結算、賣回有狀態保護，不會重複入帳。
- 每一局：扣下注 → 引擎結果 → 鑄卡（回購價 = 下注 × payoutMult；倍率 = 回購 ÷ 總下注；卡面、稀有度依倍率）；回購 0 直接收藏，其餘 72 小時內可賣回，逾時失效。
- 火箭由伺服器時鐘決定：領取倍率 = min(畫面倍率, 伺服器當下倍率)，時間到自動結算；爆點只在結束後出現。
- 限制：每局 0.10–1,000.00 USDT；單局最高回購 測試網 1,000,000.00／正式 100,000.00；每帳號 10 秒內最多 20 次開局／動作／等待；每個 IP 每小時最多 30 個新訪客。

## 經濟模型（計劃書第 4 章）

一包 10 USDT，目標期望值 9（莊家優勢 10%）：歸零 40% / 半價 20% / 平手 20% / 雙倍 15% / 5 倍 4% / 10 倍 1%。
保證的是回購價，不是市價；回購價開賣前鎖進合約，事後改不了。

## 安全與合規（先讀再上線）

- 合約：OpenZeppelin（AccessControl / Pausable / ReentrancyGuard）、多簽 + 48h Timelock、單日回購上限、CEI 模式。主網前須完成審計。
- 密鑰：私鑰、助記詞、API key 一律走環境變數 / `wrangler secret put`，絕對不進 repo。
- 合規：換包裝不換法律實質。正式上線前須由律師出具法律意見書，並以 IP + 錢包聲明擋下禁止地區（常見含台灣、澳洲、美國等）。本試玩版不構成法律意見。

## 已知限制

- 前端試玩版：mock 錢包、前端模擬隨機、無真合約；正式版改接 Chainlink VRF + Merkle Root 鎖池。
- 後端目前只有測試網額度（`MODE=testnet`），沒有主網入金／出金。
- Solana 版目前只有設計說明（`contracts/solana-design.md`），Phase 3 另開專案。
