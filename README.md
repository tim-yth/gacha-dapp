# Voxa Bet

（舊名「星匣 StarBox」。品牌已改為 Voxa Bet；repo、Cloudflare 專案、資料庫、合約名稱與 `starbox:*` 儲存 key 等內部代號沿用舊名，不要改。）

把 25 款小型賭場遊戲包裝成「開卡收藏」的手機網頁 App。每一局的結果由伺服器決定，結束時鑄造一張收藏卡，卡的回購價 = 下注 × 這局的倍率；72 小時內可以把卡賣回，換回餘額。

目前只用測試網額度運作（`wrangler.toml` 的 `MODE = "testnet"`）：新帳號送 100.00 測試 USDT，每 60 分鐘可以再領 100.00，不能提領，不接真錢。

- 正式站：https://gacha-dapp.pages.dev（Cloudflare Pages 專案 `gacha-dapp`）
- 預覽站：https://preview.gacha-dapp.pages.dev（用獨立的預覽資料庫）
- 設計說明與每款遊戲的數學：`README-DESIGN.md`
- 現況、下一步、交接：`docs/rebuild/RESUME.md`；重建規格：`docs/rebuild/BRIEF.md`
- 舊版程式在 git 歷史裡。

## 遊戲

25 款，清單只有一份：`shared/catalog.ts`（名稱、一句話介紹、分類、玩家看到的 RTP 文字、封面）。前端的首頁、遊戲列表、搜尋和後端的參數檢查都讀這份清單。

| 分類 | 遊戲 |
| --- | --- |
| 快玩 | 火箭、骰子、彈珠掉落、拋硬幣、林波、滑軌、氣球 |
| 闖關 | 尋寶挖礦、猜大小、小雞過馬路、高塔攀爬、猜拳連勝 |
| 紙牌 | 21 點、安達巴哈、龍虎鬥、百家樂、紅狗、視訊撲克 |
| 轉盤 | 酒吧轉盤、幸運轉盤、輪盤 |
| 機台 | 骰寶、基諾、鑽石連線、老虎機 |

每款的規則、賠付和 RTP 見 `README-DESIGN.md` 的「數學」一節。

## 目錄

| 路徑 | 內容 |
| --- | --- |
| `src/` | 前端：React 19 + Vite + motion，iOS 27 Liquid Glass 風格，手機優先。見下方「前端」 |
| `shared/` | 前後端共用的純 TypeScript：遊戲清單（`catalog.ts`）、20 張收藏卡（`cards.ts`）、可驗證公平的隨機數（`fair.ts`）、引擎介面（`engine.ts`）、25 款遊戲引擎（`games/<id>.ts`）、API 契約（`api-types.ts`） |
| `server/` `functions/` `migrations/` | 後端 API：Cloudflare Pages Functions（同網域 `/api`，Hono）＋ D1。見下方「後端」 |
| `test/` | 後端測試（Miniflare 記憶體 D1、注入時鐘） |
| `scripts/` | `simulate.ts`（每款遊戲的 RTP 檢查）、`shoot.mjs`（手機截圖）、`gen-card-art.mjs`（產生 20 張卡面 SVG） |
| `public/` | 靜態檔：遊戲封面（`assets/games/`）、卡面（`assets/cards/`）、錢包 Logo（`assets/logos/`）、PWA 圖示、`_headers`（快取標頭）、`_redirects`（所有網址回 `index.html`） |
| `contracts/` | 計劃書階段寫的 Solidity 合約（Hardhat）與說明。從未部署，現在的 App 沒有用到 |
| `docs/rebuild/` | 重建規格（`BRIEF.md`）、交接（`RESUME.md`）、進度（`STATUS.md`）、跨組需求（`REQUESTS.md`） |

## 前端

React 19、Vite 8、motion 12（`motion/react`）、TypeScript。樣式以各元件自己的 CSS 為主，顏色、字級、圓角、動效一律用 token；Tailwind 4 的工具類別可以用，但只當補充。

### 東西放在哪裡

