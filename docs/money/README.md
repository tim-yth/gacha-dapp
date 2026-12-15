# Voxa Bet · 鏈上儲值與提領

程式在 `server/money/`、`worker/money-cron.ts`、`migrations/0004_money.sql`；測試在 `test/money.test.ts`（假鏈，24 項）。Telegram 通知與一鍵核准見下面「Telegram 通知與一鍵核准」。

## 怎麼運作

**儲值**
1. 玩家用錢包登入後，在「儲值」選幣和金額，錢包送出一筆轉帳：從他的錢包轉到 `DEPOSIT_ADDRESS`。（另一種：轉到每人專屬儲值地址，錢包和 Google 帳號都能用，見下面。）
2. App 立刻把交易編號交給伺服器（`POST /api/wallet/deposits`），伺服器查鏈上紀錄，等到 `MONEY_CONFIRMATIONS` 個區塊確認後入帳。
3. 入帳只看鏈上的「轉出地址」：錢一律記到用那個地址登入的錢包帳號，誰回報都一樣，不會記錯人。
4. 同一筆轉帳只會入帳一次（資料庫唯一鍵＋同一個交易裡檢查）。
5. 排程也會掃描轉到儲值地址的紀錄（每條鏈每 5 分鐘一次，錯開；見「D1 寫入量」），所以沒回報的儲值（關掉頁面、從別的 App 轉）也會進來。
6. 從不是錢包帳號的地址轉進來的（例如直接從交易所提幣）記為「unmatched」，不入帳，等人工處理（管理報表看得到）。

**提領**
1. 提到自己登入的錢包，或提領地址簿裡已生效的地址（見下面「提領地址簿」）；儲值要先下注滿（rollover）；申請時就先從餘額扣掉。
2. 金額 ≤ `MONEY_AUTO_WITHDRAW_MAX`，而且 24 小時內自動出款累計 ≤ `MONEY_DAILY_WITHDRAW_MAX`：排進自動出款；超過的進「review」，等你核准。
3. 排程（`gacha-dapp-money` Worker，每分鐘；有待出款才拿 lease）一次只出一筆：先簽好交易、把簽好的交易和順序號（nonce）存進資料庫，才送出；送出失敗只會重送同一筆，**不會付兩次**。
4. 上鏈失敗（reverted）、被拒絕、被取消、或交易確定永遠上不了鏈（出款錢包的順序號已被別的交易用掉，且超過 3 分鐘仍沒有收據）：退回餘額（帳本 `withdraw_refund`）。
5. 出款錢包的幣或手續費（BNB 至少 0.0005；其他網路見 `config.ts` 的 `minGasWei`）不夠：那筆會停在佇列、寫明原因，補足後自動繼續。

**安全**
- 出款錢包的私鑰只存在排程 Worker 的加密設定（`HOT_WALLET_KEY`），網站本身沒有。
- 別的網站送來的寫入請求一律 403；所有金額相關的請求都有每分鐘次數限制。
- `MONEY_ALLOWLIST` 有填時，只有名單上的錢包地址或 Google email 能儲值、提領（其他人轉進來的錢記為 unmatched）。

## Google 帳號出入金、提領地址簿、rollover

程式在 `server/money/addresses.ts`（專屬地址、地址簿）、`deposits.ts`、`withdrawals.ts`；`migrations/0011_personal_deposits.sql`；測試在 `test/money.test.ts`。

**誰可以出入金**：錢包帳號和 Google 帳號（`accounts.kind` = wallet／google）；訪客永遠不行。`MONEY_ALLOWLIST` 有填時，錢包比對地址、Google 比對 email（都轉小寫）。

**每人專屬儲值地址**（`DEPOSIT_FACTORY`、`DEPOSIT_FORWARDER` 都有填才開）
1. 玩家第一次打開儲值（`GET /api/wallet/money`）時，用 `shared/deposit-address.ts` 算出他的地址（CREATE2，合約還沒部署也能先收錢），存進 `deposit_addresses`，之後永遠是同一個；回傳 `depositAddress`。設定沒填時是 null、`/api/config` 的 `personalAddresses: false`。
2. 從任何地方轉到這個地址（別的錢包、交易所）都記給**地址的主人**，`deposits.to_address` ＝該地址；共用地址的舊流程不變（`to_address` NULL，只認轉出的錢包帳號）。
3. 入帳規則和共用地址一樣：`MONEY_CONFIRMATIONS` 個確認、同一筆只入一次、捨去到分；低於 `MONEY_MIN_DEPOSIT` 的記為 unmatched（帳號有記，等人工處理），擋掉灰塵和地址污染。
4. 兩條路：玩家回報交易編號（`POST /api/wallet/deposits`，誰回報都只記給地址主人），以及排程每 5 分鐘掃描——每條鏈一個游標（`chain_cursors` 的 `scan:<鏈>`，涵蓋這條鏈所有幣、共用地址和專屬地址；第一次發地址時就建立），每次 `eth_getLogs` 一次查所有幣、最多 200 個地址（TRON 100）、每段 500 個區塊。地址很多時（上千）每次掃描的 RPC 次數會跟著變多，到時要改成只掃最近有動靜的地址。
5. 從專屬地址轉到共用儲值地址的錢（歸集；測試網出款錢包＝共用儲值地址）不算新的儲值，也不會變成不明來源。

