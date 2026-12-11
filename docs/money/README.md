# 星匣 · 鏈上儲值與提領

程式在 `server/money/`、`worker/money-cron.ts`、`migrations/0004_money.sql`；測試在 `test/money.test.ts`（假鏈，15 項）。

## 怎麼運作

**儲值**
1. 玩家用錢包登入後，在「儲值」選幣和金額，錢包送出一筆轉帳：從他的錢包轉到 `DEPOSIT_ADDRESS`。
2. App 立刻把交易編號交給伺服器（`POST /api/wallet/deposits`），伺服器查鏈上紀錄，等到 `MONEY_CONFIRMATIONS` 個區塊確認後入帳。
3. 入帳只看鏈上的「轉出地址」：錢一律記到用那個地址登入的錢包帳號，誰回報都一樣，不會記錯人。
4. 同一筆轉帳只會入帳一次（資料庫唯一鍵＋同一個交易裡檢查）。
5. 每分鐘的排程也會掃描轉到儲值地址的紀錄，所以沒回報的儲值（關掉頁面、從別的 App 轉）也會進來。
6. 從不是錢包帳號的地址轉進來的（例如直接從交易所提幣）記為「unmatched」，不入帳，等人工處理（管理報表看得到）。

**提領**
1. 只能提到自己登入的那個錢包地址；申請時就先從餘額扣掉。
2. 金額 ≤ `MONEY_AUTO_WITHDRAW_MAX`，而且 24 小時內自動出款累計 ≤ `MONEY_DAILY_WITHDRAW_MAX`：排進自動出款；超過的進「review」，等你核准。
3. 排程（`gacha-dapp-money` Worker，每分鐘）一次只出一筆：先簽好交易、把簽好的交易和順序號（nonce）存進資料庫，才送出；送出失敗只會重送同一筆，**不會付兩次**。
4. 上鏈失敗（reverted）、被拒絕、被取消、或交易確定永遠上不了鏈（出款錢包的順序號已被別的交易用掉，且超過 3 分鐘仍沒有收據）：退回餘額（帳本 `withdraw_refund`）。
5. 出款錢包的幣或手續費（BNB，至少 0.0005）不夠：那筆會停在佇列、寫明原因，補足後自動繼續。

**安全**
- 出款錢包的私鑰只存在排程 Worker 的加密設定（`HOT_WALLET_KEY`），網站本身沒有。
- 別的網站送來的寫入請求一律 403；所有金額相關的請求都有每分鐘次數限制。
- `MONEY_ALLOWLIST` 有填時，只有名單上的錢包能儲值、提領（其他人轉進來的錢記為 unmatched）。

## 設定（`wrangler.toml` 與 `wrangler.money.toml` 要一致）

| 變數 | 說明 |
|---|---|
| `MONEY` | `on` 才開放 |
| `CHAIN_ID` | 97＝BSC 測試網、56＝BSC 正式網 |
| `CHAIN_RPC_URL` | 選填；預設 publicnode 的公開節點。正式網建議用 NodeReal 等有金鑰的節點 |
| `DEPOSIT_ADDRESS` | 收儲值的地址 |
| `MONEY_TOKENS` | `[{"symbol":"USDT","address":"0x…","decimals":18}, …]`，每種幣都 1:1 算進 USDT 餘額 |
| `MONEY_CONFIRMATIONS` | 幾個區塊確認才入帳／算出款完成（預設 12） |
| `MONEY_MIN_DEPOSIT`、`MONEY_MIN_WITHDRAW` | 最低金額（USDT） |
| `MONEY_AUTO_WITHDRAW_MAX`、`MONEY_DAILY_WITHDRAW_MAX` | 自動出款的單筆與 24 小時上限 |
| `MONEY_ALLOWLIST` | 逗號分隔的錢包地址；空白＝所有錢包帳號 |
| `HOT_WALLET_ADDRESS` | 出款錢包地址（只給管理報表顯示餘額用） |
| `HOT_WALLET_KEY` | **只放在排程 Worker 的 secret**：`npx wrangler secret put HOT_WALLET_KEY -c wrangler.money.toml` |

## 測試網上線步驟

1. 測試網營運錢包 `0x5200eEe907b5051aE6BA5EDe74A0ce54F03EF61B`（私鑰在 `~/.config/gacha-dapp/testnet-operator.key`，權限 600）要有測試 BNB。測試網上，它同時是儲值地址和出款錢包。
2. 部署測試幣（任何人每小時可以用 `faucet()` 領 1,000）：
   ```
   mkdir -p /tmp/solc-build && (cd /tmp/solc-build && npm i solc@0.8.28)
   SOLC_PATH=/tmp/solc-build/node_modules/solc node scripts/deploy-test-tokens.mjs
   ```
   地址寫進 `contracts/test-tokens/addresses.json`，並印出 `MONEY_TOKENS`。
3. 把 `MONEY_TOKENS` 填進兩個 toml，`MONEY = "on"`。
4. `npx wrangler d1 migrations apply gacha-dapp-db --remote`（0004）。
5. `npx wrangler secret put HOT_WALLET_KEY -c wrangler.money.toml`（貼營運錢包私鑰；不要出現在對話或檔案裡）。
6. `npx wrangler deploy -c wrangler.money.toml`，再 `npm run deploy`。
7. 驗證：`/api/config` 的 `money` 有值；用錢包領測試幣、儲值、提領各跑一次；看 `GET /api/admin/money`。

## 營運（管理 API，`x-admin-key` 在 `~/.config/gacha-dapp/admin-key`）

```
K=$(cat ~/.config/gacha-dapp/admin-key); B=https://gacha-dapp.pages.dev
curl -s -H "x-admin-key: $K" $B/api/admin/money | jq          # 待核准、出款中、最近結果、unmatched 儲值、錢包餘額、總額
curl -s -X POST -H "x-admin-key: $K" $B/api/admin/withdrawals/<id>/approve
curl -s -X POST -H "x-admin-key: $K" -H 'content-type: application/json' -d '{"reason":"…"}' $B/api/admin/withdrawals/<id>/reject
```

## 正式網小額內測（之後）

- 建議另開一套：新的 Pages 專案＋新的 D1＋新的排程 Worker，`MODE = "mainnet"`（沒有免費測試額度），不要和測試網的假餘額混在同一個資料庫。
- `CHAIN_ID = "56"`，`MONEY_TOKENS` 用 BSC 正式網 USDT（`0x55d398326f99059fF775485246999027B3197955`，18 位小數），`MONEY_ALLOWLIST` 只填使用者自己的錢包，金額上限調小。
- 出款錢包另外產生（不要用測試網那把），只放少量週轉金；儲值地址之後可以改成多簽冷錢包。