| 路徑 | 內容 |
| --- | --- |
| `src/main.tsx` | 入口：套用偏好設定、按壓效果、鍵盤高度、音效解鎖，然後掛上 App |
| `src/index.css` | 全站樣式：引入 token、重設、字級類別、玻璃類別、按壓效果；寬度 ≥ 640px 時把 App 收成置中的 440px 手機欄位 |
| `src/styles/tokens.css` | 設計 token：系統色（`light-dark()` 淺深兩值）、背景、文字、填色、分隔線、稀有度色、Liquid Glass 材質、字級、圓角、間距、彈簧曲線、圖層順序 |
| `src/ui/` | 元件庫，一律從 `src/ui/index.ts` 匯入：按鈕與玻璃面、分段控制、開關、滑桿、步進器、金額欄、清單（含左滑動作）、Sheet、Alert、頂部提示、圖示、App 圖示、稀有度標籤、數字跳動、空狀態、骨架畫面 |
| `src/app/` | App 外殼：`Shell.tsx`（每個分頁一條導覽堆疊、推頁轉場、左緣滑回、浮動分頁列）、`nav.ts`（History API 導覽）、`routes.tsx`（網址對應頁面，深層頁面與遊戲按需載入）、`Page.tsx`（玻璃導覽列＋會收合的大標題）、`search.ts`（搜尋字串）、`Avatar.tsx`（依帳號產生的漸層頭像） |
| `src/pages/` | 各頁：首頁、遊戲、搜尋、收藏、紀錄、局詳情、帳戶、餘額明細、公平驗證、玩法說明；三個底部面板：卡片詳情（`CardSheet.tsx`）、儲值（`DepositSheet.tsx`）、連接錢包（`WalletSheet.tsx`）；首頁給訪客的錢包登入卡（`LoginCard.tsx`）；錢包清單、偵測、在錢包 App 內開啟與簽名登入流程（`wallets.ts`，連接錢包面板和登入卡共用）；共用片段在 `parts.tsx` |
| `src/game-kit/` | 遊戲共用框架：`GameScreen.tsx`（導覽列、遊戲區、下注面板、玩法說明面板）、`bet.ts`（每款遊戲各自記住下注金額）、`round.ts`（開局、動作、等待、結算；回到遊戲時自動接續進行中的局）、`reveal.tsx`（開卡動畫與賣回／放進收藏）、`CardFace.tsx`（收藏卡卡面）、`types.ts`（遊戲畫面要遵守的契約） |
| `src/games/<id>/` | 25 款遊戲畫面，一款一個資料夾，進入點是 `index.tsx`；`src/games/registry.ts` 是按需載入的登錄表 |
| `src/games/_cards/` | 紙牌遊戲共用的撲克牌元件：牌面、牌背與翻牌（`PlayingCard.tsx`）、花色（`suits.tsx`）、牌桌（`table.tsx`：毛氈、牌靴、發牌飛行、手牌、點數籌碼）、發牌節奏（`timing.ts`）、結果倍率（`ResultBadge.tsx`） |
| `src/games/_shared/` | 轉盤與機台類共用模組（輪盤、幸運轉盤、酒吧轉盤、老虎機、基諾、骰寶、鑽石連線、猜拳）：`audio.ts`（音效）、`spin.ts`（轉盤轉動與停格）、`ResultBadge.tsx`（局末大字倍率）、`util.ts`（小工具）、`g3.css`（共用遊戲區樣式） |
| `src/lib/` | `sound.ts`（Web Audio 合成音效，全站只有一個音效引擎）、`haptics.ts`（觸感回饋）、`motion.ts`（彈簧參數、減少動態判斷）、`settings.ts`（偏好設定）、`format.ts`（金額與倍率一律 2 位小數）、`data.ts`（頁面資料快取）、`press.ts`（按壓效果）、`viewport.ts`（安全區與鍵盤高度） |
| `src/api/` | 前端 API 用戶端（`client.ts`、`endpoints.ts`）與帳戶狀態（`account.tsx` 的 `useAccount()`） |

開發模式另有兩個頁面（正式打包不含）：`/kit` 列出所有 UI 元件與狀態，`/kit/game` 是不連伺服器的範例遊戲，用來看下注面板和開卡。

### 本機開發

前端由 Vite 提供，`/api` 代理到本機的 `wrangler pages dev`（跑 `functions/` 和本機 D1）。

```bash
npm install
npm run db:migrate:local   # 本機 D1，資料在 .wrangler/state-main；migrations 有新檔就再跑一次
npm run build              # dev:api 用 dist/ 當靜態目錄，第一次要先打包一次
npm run dev:api            # API：http://127.0.0.1:8788
npm run dev                # 另開終端機：http://localhost:5173，/api 代理到 8788
```

同時開好幾組（不同的人或代理）時，各用自己的埠和資料目錄，例如（`docs/rebuild/RESUME.md` 第四節）：

```bash
mkdir -p /tmp/lead-static
npx wrangler d1 migrations apply gacha-dapp-db --local --persist-to .wrangler/state-lead
npx wrangler pages dev /tmp/lead-static --port 8793 --persist-to .wrangler/state-lead --binding ADMIN_KEY=lead-local-admin-key-123456
PORT=5177 API_PROXY=http://127.0.0.1:8793 npx vite --bypass-lock --host 127.0.0.1
```