**提領地址簿**
- `POST /api/wallet/withdraw-addresses` `{ address, label? }`：新增（標籤最多 40 字）；`POST /api/wallet/withdraw-addresses/remove` `{ address }`：移除。都回 `{ ok, addresses }`。
- 新地址要等 `WITHDRAW_ADDRESS_DELAY_MINUTES`（`activeAt`）才能用：被偷登入的人沒辦法馬上加自己的地址把錢領走。移除後再加回來要重新等。新增時寫 `audit_logs`（actor `player`），排程用 Telegram 通知站長。
- 不能加：格式不對、自己登入的錢包（本來就能用）、Voxa Bet 自己的地址（共用儲值地址、任何人的專屬儲值地址、出款錢包、幣和儲值合約）；每人最多 10 個。
- 錢包帳號自己的錢包永遠可用，排在清單第一個（`own: true`，不存表、不能移除）。
- `POST /api/wallet/withdrawals` 的 `toAddress`：必須是自己的錢包或已生效的地址簿地址；錢包帳號沒給＝自己的錢包，Google 帳號一定要給。其他（自動上限、每日上限、人工核准、一次出一筆）照舊。

**rollover（防洗錢）**
- 儲值入帳時 `accounts.wager_due_cents += 入帳金額 × DEPOSIT_ROLLOVER`；每次下注（開局、加倍、分牌）扣掉下注額，最低到 0。
- 還沒下注滿（`wager_due_cents > 0`）就提領：400 `LIMIT`「儲值的錢要先下注滿 {金額} USDT 才能提領。」；`GET /api/wallet/money` 的 `wagerDue` 是還差多少。
- `DEPOSIT_ROLLOVER = 0`：完全不限制（`wagerDue` 回 0，之前累積的也不算）。測試網的免費額度、faucet 不算儲值，不用下注。

## 每人專屬儲值地址與歸集

程式在 `server/money/sweeps.ts`（歸集）、`sweep-chain.ts`（鏈上呼叫）；合約 `contracts/deposits/StarBoxDeposits.sol`、部署腳本 `scripts/deploy-deposits.mjs`、部署結果 `contracts/deposits/address.json`；`migrations/0012_sweeps.sql`；測試在 `test/sweeps.test.ts`。

**合約**（BSC 測試網 97，2026-12-12 部署）
- `StarBoxDepositFactory` `0x4D5Be75e8aF1b38064cc205cBaF7da5ecB734be3`（`DEPOSIT_FACTORY`）：用 CREATE2 為每個帳號部署一個極小的轉發合約（EIP-1167 clone），地址＝`addressOf(depositSalt(帳號))`，和 `shared/deposit-address.ts` 的 `depositAddressFor` 一致。地址在部署前就能收錢；第一次歸集時才部署。
- `StarBoxDepositForwarder` `0x9B378bF23e1463B350f3C828126b8f71A768dF90`（`DEPOSIT_FORWARDER`）：每個 clone 的實作，只聽 factory 的話，只能把**整筆餘額**轉到 `sweepTo`。
- `sweep(salts, tokens)`：對每個地址、每種幣，有餘額就轉到 `sweepTo`（出款錢包 `0x5200eEe907b5051aE6BA5EDe74A0ce54F03EF61B`），發 `Swept` 事件；餘額 0 跳過。`sweepNative(salts)` 處理誤轉進來的 BNB（目前只能手動呼叫）。只有 owner（歸集錢包）能呼叫；`setSweepTo`、`transferOwnership` 也只有 owner。

**錢包分工**（三把金鑰都只在排程 Worker，網站永遠沒有）
| 錢包 | 地址（測試網） | 金鑰 | 用途 |
|---|---|---|---|
| 出款錢包 | `0x5200eEe9…F61B` | `HOT_WALLET_KEY` | 付提領；也是共用儲值地址與 `sweepTo` |
| 歸集錢包 | `0x9162e4F7…c79e` | `SWEEP_KEY`（本機 `~/.config/gacha-dapp/testnet-sweeper.key`） | factory owner，只送 `sweep`，身上只放手續費 BNB |
| 上鏈錢包 | （見 docs/anchor） | `ANCHOR_KEY` | 種子承諾與牌局上鏈 |

歸集錢包只能把錢送到 `sweepTo`，金鑰外洩最多被拿去付手續費，拿不走玩家的錢。歸集錢包和出款錢包分開，nonce 不會互相卡住。

