# Voxa Bet · 多鏈儲值提領交接（2026-12-13）

> 新對話說「繼續 Voxa Bet 多鏈」就從這份開始。另一個對話可能同時在改這個 repo（彈珠自動掉球、按鈕文字截斷、Coinbase 登入、之後的其他功能），**每次改檔前先讀檔、推 GitHub 前先 `git fetch` 並 rebase，不要覆蓋別人的改動**。

## 進度（2026-12-13 晚上）
- **EVM 多鏈程式已完成**（分支 `multichain`，工作副本 `~/.local/share/gacha-dapp-wt/multichain`；說明在 `docs/money/README.md`「多個網路」）：`MONEY_CHAINS` 設定、每個網路各自的入帳掃描／出款／歸集／lease、請求帶 `chainId`（沒帶＝BSC）、提領地址簿分網路、我們自己的地址跨網路檢查、新網路自動補發專屬地址、停用網路的提領只能拒絕；前台儲值／提領「網路」選單；後台資金頁與 Telegram 依網路分開；migration 0013（deposit_addresses 依地址查的索引）。測試 `test/multichain.test.ts`，全套 375 項通過。
- **部署腳本** `scripts/deploy-network.mjs --chain 80002|84532|11155111`：歸集錢包在每個網路的第一筆交易部署 factory，所以 factory／forwarder／每個玩家的儲值地址都和 BSC 相同；`--check` 已確認三條鏈歸集錢包 nonce 都是 0。
- **卡在**：營運錢包 0x5200…F61B 在 Sepolia／Amoy／Base Sepolia 都還是 0，要使用者去水龍頭領（faucets.dev）。領到後：跑部署腳本 → 把印出的 MONEY_CHAINS 填進兩個 toml → 推 main → 遠端 migration 0013（先備份）→ 部署排程 Worker 與網站 → 用 testnet-player.key 在新網路真的儲值／提領一次。
- **免費方案上限**：七條鏈上線後排程撞到「每次執行最多 50 個對外請求」（Workers 免費方案），連 BSC 都失敗；先暫時只跑 BSC 止血，再改成 SELF service binding 每條鏈各自執行（`worker/money-cron.ts`），確認七條鏈游標都會前進。建議使用者升級 Workers Paid。
- **2026-12-13 晚再開 Optimism Sepolia、Arbitrum Sepolia、TRON Nile**（使用者加碼要求 Optimism、Arbitrum）：三條都部署並用 `network-e2e.ts` 在鏈上全過（TRON：自己寫的 TRON 簽名出款、TVM clone 歸集都 OK；Arbitrum 抓到 gas 價格要多給 20%）。現在共 7 個網路：BNB Chain、Polygon、Base、Ethereum、Optimism、Arbitrum、TRON。
- **2026-12-13 晚 Polygon Amoy、Base Sepolia、Ethereum Sepolia 已開放**：使用者領了 faucets.dev 各 0.3；`deploy-network.mjs` 三條都部署成功（factory 與 BSC 同地址，測試幣三條鏈同地址），`network-e2e.ts` 三條都全過（Sepolia 抓到出款 gas 寫死 10 萬不夠，改成估 gas）；`MONEY_CHAINS` 已寫進兩個 toml。
- **TRON（已開啟，見上）**：程式在 main（`shared/tron.ts`、`server/money/tron-tx.ts`、`tron-chain.ts`、`clients.ts`、合約 `contracts/deposits/StarBoxDepositsTron.sol`），說明在 `docs/money/README.md`「TRON」。交易編碼與簽名和 TronWeb 逐位元組一致（`test/tron-tx.test.ts`）；審查 1 個 must_fix（Nile 掃描每批最多 100 個地址）與 should_fix 都已修。營運 TRON 地址 `THSoXdcCzw5JpR75BBmu3rvNMmmyQ9XE8f`、歸集 `TPDwTBH5CVM44ALJcCVFBHxHqdWEXDxXWe`，都還沒有 TRX。**開啟步驟**：使用者到 https://nileex.io/join/getJoinPage 領 TRX＋USDT 到營運地址 → `SOLC_PATH=/tmp/solc-build/node_modules/solc TRONWEB_PATH=/tmp/tron-build/node_modules/tronweb npx vite-node scripts/deploy-tron.mjs`（`--check` 先看；tronweb 要裝在 /tmp/tron-build）→ `npx vite-node scripts/network-e2e.ts -- --chain 3448148188`（真的在 Nile 轉帳、掃描入帳、歸集、出款一次，沒過不要開）→ 把印出的一筆加進兩個 toml 的 `MONEY_CHAINS` → 部署排程 Worker 與網站。主網另外要 `TRONGRID_API_KEY` 與 `minDeposit`（建議 10）。
- **Solana**：還沒開始。

## 目標
在現有 BSC 測試網之外，加入 **Polygon、Base、Ethereum、TRON、Solana** 的 USDT／USDC 儲值與提領（全部先做**測試網**，用測試幣）：
- EVM 三條（同一套做法）：Polygon Amoy（80002）、Base Sepolia（84532）、Ethereum Sepolia（11155111）。
- TRON：Nile 測試網（USDT-TRC20）。
- Solana：devnet（SPL USDT／USDC，測試網用自己發的測試代幣）。
- 玩家在儲值頁選「網路」看到該網路的專屬地址＋QR Code；提領時選網路與地址。**餘額仍是單一 USDT 餘額**（各鏈 USDT／USDC 1:1 入帳）。

