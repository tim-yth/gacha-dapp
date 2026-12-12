# A 組進度：每人專屬儲值地址的合約與歸集

- [x] 1 合約 contracts/deposits/StarBoxDeposits.sol
- [x] 2 部署腳本 scripts/deploy-deposits.mjs ＋ 部署到 BSC 測試網
- [x] 3a server/money/sweeps.ts、sweep-chain.ts、migrations/0012_sweeps.sql（tsc 過）
- [x] 3b 通知（server/notify：歸集錢包手續費不足，format.ts sweeperGasText、jobs.ts sweeperWallet）
- [x] 4 worker/money-cron.ts、兩個 toml（DEPOSIT_FACTORY／DEPOSIT_FORWARDER）
- [x] 5 test/sweeps.test.ts（7 個全過；notify.test.ts 13 個全過）
- [x] 6 docs/money/README.md「每人專屬儲值地址與歸集」（放在 B 組那節之後；手續費數字已用實測更新）
- [x] 7 端到端（scripts/sweep-once.ts，帳號 e2e-sweep-20261212 → 0xE5388c9817C8932fe8E1dE4D709c7eB8DC408d06）
  - 轉入 5 USDT 0xabb5bbb70ef698dd1af6b1cbd2bb9742f48c35abacf850fc48cdb6ccfb31cc30
  - 歸集（含部署 clone，93,646 gas）0x9defc51075de3108f35fa16b4bfb125f9cc8a3e131d0392e2a583d7b9de1aaba；出款錢包 105990→105995
  - 再轉 1 USDT 0x85b9ec31e9b85f1ca71cc269d71aed398cf725c9d35842f9195dc85f8c477d0a，歸集（50,823 gas）0x58ce8e4e42a4ce236d18ddfaa60f76df73ad12bb38c0c6bcd76f446ac2372a3b；105995→105996

## 設計決定
- 未歸集的判斷：deposits 加 sweep_id／swept_at（0012）；只看 status credited、to_address＝用目前 factory 由 account_id 算出的地址（不依賴 deposit_addresses 表）。
- 一次只有一筆歸集在途（專用歸集錢包，nonce 不會跟出款／上鏈衝突）。
- 簽好時 deposits.sweep_id＝這筆（佔住）；確認後 swept_at；失敗把 sweep_id 清回 NULL。地址餘額 0 → 直接 swept_at（不掛 sweep_id）。共用地址（to_address NULL）→ 直接 swept_at。
- 手續費不足：sweep_state 'low_gas'（JSON），notify 讀它、6 小時一次 Telegram（key low:sweeper）；送出新歸集或沒東西可歸集時刪掉。
- cron：runSweepJobs 自己的 lease 'sweep-cron'、RUN_MS 25 秒，放在 money-cron.ts 最後。

## 已部署（BSC 測試網 97，2026-12-12）
- factory 0x4D5Be75e8aF1b38064cc205cBaF7da5ecB734be3（見 contracts/deposits/address.json）
- forwarder 0x9B378bF23e1463B350f3C828126b8f71A768dF90
- 歸集錢包 0x9162e4F79C0f80a3415bD397c0e8BeFA7c48c79e（~/.config/gacha-dapp/testnet-sweeper.key，補 0.02 tBNB：0xac05fbe6…）
- 部署 tx 0x5bc92f22ed34cd5e322ae9ccb66867a493c02604a104b517c4275c80bda579e0；addressOf＝depositAddressFor 4 個帳號一致

## 完成（2026-12-12）— 上線由主代理做
- 檢查：`npx tsc -b` 0 錯誤；`npx vitest run test/sweeps.test.ts test/notify.test.ts` 20 個全過（money.test.ts 24 個也過）。
- 上線順序：`npx wrangler d1 migrations apply gacha-dapp-db --remote`（0011、0012）→ `npx wrangler secret put SWEEP_KEY -c wrangler.money.toml < ~/.config/gacha-dapp/testnet-sweeper.key` → 部署排程 Worker `npx wrangler deploy -c wrangler.money.toml` → 部署網站。
- 注意：wrangler.toml 填了 DEPOSIT_FACTORY／DEPOSIT_FORWARDER，網站部署後就會開專屬地址（personalAddresses: true），migration 必須先套。