**流程**（排程 Worker 每分鐘，先只讀資料庫看有沒有要歸集的，有才拿自己的 lease `sweep-cron`，最多 25 秒；出錯只記 log，不影響入帳、出款、上鏈、通知、卡片賣回）
1. 找已入帳（`deposits.status = credited`）、`to_address` 是專屬地址、還沒歸集（`swept_at`、`sweep_id` 都是 NULL）的儲值；共用地址的儲值直接標 `swept_at`（錢本來就在出款錢包）。
2. 按（地址, 幣）用鏈上 `balanceOf` 確認：有餘額才放進這批；已經是 0（之前的歸集已經一起搬走）的直接標 `swept_at`，不掛 `sweep_id`。只入帳、還沒確認的錢不會單獨觸發歸集，但同地址下一次歸集會一起搬。
3. 一批最多 20 個地址。先估手續費（gas × gas price，含 30% 餘裕）；歸集錢包 BNB 不夠就停，寫 `sweep_state.low_gas`，Telegram 會發「歸集錢包手續費不足」（最多 6 小時一次），補 BNB 後下一分鐘自動繼續。
4. **先簽好、存 `sweeps`（raw_tx、nonce、tx_hash）並把這批儲值的 `sweep_id` 佔住，才送出**；送出失敗或 60 秒沒上鏈就重送同一筆，絕不重簽。同時只有一筆在途。
5. 等 `MONEY_CONFIRMATIONS` 個確認後標 `done`：`moved` 記 `Swept` 事件實際搬了多少，這批儲值（以及同地址同幣、在這個區塊以前入帳的）標 `swept_at`。交易失敗（revert）或 nonce 已被用掉超過 3 分鐘 → `failed`，`sweep_id` 清回 NULL，下一分鐘重新歸集（同一次執行不重試）。
6. 入帳程式（deposits.ts）看到「專屬地址 → 共用地址」的轉帳會略過，不會重複入帳。

**手續費**（2026-12-12 測試網實測，gas price 約 0.1 gwei）：一個地址第一次歸集要先部署 clone，約 9.4 萬 gas（0.0000112 BNB）；之後同一個地址約 5.1 萬 gas（0.0000051 BNB）；同一批每多一個地址或一種幣，加約 3–8 萬 gas。程式估 gas 會多留 30%＋3 萬，歸集錢包放 0.01–0.02 BNB 可以用很久。

