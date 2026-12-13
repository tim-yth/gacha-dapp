# 營運後台（/admin）

站長一個人用的監控頁面：營收、各遊戲返還率、玩家、資金、即時動態、上鏈存證與負責任博弈。

## 怎麼進去

- 網址：`https://<站>/admin`（本機：`http://127.0.0.1:<vite 埠>/admin`）。玩家的 App 沒有任何連結指過來，搜尋引擎不收錄（`X-Robots-Tag: noindex`）。
- 按「用 Google 登入」，在跳出的 Google 視窗選帳號。只有 `ADMIN_EMAILS`（`wrangler.toml`，逗號分隔；目前只有 timyu729@gmail.com）裡、而且 Google 已驗證過的 email 能進來。
  - 登入一次後關掉瀏覽器再開仍是登入狀態（Firebase 存在這台瀏覽器，登入憑證每小時自動更新）。側邊欄下方（電腦）或頁面最上方（手機）顯示目前登入的 email 和「登出」。
  - 用別的 Google 帳號登入會顯示「這個 Google 帳號（xxx@gmail.com）沒有管理權限」並自動登出，可直接換帳號再登入。
  - 同一個 IP 10 分鐘內被拒 10 次，這段時間會被擋（顯示「請 10 分鐘後再試」）；被拒的 Google 帳號和腳本送錯金鑰都會算進去。
  - 關掉 Google 視窗不會顯示錯誤；瀏覽器擋住視窗會提示允許彈出視窗；在 LINE、Facebook、Instagram 或錢包 App 裡打開時，Google 不允許登入，頁面會請你改用 Safari 或 Chrome 開。
  - 新網域要先加到 Firebase 主控台（專案 `cccbettt`）→ Authentication → 設定 → 已授權網域，否則 Google 視窗會拒絕登入。
- 後台介面已經沒有「輸入管理金鑰」；舊版存在瀏覽器裡的金鑰（`starbox:admin-key`）打開後台時會自動清掉。
- 腳本仍可以用管理金鑰：header `x-admin-key: <Cloudflare secret ADMIN_KEY>`（本機副本 `~/.config/gacha-dapp/admin-key`），例如 `curl -H "x-admin-key: $(cat ~/.config/gacha-dapp/admin-key)" https://<站>/api/admin/me` 會回 `{"ok":true,"who":{"via":"key"}}`。
- 每頁每 30 秒自動更新（分頁在背景時暫停，回來馬上更新），右上角有手動重新整理和「最後更新」時間。

## 每頁看什麼

| 頁面 | 內容 |
|---|---|
| 總覽 | 24 小時／7 天／30 天／全部：平台淨賺（下注 − 派彩）、實際返還率、新玩家、有玩的玩家、局數、下注、派彩、平均每局下注；每小時／每天的下注額與平台淨賺圖（可切表格）。「現在欠玩家的錢」：玩家餘額合計、還沒賣回的卡、待出款、出款錢包餘額；資金安全度＝出款錢包的 USDT＋USDC ÷（錢包帳號餘額＋待出款＋錢包帳號還沒賣回的卡），低於 1 倍代表大家同時提領時不夠付（訪客不能提領，不算）。全站暫停開局開關（要再確認一次）。 |
| 遊戲 | 25 款各自的局數、玩家數、下注、派彩、平台淨賺、實際返還率 vs 標示返還率（`shared/catalog.ts`）、最大單筆派彩。玩滿 1,000 局後才判斷：實際和標示差超過 3 倍標準誤標紅（偏高）或標橘（偏低）。小圖：灰線＝標示，圓點＝實際，淡色條＝正常運氣範圍（±3 標準誤），刻度 80%–120%。 |
| 玩家 | 依最近有玩、下注最多、贏最多、新加入排序，可搜帳號編號、錢包地址或名稱。點進去：帳號資料、餘額、還沒賣回的卡、戰績、近 24 小時／7 天、遊戲限制與暫停（上限、等 24 小時的放寬、暫停／自我排除、18 歲確認、時間提醒）、最近 30 局、餘額明細 50 筆、儲值與提領。 |
| 資金 | 儲值提領沒開時顯示「儲值提領尚未開放」。開了之後：儲值／提領總額、待出款、錢包帳號餘額合計；等你決定的提領（核准、拒絕可填原因，都要再確認一次，會記到操作紀錄）、出款中、最近結束的 30 筆、不明來源的儲值、儲值錢包與出款錢包的鏈上餘額。**多個網路**（2026-12-13）：每個網路一張卡（BNB Chain、Polygon、Base、Ethereum，手續費幣標「POL（付手續費用）」等），每筆提領與不明儲值有網路標籤、連到那個網路的區塊瀏覽器；已經停用的網路上的提領不能核准，只能拒絕（退回玩家餘額）。總覽的出款錢包＝所有網路的 USDT＋USDC 合計，讀不到的網路不算進去並註明。 |
| 即時動態 | 全站最新的局（遊戲、玩家、下注、倍率、派彩）；倍率 50x 以上或派彩 100 U 以上算大額派彩，黃底標出，也可以只看大額（最近 30 天）。點玩家看他的資料。 |
| 系統 | 每局上鏈存證：開了沒、間隔、等待上鏈的局與種子、最舊一筆等多久（超過間隔 2.5 倍提醒）、最近 10 批與交易連結。負責任博弈：確認 18 歲、設了上限、放寬等待中、暫停中、自我排除中（含永久）的人數。操作紀錄：後台與 Telegram 做過的暫停、核准、拒絕。 |

## API 一覽