`npm run` 的版本也吃同樣的設定：`AGENT=<名字>` 換資料目錄（`.wrangler/state-<名字>`）、`API_PORT` 換 API 埠、`PORT` 和 `API_PROXY` 給 Vite。

管理功能（`/api/admin/*`）在本機也需要金鑰：在專案根目錄建 `.dev.vars`（已在 `.gitignore`）寫一行 `ADMIN_KEY=至少16個字的隨機字串`，或像上面一樣加 `--binding ADMIN_KEY=…`。

### 測試與檢查

```bash
npm test                          # vitest：shared/ 的引擎與公平隨機、test/ 的後端
npx tsc -b                        # 型別檢查（同 npm run typecheck）
npm run simulate                  # 每款遊戲的 RTP 檢查
ROUNDS=20000 npm run simulate     # 快速版
npm run simulate -- dice crash    # 只跑指定的遊戲
```

`npm run simulate` 直接用 Node 執行 TypeScript（需要 Node 22.18 以上），跑每個引擎匯出的 `rtpCases`（代表性參數＋多步驟遊戲的玩法策略＋文件上的 RTP），印出模擬 RTP 和文件值的對照表。任一案例「模擬 RTP 減 3 個標準誤」仍超過 100%、文件 RTP 超過 100%、或執行出錯，就以 exit code 1 結束。

### 截圖

`scripts/shoot.mjs` 用本機的 Chrome（playwright-core，不另外下載瀏覽器）模擬 iPhone 截圖，預設 390×844、2 倍解析度，並把頁面錯誤和 console 錯誤印出來。

```bash
node scripts/shoot.mjs --url http://127.0.0.1:5173/games/plinko --out /tmp/shots/plinko.png --scheme dark
```

其他參數：`--width` `--height`、`--full`（整頁）、`--wait 1200`、`--click "CSS 選擇器"`、`--tap-text "開始"`（可重複，依序執行）、`--after-wait 900`。Chrome 不在預設位置時設 `CHROME_PATH`。驗收以 390×844 淺色和深色為主，另抽查 360×780 與 430×932。

### 部署

每次更新上線的順序（`docs/rebuild/RESUME.md` 第四節第 8 步）：

1. `git fetch`，確認 GitHub `main` 沒有別人的新 commit；有就先 rebase 或合併。
2. 推上 GitHub `main`（commit 不加 Claude 署名）。
3. 有新的 migration 時先套用到正式資料庫：`npm run db:migrate:remote`。預覽資料庫設定在 `wrangler.toml` 的 `[env.preview]`，套用時要加 `--env preview`。
4. `npm run deploy`（`npm run build` 之後 `wrangler pages deploy dist --project-name gacha-dapp --branch main`）。
5. 驗證：
   - `curl -fsSI https://gacha-dapp.pages.dev/`
   - `curl -fsS https://gacha-dapp.pages.dev/api/config`
   - 在正式站實際玩一局
   - `curl -fsS -H "x-admin-key: $(cat ~/.config/gacha-dapp/admin-key)" https://gacha-dapp.pages.dev/api/admin/report`
6. 記到 `/Users/tim/Desktop/修改紀錄.md`。

要退回上一版：Cloudflare 後台 Pages › gacha-dapp › Deployments，選舊的部署按 Rollback。

## 後端（Pages Functions + D1）

所有 API 都在同網域的 `/api`：`functions/api/[[route]].ts` 把請求交給 `server/app.ts` 的 Hono app，資料存在 D1 `gacha-dapp-db`（預覽站用 `gacha-dapp-db-preview`）。每一局由伺服器用可驗證公平的隨機數（`shared/fair.ts`）和遊戲引擎（`shared/games/`）算出結果；餘額、帳本、卡片、賣回、紀錄全部在伺服器。HTTP 契約（資料格式、錯誤碼、路由表）在 `shared/api-types.ts`。