**端到端測試**（測試網，`scripts/sweep-once.ts`）：測試玩家錢包轉 USDT 到某個帳號的專屬地址，再用 `processSweeps`（記憶體裡的 D1）真的歸集到出款錢包，印出前後餘額和交易連結。實測：轉入 [0xabb5bbb7…](https://testnet.bscscan.com/tx/0xabb5bbb70ef698dd1af6b1cbd2bb9742f48c35abacf850fc48cdb6ccfb31cc30)、歸集 [0x9defc510…](https://testnet.bscscan.com/tx/0x9defc51075de3108f35fa16b4bfb125f9cc8a3e131d0392e2a583d7b9de1aaba)（5 USDT，含部署 clone），再轉 1 USDT 歸集 [0x58ce8e4e…](https://testnet.bscscan.com/tx/0x58ce8e4e42a4ce236d18ddfaa60f76df73ad12bb38c0c6bcd76f446ac2372a3b)。

**指令**
```sh
# 部署 factory＋forwarder（已做過；會寫 contracts/deposits/address.json）
node scripts/deploy-deposits.mjs
# 歸集錢包金鑰設到排程 Worker（只做一次；不要印出金鑰）
npx wrangler secret put SWEEP_KEY -c wrangler.money.toml < ~/.config/gacha-dapp/testnet-sweeper.key
# 新增資料表
npx wrangler d1 migrations apply gacha-dapp-db --remote
# 測試網端到端（玩家錢包轉 5 USDT → 專屬地址 → 歸集到出款錢包）
npx vite-node scripts/sweep-once.ts -- --account <帳號 id> --fund 5
# 查歸集狀況
npx wrangler d1 execute gacha-dapp-db --remote --command "SELECT id, status, reason, tx_hash, attempts FROM sweeps ORDER BY created_at DESC LIMIT 10"
```

## 多個網路（Polygon、Base、Ethereum；2026-12-13）

程式在 `server/money/config.ts`（`MONEY_CHAINS` 網路表、`networkSettings`）、`server/app.ts`（請求帶 `chainId`）；部署腳本 `scripts/deploy-network.mjs`、部署結果 `contracts/networks/<chainId>.json`；測試在 `test/multichain.test.ts`（假鏈，三個網路）。

- **餘額還是一個 USDT 餘額**：每個網路的每種幣都 1:1 入帳。限額（最低金額、自動出款單筆與 24 小時上限、新地址等候、rollover、名單）是**所有網路合計**。
- **主網路**＝`CHAIN_ID`（目前 BSC 測試網 97），設定照舊；其他網路寫在 `MONEY_CHAINS`（JSON）：
  ```
  MONEY_CHAINS = '[{"chainId":80002,"tokens":[{"symbol":"USDT","address":"0x…","decimals":18}],"depositFactory":"0x…","depositForwarder":"0x…","confirmations":30}]'
  ```
  每個網路可另填 `rpcUrl`、`depositAddress`（預設同 `DEPOSIT_ADDRESS`）。網路名稱、區塊瀏覽器、手續費幣（BNB／POL／ETH）、最低手續費、測試幣水龍頭在 `config.ts` 的 `MONEY_CHAINS` 表。`MONEY_CHAINS` 寫錯（不支援的網路、主網和 MODE 不一致、重複、只填 factory 沒填 forwarder、幣清單壞掉）**整個金流會關掉**並記 log，不會悄悄少一個網路。
- **每人專屬地址在每個網路都一樣**：factory 是歸集錢包在每個網路的**第一筆交易**部署的，所以 factory／forwarder 地址都和 BSC 測試網相同（`0x4D5B…4be3`／`0x9B37…dF90`），玩家地址也就相同（和交易所一樣，一個 0x 地址收所有 EVM 網路）。`deploy-network.mjs` 會檢查歸集錢包在那個網路還沒送過任何交易，送過就拒絕部署。**所以歸集錢包在新網路上不可以先做別的事。**
- **提領地址簿分網路**（交易所在不同網路的收款地址可能不同）；自己登入的錢包在每個網路都能直接提。「我們自己的地址」檢查跨所有網路（任何網路的專屬地址、factory、幣合約都不能當提領地址）。
- **排程**：每個網路各自一個 lease（主網路沿用 `money-cron`／`sweep-cron`，其他是 `money-cron:<chainId>`／`sweep-cron:<chainId>`），同時跑，一個網路的節點慢不會拖住其他網路。入帳游標（`chain_cursors`）、出款 nonce、歸集都以網路為單位。
- **出款錢包、歸集錢包在每個 EVM 網路都是同一把金鑰、同一個地址**，但每個網路要各自放手續費（BNB／POL／ETH）。手續費不夠時那個網路的出款或歸集會停、寫原因，補足後自動繼續。
- **上鏈前先核對網路**（`server/money/verify.ts`）：入帳、新的出款、補發專屬地址之前，先確認節點回報的 chain id、每種幣鏈上的 `decimals()`、factory 算出的專屬地址都和設定一致（USDT 在 BSC 是 18 位、在 Polygon／Ethereum／Base 多半是 6 位，抄錯會讓一筆小錢入帳成天文數字）。不一致時那個網路**不入帳、不出新款**，排程 log 會寫「network check: …」，其他網路照常。排隊中的提領若金額和現在設定的小數位數對不上，會改成等你核准。
- **拿掉一個網路**：`MONEY_CHAINS` 拿掉後，那個網路上**已送出**的提領仍會用內建網路表跟到完成（失敗就退回餘額），排隊中的改成等你核准（只能拒絕＝退回餘額）。正式網上每個額外網路都要寫自己的 `depositAddress`（合約錢包在別的網路不是我們的）。
- **出款要看到轉帳才算完成**（所有網路）：收據成功之外，還要在收據裡看到「出款錢包 → 收款地址、這個幣、這個金額」的 Transfer；沒有就改成等你核准並寫明原因（有的幣回傳失敗但不 revert，等於沒轉）。
- **API**：`/api/config` 的 `money.networks`（主網路在第一個）；`GET /api/wallet/money` 的 `networks[]`（每個網路的專屬地址、提領地址簿）；儲值回報、新增／移除提領地址、提領都可以帶 `chainId`，沒帶＝主網路（舊版 App 照常能用）。儲值、待確認、提領紀錄都帶 `chainId`。

**已開的測試網**（2026-12-13 部署並用 `scripts/network-e2e.ts` 在鏈上實測：轉帳→掃描入帳→歸集→出款 1 USDT 全過）
| 網路 | chainId | 測試 USDT | 測試 USDC | factory／forwarder | 確認數 |
|---|---|---|---|---|---|
| Polygon Amoy（節點用 Tenderly，publicnode 會對 Cloudflare 限流） | 80002 | `0xF095430Be5E36aB61d5580f18790053CF05e36da` | `0x5D4b50Fe4F1094Edd02b782dC9838De0d15006c5` | 同 BSC | 30 |
| Base Sepolia | 84532 | 同上 | 同上 | 同 BSC | 20 |
| Ethereum Sepolia | 11155111 | 同上 | 同上 | 同 BSC | 12 |
| Optimism Sepolia | 11155420 | 同上 | 同上 | 同 BSC | 20 |
| Arbitrum Sepolia | 421614 | 同上 | 同上 | 同 BSC | 40（約 0.25 秒一個區塊） |
| TRON Nile | 3448148188 | 官方測試 USDT `TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf`（6 位） | — | factory `TL2v3nw5M8zDxxnqVWkLDXDLbQkvXNddBn`、forwarder `TWxtLdURTf3FVdYKJSbvP3M76ho2h8myw2` | 20 |

三條鏈的測試幣地址也相同（營運錢包在每條鏈的交易順序一樣）；每種幣都有 `faucet()`（每小時 1,000），營運錢包各鑄了 10 萬。部署結果在 `contracts/networks/<chainId>.json`。手續費幣（2026-12-13 使用者從 faucets.dev 各領 0.3）：Amoy 的 gas 約 60 gwei 最貴，營運錢包剩約 0.1 POL，要多注意。
**出款 gas 用估的**：代幣轉帳 gas＝節點估計×1.3＋1 萬（最少 10 萬、最多 300 萬）。Sepolia 改過 gas 計價後一筆轉帳要約 14.2 萬，原本寫死 10 萬會失敗（實測抓到）。**gas 價格多給 20%**：Arbitrum 的 `eth_gasPrice` 剛好等於當下 base fee，base fee 一跳交易就被丟掉（實測抓到），出款與歸集都用報價×1.2。
**排程分開執行**（2026-12-13）：這個 Cloudflare 帳號是 Workers 免費方案，每次執行最多只能對外發 50 個請求；七條鏈擠在同一次會超過（實際發生過，連 BSC 都被擋）。現在 `worker/money-cron.ts` 每分鐘用 service binding `SELF`（`wrangler.money.toml` 的 `[[services]]`）呼叫自己，`money:<chainId>`、`sweep:<chainId>`、`notify`、`anchor` 各自一次執行；跟進在途交易改成每 4 秒查一次。後台資金頁七條鏈約 42 個請求，網路再加就會超過——**正式上線建議升級 Workers Paid（每月 5 美元，上限 1 萬）**。
**網路核對**：通過後同一份設定 10 分鐘內不再重查（七條鏈每分鐘都跑出款／回報檢查，省節點請求）；設定一改就重查，失敗不會被記住。

**加一個測試網**（每個網路做一次）
1. 營運錢包 `0x5200eEe907b5051aE6BA5EDe74A0ce54F03EF61B` 要先有那個網路的手續費幣（水龍頭：faucets.dev、Polygon 官方水龍頭、Google Cloud Web3 Sepolia）。
2. `SOLC_PATH=/tmp/solc-build/node_modules/solc node scripts/deploy-network.mjs --chain 80002`（`--check` 只看餘額與 nonce）：從營運錢包撥手續費給歸集錢包 → 歸集錢包第一筆交易部署 factory → 營運錢包部署測試 USDT／USDC 並鑄 10 萬給自己 → 檢查 → 印出 `MONEY_CHAINS` 的一筆。
3. `npx vite-node scripts/network-e2e.ts -- --chain 80002`：在鏈上真的跑一次轉帳→掃描入帳→歸集→出款，**全部 ✓ 才開**（不要用 BSC 跑：它的出款與歸集錢包正被正式排程使用）。
4. 把那一筆加進兩個 toml 的 `MONEY_CHAINS`，`npx wrangler deploy -c wrangler.money.toml`、`npm run deploy`。不用新的 migration、不用新的 secret。

## TRON（2026-12-13）

程式在 `shared/tron.ts`（T… 地址、TVM 專屬地址）、`server/money/tron-tx.ts`（交易編碼與簽名）、`server/money/tron-chain.ts`（TRON 的 ChainClient／SweepChain）、`server/money/clients.ts`（依網路選 EVM 或 TRON）；合約 `contracts/deposits/StarBoxDepositsTron.sol`；腳本 `scripts/deploy-tron.mjs`、`scripts/network-e2e.ts`；測試 `test/tron.test.ts`、`test/tron-tx.test.ts`。

- **網路**：TRON Nile 測試網（chainId 3448148188＝TronGrid JSON-RPC 的 `eth_chainId`）、TRON 主網（728126428）。TRON 不能當主網路（`CHAIN_ID` 必須是 EVM），只能寫在 `MONEY_CHAINS`：
  ```
  {"chainId":3448148188,"tokens":[{"symbol":"USDT","address":"TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf","decimals":6}],"depositFactory":"T…","depositForwarder":"T…","confirmations":20}
  ```
  地址一律寫 T…（寫 0x 會整個金流關掉）。Nile 的 USDT 用官方測試幣（6 位小數），玩家和營運錢包都能在 https://nileex.io/join/getJoinPage 領 TRX 和測試 USDT。
- **地址**：程式內部一律用 20 bytes 的 0x hex（資料庫、鏈上紀錄、比對），給人看與讓人輸入的地方才轉 T…（`showAddress`／`readAddress`）。同一把金鑰在 TRON 的帳號就是同樣 20 bytes：營運錢包 `THSoXdcCzw5JpR75BBmu3rvNMmmyQ9XE8f`、歸集錢包 `TPDwTBH5CVM44ALJcCVFBHxHqdWEXDxXWe`。
- **專屬地址**：TVM 的 CREATE2 前綴是 0x41（EVM 是 0xff），所以 TRON 的專屬地址和 EVM 的不同；合約 `StarBoxDepositsTron.sol` 的 `addressOf` 用 0x41。TRON 上 USDT 的 `transfer` 成功也回傳 false，所以 TRON 版 `flush` 改成檢查餘額真的轉走，不看回傳值。用 evmVersion paris 編譯。
- **讀鏈**：區塊、收據、Transfer／Swept 事件、餘額、合約查詢都走 TronGrid 的 Ethereum 相容 JSON-RPC（`…/jsonrpc`），沿用 EVM 的程式。**送交易**是 TRON 自己的格式：TriggerSmartContract protobuf（和 TronWeb 逐位元組一致、測試釘死），用同一把 secp256k1 金鑰簽，送到 `/wallet/broadcasthex`。
- **絕不重付**：TRON 沒有 nonce，交易在到期時間（參考區塊時間＋6 分鐘）之前有效。照舊「先簽好、存 raw tx、再送」，重送只送同一筆；鏈上時間超過到期＋**10 分鐘**且仍沒有收據，才判定永遠上不了鏈 → 出款退回餘額／歸集放回待歸集（TronGrid 背後有多個節點，留足落後的餘裕）。交易的 timestamp 用實際時間（毫秒），兩筆一模一樣的出款也不會變成同一筆交易；節點最新區塊超過 1 分鐘沒更新就不簽。
- **TronGrid API 金鑰**：`TRONGRID_API_KEY`（兩個 toml 的 secret／變數，選填）會以 `TRON-PRO-API-KEY` 帶在每個 TRON 請求上；主網要穩定使用一定要申請，沒有的話容易被限流（429）。
- **最低儲值**：`MONEY_CHAINS` 每個網路可寫自己的 `minDeposit`（USDT）。TRON 主網歸集一個新地址約要 13 TRX 以上，建議至少 10。低於最低的轉入記為 unmatched、不入帳。
- **掃描**：TronGrid（Nile）一次 `eth_getLogs` 最多 100 個地址，TRON 每批 100（EVM 200）。TRON 的專屬地址只在玩家打開儲值頁時才配發（和 EVM 不同，不會由排程補發，因為 TRON 地址和 0x 的不一樣，玩家沒看過就不會轉）。
- **手續費**：燒 TRX 換能量。出款每筆上限 100 TRX（fee_limit），出款錢包低於 50 TRX 停止出款（Telegram 在 200 TRX 以下提醒）；歸集用 `eth_estimateGas`（能量）×能量價格＋2 TRX 頻寬。
- **玩家**：TRON 只能「轉帳到我的地址」儲值（交易所或 TronLink），不能從登入的錢包直接送；提領一定要先存 T… 地址（錢包 App 的 TRON 帳號是另一把金鑰，所以登入的 0x 錢包不能當 TRON 收款地址）。
- **上線步驟**：營運錢包領 Nile TRX＋USDT → `SOLC_PATH=… TRONWEB_PATH=… npx vite-node scripts/deploy-tron.mjs`（撥 TRX 給歸集錢包、部署 factory、檢查、印出 MONEY_CHAINS 的一筆）→ `npx vite-node scripts/network-e2e.ts -- --chain 3448148188`（真的在 Nile 轉帳、掃描入帳、歸集、出款一次）→ 加進兩個 toml 的 `MONEY_CHAINS` → 部署排程 Worker 與網站。

## D1 寫入量（2026-12-15）

D1 免費方案整個帳號每天 **100,000 列寫入**（索引也算）。2026-12-14 沒人玩的時候，排程一天就寫了約 83,000 列，玩家能用的只剩一點：

| 來源 | 之前（列／天） | 原因 |
|---|---|---|
| `UPDATE chain_cursors` | ~34,000 | 每條鏈每分鐘、每種幣 × 共用／專屬地址各一個游標，每次都往前移 |
| `INSERT INTO leases …`（拿鎖） | ~23,000 | `money:<鏈>`×7、`sweep:<鏈>`×7、notify、anchor 每分鐘都拿 |
| `UPDATE leases SET until = 0`（還鎖） | ~22,000 | 同上，每次都還 |

現在（`server/money/cron-plan.ts` 決定每分鐘跑哪些）：

- **掃描沒回報的儲值**：每條鏈一個游標 `scan:<鏈>`，一次 `eth_getLogs` 查這條鏈所有幣（address 陣列；TronGrid 也支援，已在 Nile 實測）和共用＋專屬地址；每條鏈每 5 分鐘掃一次（`SCAN_EVERY_MINUTES`，七條鏈錯開在不同分鐘），游標整次掃完才寫一次、有前進才寫。中途出錯只會重掃同一段（入帳以 chain_id＋tx_hash＋log_index 唯一，不會重複入帳）。舊的每幣游標（`deposits:<鏈>:<幣>`、`personal-deposits:<鏈>:<幣>`）第一次會合併成最小的那個、然後刪掉，不會漏區塊。
- **出款**：回報檢查、補發專屬地址、掃描都不用 lease（重跑無害）；只有這條鏈有 `queued`／`signed`／`sent` 的提領才拿 lease 出款。主網 lease 名稱不變。
- **歸集**：先只讀資料庫看有沒有在途的歸集、還沒標的共用地址儲值、手續費不足的紀錄、或真的能歸集的專屬地址儲值；都沒有就不拿 lease、什麼都不寫。手續費不足的紀錄內容沒變就不重寫。
- **Telegram 通知、上鏈**：每 5 分鐘一次（通知在第 0 分、上鏈在第 2 分），lease 不變。

實測（`test/d1-writes.test.ts`，七條鏈照正式設定、全部功能打開、沒有要出款或歸集的，跑 60 分鐘）：**每小時 132 列，約 3,200 列／天**（游標 84＋通知與上鏈的 lease 48），比之前少約 96%。

**代價**：
- 沒回報的儲值（從交易所或別的 App 轉、關掉頁面）最多慢約 5 分鐘才入帳；網站上按了「我已轉帳」的照樣每分鐘檢查。
- Telegram 通知（等核准的提領、錢包不足、出款失敗、不明儲值、新提領地址）最多晚 5 分鐘；按核准後出款仍是下一分鐘。
- 上鏈批次每 `ANCHOR_INTERVAL_MINUTES` 開一次（正式 60 分鐘），進行中的批次最多 5 分鐘後才接著追；設定小於 5 分鐘也是 5 分鐘一批。
- 有工作的時候（有提領要出、有儲值要歸集）照舊每分鐘拿 lease，寫入跟以前一樣。歸集錢包手續費不足而一直等時，那條鏈每分鐘仍會拿／還 lease（2 列），補 BNB 後就停。
- 退回舊版要小心：舊游標已刪，舊版找不到游標會從當時的區塊重新開始，中間沒回報的儲值會漏掃。退回前先照 `scan:<鏈>` 的區塊把舊游標補回去（每條鏈、每種幣各一列 `deposits:<鏈>:<幣小寫地址>` 和 `personal-deposits:<鏈>:<幣小寫地址>`）。

**12/15 上線時再加兩項**（使用者授權由我決定）：
- `migrations/0015_drop_account_sort_indexes.sql` 刪掉 `accounts_wagered`、`accounts_net` 兩個索引：每局再少 2 列（單步一局 21→19 列），只影響後台玩家列表依下注／輸贏排序的速度。要加回來就執行 0010 裡那兩行 CREATE INDEX。其他索引（C–G）撐著玩家紀錄、收藏、後台統計與公平驗證，刪了反而會吃掉讀取額度，先不動；改遊戲／金流行為的 B、H、I、J 也先不做。
- 大廳「最近大獎」改成每 15 秒查一次（原本 4 秒）、分頁在背景時不查：免費方案整站每天只有 10 萬次請求，原本一個人掛一小時就要 900 次。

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
| `MONEY_ALLOWLIST` | 逗號分隔的錢包地址或 Google email（可混寫，不分大小寫）；空白＝所有錢包與 Google 帳號（訪客永遠不行） |
| `DEPOSIT_FACTORY`、`DEPOSIT_FORWARDER` | 每人專屬儲值地址的合約（見下面「Google 帳號出入金、提領地址簿、rollover」）；沒填＝只有共用儲值地址 |
| `WITHDRAW_ADDRESS_DELAY_MINUTES` | 新增的提領地址幾分鐘後才能用（測試網預設 10、正式網 1440） |
| `DEPOSIT_ROLLOVER` | 儲值要下注滿幾倍才能提領（預設 1；0＝不限制） |
| `HOT_WALLET_ADDRESS` | 出款錢包地址（只給管理報表顯示餘額用） |
| `HOT_WALLET_KEY` | **只放在排程 Worker 的 secret**：`npx wrangler secret put HOT_WALLET_KEY -c wrangler.money.toml` |
| `MONEY_CHAINS` | 主網路以外的網路（見上面「多個網路」）；空白＝只有主網路 |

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

## Telegram 通知與一鍵核准

程式在 `server/notify/`（`telegram.ts` Bot API、`format.ts` 訊息文字、`jobs.ts` 排程通知、`webhook.ts` 按鈕與指令）、`migrations/0006_notify.sql`；測試在 `test/notify.test.ts`（假 Telegram）。Bot 是 @llbbeettbot，訊息只傳到 `TELEGRAM_OWNER_ID`（你和 bot 的私人對話）。

**你會收到什麼**（測試網的訊息標題後面有「（測試網）」）
- **提領等你核准**：金額、玩家錢包（短地址，連到區塊瀏覽器）、原因（超過自動出款金額／超過每日自動出款額度／幣不在出款清單）、申請時間，以及這位玩家的儲值、已提領、其他待出款、遊戲輸贏（幾局）、贈送／調整、目前餘額。下面兩個按鈕「✅ 核准」「❌ 拒絕」：按了訊息會改成「已核准，下一分鐘出款」或「已拒絕，已退回玩家餘額」，按鈕消失；已經處理過的（例如玩家自己取消了）會顯示目前狀態，不會再動。
- **出款錢包不夠付**：幣不夠付「等核准＋排隊中」的提領，或手續費 BNB 低於 0.002（低於 0.0005 會停止出款）。同一種狀況最多每 6 小時通知一次。
- **提領失敗，已退回玩家餘額**（附交易連結）、**提領卡住了**（出款超過 15 分鐘還沒完成）。
- **收到不明來源的儲值**：1.00 以上、不是玩家錢包（或不在名單）轉進來的，需要人工退回或補登。更小的多半是灰塵或地址污染，只在管理報表看得到。
- **玩家新增了提領地址**：地址、標籤、哪位玩家、幾點起可以用。不是玩家本人加的話，在生效前處理（每個地址只通知一次）。
- **每日摘要**：每天 09:00（台灣時間），過去 24 小時的儲值、出款、失敗，加上現在待出款、玩家餘額合計、出款錢包餘額。不要的話設 `NOTIFY_DAILY = "off"`。
- **指令**：`/status` 現況（和 `GET /api/admin/money` 同樣的數字）；`/pending` 列出等你核准的提領，每筆附按鈕。

**不漏、不重複**：排程 Worker 每 5 分鐘跑一次通知（自己的 lease，不會兩個同時送；見「D1 寫入量」）。Telegram 收下才記成「已通知」（提領與儲值的 `notified_at`，其他記在 `notify_state`），沒送成功的下一次（5 分鐘後）再送；一次最多 10 則。等核准的提領一律會通知（核准後又退回等核准的會再通知一次）；失敗和不明儲值只通知「第一次開啟通知之後、3 天內」的，更早的看管理報表。

**安全**：webhook 只收帶正確 `X-Telegram-Bot-Api-Secret-Token`（＝`TELEGRAM_WEBHOOK_SECRET`）的請求，其他回 403；`NOTIFY` 不是 on 或沒有密語時回 404。只聽 `TELEGRAM_OWNER_ID` 本人在私人對話裡的按鈕和指令，別人或群組一律忽略。核准只對「等你核准」的提領有效，錢只付到申請時指定的地址（玩家本人的錢包，或玩家地址簿裡已生效的地址；訊息會寫「玩家錢包」或「玩家自己新增的地址」）；每次核准／拒絕都寫進 `audit_logs`（actor `telegram`）。Telegram 不送 Origin／Sec-Fetch-Site，所以不會被跨站寫入保護擋下（有測試）。

| 變數 | 說明 |
|---|---|
| `NOTIFY` | `on` 才通知、才收按鈕（兩個 toml 都要設） |
| `TELEGRAM_OWNER_ID` | 你的 Telegram 使用者 ID（`6093096032`） |
| `NOTIFY_DAILY` | 選填；`off` 不送每日摘要 |
| `TELEGRAM_BOT_TOKEN` | **secret**，網站和排程 Worker 都要放（`~/.config/gacha-dapp/telegram-bot-token`） |
| `TELEGRAM_WEBHOOK_SECRET` | **secret**，只放網站（`~/.config/gacha-dapp/telegram-webhook-secret`，由設定腳本產生） |

**開啟步驟**（secret 都從檔案讀進去，不會出現在畫面或對話）
0. 在 Telegram 打開 https://t.me/llbbeettbot 按「開始」。沒按過，bot 不能傳訊息給你（`chat not found`）。
1. `npx wrangler d1 migrations apply gacha-dapp-db --remote`（0006）
2. `node scripts/telegram-setup.mjs --secret`（產生 webhook 密語檔，權限 600）
3. 放 secret：
   ```
   npx wrangler pages secret put TELEGRAM_BOT_TOKEN --project-name gacha-dapp < ~/.config/gacha-dapp/telegram-bot-token
   npx wrangler pages secret put TELEGRAM_WEBHOOK_SECRET --project-name gacha-dapp < ~/.config/gacha-dapp/telegram-webhook-secret
   npx wrangler secret put TELEGRAM_BOT_TOKEN -c wrangler.money.toml < ~/.config/gacha-dapp/telegram-bot-token
   ```
4. `wrangler.toml` 改 `NOTIFY = "on"`，`npm run deploy`（網站先能收按鈕）。
5. `node scripts/telegram-setup.mjs`（setWebhook＋只有你看得到的指令選單；只印非機密結果）。
6. `wrangler.money.toml` 改 `NOTIFY = "on"`，`npx wrangler deploy -c wrangler.money.toml`（開始通知）。
7. 驗證：`node scripts/telegram-setup.mjs --test`（收到測試訊息）、在 Telegram 傳 `/status`、`node scripts/telegram-setup.mjs --check`（webhook 有沒有錯誤）。

關掉：兩個 toml 改回 `NOTIFY = "off"` 再部署。換 webhook 密語：`node scripts/telegram-setup.mjs --secret --rotate` → 照第 3 步重放 `TELEGRAM_WEBHOOK_SECRET`、`npm run deploy` → `node scripts/telegram-setup.mjs`。

## 正式網小額內測（之後）

- 建議另開一套：新的 Pages 專案＋新的 D1＋新的排程 Worker，`MODE = "mainnet"`（沒有免費測試額度），不要和測試網的假餘額混在同一個資料庫。
- `CHAIN_ID = "56"`，`MONEY_TOKENS` 用 BSC 正式網 USDT（`0x55d398326f99059fF775485246999027B3197955`，18 位小數），`MONEY_ALLOWLIST` 只填使用者自己的錢包，金額上限調小。
- 出款錢包另外產生（不要用測試網那把），只放少量週轉金；儲值地址之後可以改成多簽冷錢包。