每個都要其中一種：`Authorization: Bearer <Firebase ID token>`（後台用，Google 登入、email 在 `ADMIN_EMAILS`），或 header `x-admin-key`（腳本用）。被拒一律 403（別的 Google 帳號：「這個 Google 帳號沒有管理權限。」；其他：「沒有權限。」），10 分鐘內被拒 10 次 429。

| 路徑 | 說明 |
|---|---|
| `GET /api/admin/me` | 目前登入的是誰：`{ ok, who: { via: 'google', email } \| { via: 'key' } }`；後台登入後先打這支確認 |
| `GET /api/admin/overview?range=24h\|7d\|30d\|all` | 總覽數字（`AdminOverviewResponse`）；先把過了 72 小時的卡自動賣回（`sweepExpiredCards`）再算負債 |
| `GET /api/admin/series?range=&bucket=hour\|day` | 趨勢點（台灣時間整點／午夜開始的桶，沒有局的桶補 0）；30 天、全部只能按天 |
| `GET /api/admin/games?range=` | 25 款遊戲（預設全部時間），含標準誤與判斷 `flag: ok\|few\|high\|low` |
| `GET /api/admin/players?sort=recent\|wagered\|net\|new&q=&cursor=` | 玩家列表，一頁 50；cursor 是下一頁的位移 |
| `GET /api/admin/players/:id` | 一位玩家的完整資料（`AdminPlayerDetailResponse`） |
| `GET /api/admin/plays?filter=all\|big&game=&cursor=` | 最新的局，一頁 50；cursor 是上一頁最後一局的 id |
| `GET /api/admin/system?auditCursor=` | 上鏈存證、負責任博弈統計、操作紀錄（一頁 50） |
| `GET /api/admin/money` | 既有：儲值提領（儲值提領沒開時 403） |
| `POST /api/admin/withdrawals/:id/approve`、`/reject {reason}` | 既有：核准／拒絕提領（現在也寫進操作紀錄，actor `admin`） |
| `POST /api/admin/pause {paused}` | 既有：全站暫停開局 |
| `GET /api/admin/report` | 既有：舊的總報表 |

型別在 `shared/admin-types.ts`。

## 程式在哪

- 後端：`server/admin.ts`（`requireAdmin` 改成非同步並加上錯金鑰限速；`adminAudit`）、`server/admin-routes.ts`（掛路由）、`server/admin-stats.ts`（總覽、趨勢、遊戲）、`server/admin-players.ts`（玩家、玩家資料、即時動態）、`server/admin-system.ts`（系統）。
- 效能：`plays.id` 開頭是時間，時間範圍都用 `id >= timePrefix(...)`；`migrations/0009_admin_indexes.sql` 加了涵蓋這些統計欄位的 `plays_admin` 索引，以及玩家排序用的 `accounts_wagered`、`accounts_net`。「最近有玩」只看最近 2 萬局裡的玩家。
- 前端：`admin.html` ＋ `src/admin/`（`main.tsx` 入口、`App.tsx` 外殼、`SignIn.tsx` 登入畫面、`firebase.ts` Google 登入（Firebase Auth，`browserLocalPersistence`）、`session.ts` 登入狀態與向伺服器確認、`api.ts` 帶登入憑證的請求與 30 秒更新、`pages/*` 六頁、`charts/` 自己畫的 SVG：柱狀圖與返還率小圖）。共用 `src/styles/tokens.css` 和 `src/ui/` 元件；後台只有繁體中文（`pin-locale.ts` 讓 UI 元件不跟著玩家選的語言翻譯）。
- 打包：`npm run build` 先打包遊戲，再用 `vite.admin.config.ts` 另外打包後台到同一個 `dist/`（`dist/admin.html`）。分開打包是為了讓玩家的程式和樣式完全不含後台，也不和後台共用檔案；後台的 Firebase 也只進後台的檔案。Cloudflare Pages 自動把 `/admin` 對到 `admin.html`，`public/_redirects` 再把 `/admin/*` 指到 `/admin`（不能寫成 `/admin.html`，會無限轉址）；開發時 `vite.config.ts` 的 `adminPage()` 做一樣的事。
- 測試：`test/admin.test.ts`（沒金鑰／錯金鑰 403、10 次後鎖 10 分鐘、各端點數字、資金安全度）。截圖：`node scripts/admin-shoot.mjs [網址] [輸出資料夾] [金鑰]`（登入後頁面的部分需要更新，見下方）。

## 本機跑起來

```
npx wrangler d1 migrations apply gacha-dapp-db --local --persist-to .wrangler/state-admin
mkdir -p /tmp/lead-static
npx wrangler pages dev /tmp/lead-static --port 8799 --persist-to .wrangler/state-admin --binding ADMIN_KEY=admin-local-key-1234567890
PORT=5181 API_PROXY=http://127.0.0.1:8799 npx vite --bypass-lock --host 127.0.0.1 --port 5181
# 打開 http://localhost:5181/admin ，用 Google 登入（Firebase 預設只授權 localhost，127.0.0.1 會被 Google 拒絕）
# 腳本：curl -H 'x-admin-key: admin-local-key-1234567890' http://127.0.0.1:8799/api/admin/me
```

- 本機的 `ADMIN_EMAILS` 來自 `wrangler.toml`；要換帳號測試可加 `--binding ADMIN_EMAILS=you@gmail.com`。
- `scripts/admin-shoot.mjs` 仍是舊的金鑰登入流程（填金鑰、寫 sessionStorage），後台已不吃這兩種，要截登入後的頁面得改成用 Google 登入的瀏覽器資料夾或另寫測試登入。

## 上線前要做

- 遠端 D1 套用 `0009_admin_indexes.sql`（先 `wrangler d1 export` 備份）。
- 這次沒有部署；部署照 RESUME 的流程。
