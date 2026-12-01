# 星匣 StarBox — 遊戲化收藏 DApp（試玩版 → 可營運整套）

把 21 點、Crash、Dice、Mines、Plinko 包裝成「開卡 / 開箱收藏品」的多鏈 DApp。
玩法不賠 USDT，改抽收藏卡 NFT；72 小時內可按合約鎖定的回購價賣回。

完整計劃書：`~/workspace/your_files/dapp-plan-book/dapp-plan-book.pdf`（17 頁，v1.0 多鏈版）。
本 repo 是按計劃書做的完成品：前端 + 後端 + 合約 + 部署說明。

## 目錄

| 目錄 | 內容 |
| --- | --- |
| `/`（根目錄） | 前端：Vite + React + TypeScript + Tailwind（iOS 26 Liquid Glass，手機優先） |
| `backend/` | 後端 API：Cloudflare Workers（Hono）+ D1 + KV，Indexer、精算器、管理後台 |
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
# 後端測試
cd backend && npm install && npm test && npm run typecheck

# 合約測試
cd contracts && npm install && npx hardhat compile && npx hardhat test
```

## 部署（Tim 的 Cloudflare）

- 前端 → Cloudflare Pages，新專案 **`gacha-dapp`**（不要動 AskASeer 的 `seers` / `seersadmin`）。
  Build command：`npm run build`；Output directory：`dist`；已附 SPA fallback `public/_redirects`。
- 後端 API → Cloudflare Workers（專案 `gacha-dapp-api`）+ D1 + KV，細節見 `backend/README-BACKEND.md`。
- 合約 → BSC Testnet 先行（Phase 1），主網須先完成 `contracts/AUDIT-CHECKLIST.md` 全部項目。部署見 `contracts/DEPLOY.md`。

部署腳本：`scripts/deploy-pages-preview.mjs`（讀 `~/workspace/.secrets/cloudflare-pages-token`，token 絕不印出、不進 repo）。

```bash
node scripts/deploy-pages-preview.mjs
```

## 經濟模型（計劃書第 4 章）

一包 10 USDT，目標期望值 9（莊家優勢 10%）：歸零 40% / 半價 20% / 平手 20% / 雙倍 15% / 5 倍 4% / 10 倍 1%。
保證的是回購價，不是市價；回購價開賣前鎖進合約，事後改不了。

## 安全與合規（先讀再上線）

- 合約：OpenZeppelin（AccessControl / Pausable / ReentrancyGuard）、多簽 + 48h Timelock、單日回購上限、CEI 模式。主網前須完成審計。
- 密鑰：私鑰、助記詞、API key 一律走環境變數 / `wrangler secret put`，絕對不進 repo。
- 合規：換包裝不換法律實質。正式上線前須由律師出具法律意見書，並以 IP + 錢包聲明擋下禁止地區（常見含台灣、澳洲、美國等）。本試玩版不構成法律意見。

## 已知限制

- 前端試玩版：mock 錢包、前端模擬隨機、無真合約；正式版改接 Chainlink VRF + Merkle Root 鎖池。
- 後端 Indexer 的 Event topic 目前為佔位值，部署後以合約 ABI 的實際值取代。
- Solana 版目前只有設計說明（`contracts/solana-design.md`），Phase 3 另開專案。