| 路徑 | 內容 |
| --- | --- |
| `functions/api/[[route]].ts` | Pages Functions 入口 |
| `server/app.ts` | 路由、錯誤格式、相依注入（測試可以換引擎、火箭計時和時鐘） |
| `server/rounds.ts` | 開局、動作、結算鑄卡、火箭計時（時間到自動結算）、等待結果 |
| `server/plays.ts` | 紀錄列表與局詳情 |
| `server/cards.ts` | 卡片列表與摘要、賣回（不會重複入帳）；`/cards/keep` 只為舊版網頁保留，不做任何改變 |
| `server/accounts.ts` | 帳戶快照：先把過期的卡轉成失效，再讀餘額、戰績與待賣回 |
| `server/session.ts` `server/auth.ts` | 訪客 cookie（`sb_session`，資料庫只存雜湊）、錢包簽名登入（EIP-4361）與登出 |
| `server/fairness.ts` `server/seeds.ts` | 種子：顯示目前這組的指紋、換你的種子、換一組並公開舊的伺服器種子 |
| `server/wallet.ts` | 測試網額度領取與餘額明細 |
| `server/feed.ts` | 最近大獎（倍率 ≥ 5 或回購 ≥ 50 的真實局） |
| `server/admin.ts` | 管理報表與暫停開關（`x-admin-key`，每次寫入都記進 `audit_logs`） |
| `server/geo.ts` `server/geo-block.ts` | 地區限制（`GEO_BLOCK`） |
| `server/ratelimit.ts` | 頻率限制（存在 D1） |
| `server/config.ts` | 金額上下限、測試網／正式網設定、公開的 `/api/config` |
| `server/db.ts` `server/dto.ts` `server/env.ts` `server/errors.ts` `server/util.ts` | 資料列型別、資料轉換（分 → USDT）、綁定與型別、錯誤、小工具 |
| `migrations/` | D1 schema（欄位與保證寫在 SQL 註解）；`0003` 把 12/11 以前誤按「收藏」的卡恢復成可賣回 |

### 規則重點

- 伺服器端金額一律是整數「分」，回應是 USDT 數字（2 位小數）。
- 每次餘額變動都和帳本寫在同一個 D1 batch；餘額不會變負（資料庫 CHECK）；開局和動作用 compare-and-swap，同一步不會被套用兩次；結算、賣回有狀態保護，不會重複入帳。
- 每一局：扣下注 → 引擎算出結果 → 鑄一張卡。回購價 = 下注 × `payoutMult`；倍率 = 回購價 ÷ 總下注（21 點加倍、分牌後總下注變大）；卡面和稀有度依倍率決定。
- 回購價 0 的卡直接進收藏；其餘的卡 72 小時內可以賣回，逾時失效（卡留在收藏，但不能再賣回）。「放進收藏」不會放棄回購。
- 火箭由伺服器時鐘決定：領取倍率 = min(畫面上的倍率, 伺服器當下的倍率)，時間到自動結算；爆點只在結束後才公開。
- 限制：每局 0.10–1,000.00 USDT；單局最高回購 測試網 1,000,000.00／正式網 100,000.00（超過會直接拒絕並說明可下的最高金額）；每個帳號 10 秒內最多 20 次開局／動作／等待；每個 IP 每小時最多建立 30 個新訪客。
- 訪客可以直接玩；連接錢包並簽名後換到錢包自己的帳號，不合併訪客的餘額。
- 別的網站送來的寫入請求（瀏覽器標示為跨站，或 Origin 不是本站）一律回 403，避免別人的網頁替訪客換掉或清掉登入狀態。
- 多步遊戲的每個動作都帶上畫面上那一局的步數（`step`）；局面已經往前走（回應沒收到又按一次、另一個分頁），伺服器回 409 `ROUND_CHANGED`，前端重新載入這一局的畫面，不會把動作套到玩家沒看過的局面。

### 設定與金鑰

- `wrangler.toml` 的 `[vars]`：`MODE`（`testnet`：新帳號送 100.00、每 60 分鐘可領 100.00；`mainnet`：不送、不能領）、`GEO_BLOCK`（`off`／`log` 記錄國家／`enforce` 擋開局、動作、賣回）。正式＝頂層設定，預覽＝`[env.preview]`。
- Secret `ADMIN_KEY`（至少 16 個字）：`npx wrangler pages secret put ADMIN_KEY --project-name gacha-dapp`。值只存在本機 `~/.config/gacha-dapp/admin-key`，不進 repo。
- 私鑰、助記詞、API 金鑰一律走環境變數或 secret，不進 repo。

## 上線前要知道的事

- 只有測試網額度，沒有主網入金／出金；介面上「提領」標示為測試網不可用。
- 公平性是「可驗證公平」（伺服器種子＋你的種子＋局數，換種子後可以在瀏覽器重算每一局），沒有上鏈。`contracts/` 的合約從未部署；要上正式網前必須完成 `contracts/AUDIT-CHECKLIST.md`。
- 地區限制目前關閉（`GEO_BLOCK=off`）。`server/geo-block.ts` 的名單是舊範例、含台灣，開啟前要換成律師確認的名單；正式上線前也要先取得法律意見。
- 實體卡兌換顯示「正式上線後開放」，沒有做假流程。
- 錢包連線支援瀏覽器內建錢包（EIP-6963）和用 deep link 在錢包 App 內開啟本站；還沒有接 WalletConnect。
- 各款畫面的驗收進度與待決定事項見 `docs/rebuild/RESUME.md`。