## 現況（只有 BSC 測試網 97）
- 說明：`docs/money/README.md`（含「每人專屬儲值地址與歸集」「Google 帳號出入金、提領地址簿、rollover」）。
- 每人專屬地址：`shared/deposit-address.ts`（CREATE2 EIP-1167 clone，salt＝`starbox-deposit:<accountId>`，**salt 字串絕不能改**）；合約 `contracts/deposits/StarBoxDeposits.sol`（factory 0x4D5Be75e8aF1b38064cc205cBaF7da5ecB734be3、forwarder 0x9B378bF23e1463B350f3C828126b8f71A768dF90）、部署 `contracts/deposits/deploy-deposits.mjs`（目前只允許 97）。
- 伺服器：`server/money/config.ts`（MoneySettings 是**單一鏈**：chainId、tokens、depositFactory…，env 在 `wrangler.toml` 與 `wrangler.money.toml`，兩檔要一致）、`deposits.ts`（掃描入帳，`transfersToAny`）、`addresses.ts`（專屬地址、提領地址簿）、`withdrawals.ts`（先簽好存 raw tx 再送、絕不重付）、`sweeps.ts`＋`sweep-chain.ts`（歸集錢包另一把金鑰）、`chain.ts`（ChainClient 介面，viem）、`jobs.ts`、`report.ts`。排程 Worker `worker/money-cron.ts`（每分鐘：卡片自動賣回、出款、通知、上鏈、歸集）。
- 資料表：`deposits`（chain_id 欄位已存在）、`deposit_addresses(account_id, chain_id, …)`、`withdrawals`（chain_id 已存在）、`withdraw_addresses(account_id, chain_id, address…)`、`sweeps`、`chain_cursors`（key 含鏈）——設計上已預留多鏈，但程式只讀單一設定。migrations 目前到 0012。
- 前台：`src/pages/DepositSheet.tsx`、`DepositAddress.tsx`、`WithdrawSheet.tsx`、`WithdrawAddresses.tsx`、`money.tsx`、`QrCode.tsx`。API 型別 `shared/api-types.ts`（MoneyConfigDTO／MoneyResponse 都是單鏈）。後台資金頁 `src/admin/pages/Money.tsx`＋`server/money/report.ts`。
- 金鑰（`~/.config/gacha-dapp/`，600，**絕不印出**）：testnet-operator.key（出款＝營運錢包 0x5200…F61B，EVM 通用地址）、testnet-sweeper.key（歸集 0x9162…c79e）、testnet-player.key（自動測試玩家）、testnet-anchor.key、admin-key。Worker secrets：HOT_WALLET_KEY、SWEEP_KEY、ANCHOR_KEY、TELEGRAM_BOT_TOKEN。EVM 測試網可沿用同一把 operator／sweeper 金鑰（地址相同），TRON、Solana 要新的金鑰格式。

## 建議做法與順序
1. **多鏈架構（EVM 先）**：把 MoneySettings 改成多條鏈（例如 env `MONEY_CHAINS` JSON：每條 chainId、名稱、RPC、explorer、tokens、confirmations、depositFactory／Forwarder、上限），config DTO、MoneyResponse 改成每條鏈各自的專屬地址；入帳掃描、歸集、出款都以鏈為單位跑（各自游標、lease、nonce）。BSC 現有行為與資料不能壞（chain_id 97 的舊資料照舊）。在 Amoy、Base Sepolia、Sepolia 各部署 TestStablecoin（`contracts/test-tokens/`、`scripts/deploy-test-tokens.mjs`）與 deposit factory（放寬部署腳本的鏈白名單），需要各鏈測試幣付手續費：**Sepolia／Amoy／Base Sepolia 的水龍頭多半要登入或驗證碼，請使用者去領到 operator 地址 0x5200eEe907b5051aE6BA5EDe74A0ce54F03EF61B**。
2. **TRON（Nile）**：TronWeb；專屬地址可用 TRON 的 CREATE2（地址前綴 0x41、base58）或 HD 派生；入帳掃描 TRC20 Transfer 事件（TronGrid API）；出款與歸集要處理能量／頻寬（TRX）。
3. **Solana（devnet）**：每人一個由程式派生或 HD 派生的收款帳戶＋關聯代幣帳戶（ATA）；入帳掃描用 getSignaturesForAddress／交易解析；歸集要付 SOL 手續費與租金；發 devnet 測試 SPL 代幣。
4. 前台：儲值頁與提領頁加「網路」選擇（圖示＋名稱，預設 BSC），提醒「只能從同一個網路轉入」；地址簿依網路分開；提領要選網路，地址格式依網路驗證（EVM 0x、TRON T…、Solana base58）。後台資金頁依網路分開顯示錢包餘額與待歸集。Telegram 通知帶網路名稱。
5. 每一步都要有測試（假鏈）、`npx tsc -b`、`npx vitest run`、`npm run build` 全過；遠端 D1 migration 前先 `npx wrangler d1 export gacha-dapp-db --remote --output ~/.config/gacha-dapp/backups/<名稱>.sql` 並 chmod 600；部署後截正式站首頁（手機與電腦）確認排版（`index.html` 開頭的 `<style>@layer …</style>` 不能拿掉）。

## 部署與規則（照舊）
- 部署：`git fetch` → rebase → 推 GitHub `main`（commit **不加 Claude 署名**）→ 遠端 migration（先備份）→ `npx wrangler deploy -c wrangler.money.toml`（排程）→ `npm run deploy`（網站）→ 驗證 `/api/config`、後台 `/admin`、正式站截圖 → 記 `/Users/tim/Desktop/修改紀錄.md`。
- 子代理：同時最多 2–3 個、用 `opus-xhigh`、每個範圍小、分段寫檔；中轉站會 429／524。本機測試埠請挑沒人用的（8821 以上、5213 以上），不要關別人的程序。
- 介面文案不要技術用語；三語字典（`src/i18n/*`、`server/i18n/*`）都要補。
