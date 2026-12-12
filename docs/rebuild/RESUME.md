# 星匣 · 交接（最新：2026-12-12）

> 使用者說「繼續星匣」：先讀「零」，再看下面舊的章節（一～七是 12/10 的紀錄，部分已過時）。

## 零、12/12 最新狀態（從這裡開始）

**正式站** https://gacha-dapp.pages.dev（仍是 MODE=testnet，餘額與 U 都是測試用）＝ GitHub main。已上線：
- 21 點分牌（六副牌）、首頁錢包登入卡（6 個錢包）、預設深色＋自動賣回＋快速開卡、餘額不足顯示在遊戲按鈕（去儲值）。
- **測試網儲值／提領**（docs/money/README.md）：測試 USDT `0x06bd0caf16d057f23ec326392996070958c4d260`、測試 USDC `0xcf678387463304976c4807d8a6f916aed1172cba`（每小時 faucet() 1,000）；營運錢包＝儲值地址＝出款錢包 `0x5200eEe907b5051aE6BA5EDe74A0ce54F03EF61B`。自動出款上限單筆 500、24h 5,000。
- **每局上鏈存證**（docs/anchor/README.md）：合約 `0x1E01BCC84Fc8FA3E7D573dB86A661557e3f547D8`、上鏈錢包 0x0bf6…016A，每 60 分鐘一批（12/12 改），局詳情「核對鏈上紀錄」。
- **多語言**：繁中／简中／English（帳戶→語言；字典 src/i18n、server/i18n）。
- **WalletConnect**（Project ID fa76a3db6512681f3740e35ac0d0db85）：手機 Safari 登入保持；Trust 在測試網只能登入（沒有 BSC 測試網）；Coinbase 仍開 App 內瀏覽器。
- **Telegram**（@llbbeettbot，擁有者 6093096032）：等待核准的提領附核准／拒絕按鈕、出款錢包不足、失敗／卡住、不明儲值、每日 9 點摘要、/status、/pending。

**Cloudflare**：Pages `gacha-dapp`（secret：ADMIN_KEY、TELEGRAM_BOT_TOKEN、TELEGRAM_WEBHOOK_SECRET）；D1 `gacha-dapp-db`（migrations 0001–0010）＋ `gacha-dapp-db-preview`；排程 Worker `gacha-dapp-money`（wrangler.money.toml，每分鐘：出款→上鏈→通知；secret：HOT_WALLET_KEY、ANCHOR_KEY、TELEGRAM_BOT_TOKEN）。兩個 toml 的 MONEY/ANCHOR/NOTIFY 設定要一致。
**本機金鑰**（~/.config/gacha-dapp/，皆 600，絕不貼到對話）：admin-key、testnet-operator.key、testnet-player.key（自動測試用玩家）、testnet-anchor.key、telegram-bot-token、telegram-webhook-secret、walletconnect-project-id、backups/（每次遠端 migration 前的 D1 匯出）。
**部署習慣**：有子代理在改檔時，用 `git worktree add /tmp/gd-deploy HEAD`＋symlink node_modules 從乾淨副本部署；遠端 migration 前先 `wrangler d1 export` 備份。commit 不加 Claude 署名。
**使用者錢包**：0x44ce90098aE2Dc3888306AE4f874F7A88895162D（OKX；正式網約有 0.0067 BNB、準備約 10U 內測）。

**12/12 下午完成（新對話）**
- **派彩改無條件捨去到分**（`shared/engine.ts` payoutCents；舊規則 legacyPayoutCents 只給舊局驗算）。原本四捨五入讓小額下注穩賺（林波 0.10×1.05x RTP 103.7%、百家樂押莊 0.10 101.2%…），25 款都受影響。前端預覽金額同規則（`payoutOf`）。
- **逐款數學漏洞審查**（三個子代理，報告 `docs/audit/A.md`、`B.md`、`C.md`）：派彩捨去後 25 款任何策略、參數、金額 RTP 都 < 100%。順手修：21 點新局不再接受舊單副牌 `{}`（`isLegacy`，舊局照舊驗算）、金流在 CHAIN_ID 與 MODE 不一致時不啟用（主網必須明寫 MODE=mainnet，避免測試額度可提領成真幣）、百家樂標示加「和 85.64%」、紅狗標示改 99.05%、猜大小最佳策略註解改 99.33%。
- **林波上限** 20x → 1,000,000x（結果上限同步；32 位元亂數下最高 RTP 99.02%；目標絕不能超過約 4,200 萬倍）。目標可直接輸入、刻度跟著目標放大；單局最高賠付照舊限制可下金額。
- **負責任博弈**（`server/limits.ts`、`migrations/0007_play_limits.sql`、`src/pages/Limits.tsx`、`src/lib/responsible.ts`、`test/limits.test.ts`）：第一次開局問 18 歲（伺服器 AGE_REQUIRED）；每日／每週下注與虧損上限（滾動 24h／7 天，降低立即生效、提高或取消等 24 小時，同批次防並發超限，加倍／分牌也算）；暫停 24h／7 天／30 天、自我排除 6 個月／1 年／永久（只能延長、不能縮短；期間仍可賣回卡片與提領）；遊戲時間提醒（關／15／30／60／120 分，預設 60）。帳戶 › 遊戲限制與暫停。

**12/12 晚上完成**
- **營運後台** `/admin`（React，`admin.html`＋`src/admin/`，另外打包 `vite.admin.config.ts`；API `server/admin-*.ts`、型別 `shared/admin-types.ts`、`test/admin.test.ts`、索引 migration 0009；說明 `docs/admin/README.md`）：總覽（淨賺、RTP、負債、資金安全度、趨勢圖、全站暫停）、遊戲（實際 vs 標示 RTP，偏離 3 個標準誤標紅）、玩家（搜尋、明細、限制設定）、資金（核准／拒絕提領）、即時動態、系統（上鏈、負責任博弈統計、稽核紀錄）。管理金鑰同一 IP 10 分鐘錯 10 次就鎖。
- **卡片 72 小時自動賣回**（不再過期歸零）：`server/cards.ts` autoSellStatements／sweepExpiredCards，讀帳戶時與排程 Worker 每分鐘都會賣回；migration 0008 把舊的 expired 卡改回 escrow（正式站原本 0 張）。
- **林波顯示最多可下**：`useBet(gameId, maxPayoutMult)`／`GameScreen maxPayoutMult`，金額超過單局上限時按鈕說明原因。

**12/12 深夜：Google 登入**（Firebase 專案 `cccbettt`「CCBet」，設定 `shared/firebase.ts`，web app 1:233026624258:web:78e227a7a61c91f0a4801b，已授權網域含 gacha-dapp.pages.dev）
- 前台：首頁登入卡與帳戶頁「用 Google 登入」（`src/lib/google.ts`、`src/pages/GoogleButton.tsx`，Firebase 只在顯示按鈕時才載入）；伺服器 `POST /api/auth/google`（`server/google.ts` 驗 ID token：RS256、aud/iss、時間、google.com）；新帳號種類 `google`（migration 0010 重建 accounts 表，加 google_sub、email），公開名稱「玩家 NNNN」，email 只給本人看。Google 帳號可以玩，但儲值提領仍要錢包（等每人專屬儲值地址）。錢包 App／LINE／FB／IG 內建瀏覽器 Google 不讓登入，會提示改用 Safari／Chrome。
- 後台：只能用 Google 登入，`ADMIN_EMAILS`（wrangler.toml，目前 timyu729@gmail.com）；API 收 `Authorization: Bearer <ID token>`，`x-admin-key` 仍給腳本用；`GET /api/admin/me`。`scripts/admin-shoot.mjs` 還是舊金鑰登入，要截後台畫面得改。

**待辦（照優先序）**
0. **（12/12 未解）用 WalletConnect 領測試 USDT／USDC 失敗**：使用者錢包冷卻已過、tBNB 足夠，所以不是冷卻或手續費。最可能是 WalletConnect 的連線裡沒有 BSC 測試網（97）：commit 為了讓 Trust 能連，把 56、1 也列為選填鏈（src/pages/walletconnect.ts chainIds），錢包若沒批准 97，交易會送到別條鏈或切換網路失敗。先請使用者給錯誤截圖，查 session 批准了哪些鏈（walletconnect.ts preferAppChain）；確認 OKX 透過 WalletConnect 是否支援 97；不支援時要明確提示「測試網請改用在錢包 App 裡打開星匣」。
0b. ~~負責任博弈、林波上限、逐款數學漏洞審查~~：12/12 下午完成（見上）。審查留下可選項：猜大小每步倍率改捨去可壓回 99.00%（要參數版本）；派彩卡 72 小時沒賣回就過期，實際 RTP 會低於標示（要不要寫進說明由使用者決定）。
   - 營運缺口清單已列給使用者（一：上線前必須有；二：之後再做），順序：正式網內測 → 熔斷＋對帳＋監控 → Email 登入＋2FA＋管理後台 → 專屬儲值地址＋TRON → KYC／地址風險／負責任博弈／條款 → 小規模開放＋客服 → 成長功能。
1. 使用者手機實測 WalletConnect（OKX／MetaMask 儲值提領；Bitget、Coinbase 結果補進 docs/money/README.md 的錢包表）。
2. **正式網小額內測**：另開一套（新 Pages 專案＋新 D1＋新排程 Worker），MODE=mainnet、CHAIN_ID=56、MONEY_TOKENS＝BSC USDT `0x55d398326f99059fF775485246999027B3197955`（USDC `0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d` 可選）、MONEY_ALLOWLIST＝使用者錢包、儲值地址＝使用者自己的錢包（之後換 Safe 多簽）、新熱錢包（使用者放約 5U＋0.002 BNB）、上限：單局最高賠付 5U、單局最多下注 1U、自動出款 5U；正式網上鏈錢包＋合約（deploy-anchor 目前只允許測試網，要放寬）；NOTIFY；GEO_BLOCK 名單換成使用者要封鎖的地區（含台灣）。單局最高賠付要改成可用環境變數設定（server/config.ts LIMITS 目前寫死 mainnet 100,000）。
3. **每日虧損熔斷**：24h 平台淨虧超過資金池一定比例 → 自動暫停遊戲＋Telegram 通知。
4. Coinbase 智慧錢包登入（Base Account SDK）＋伺服器支援合約錢包簽名（ERC-1271／6492）；先查是否支援 BSC。
5. MoonPay／Swapped 刷卡買 U：使用者要先申請商家帳號（博弈類需核准）。
6. 多鏈＋每人專屬儲值地址（Stake 模式，可從交易所直接儲值）＋Email 登入：TRON 優先、再 Base；規模大再評估托管服務（Fireblocks／Cobo）。
7. 管理後台網頁（目前用 Telegram＋/api/admin/money 就夠）。
8. 審查留下的 nice_to_have：伺服器種子先公開「下一組」指紋、換種子與 /auth/verify 加速率限制、IPv6 訪客限制、SIWE 檢查 chainId。

**資金池原則**（已跟使用者說明）：單局最高賠付 ≤ 資金池 2–5%；資金池永遠 > 玩家餘額總和＋待出款。例：10U→最高賠付 5U／最多下注 1U；5,000U→100–250U／50U；50,000U→1,000–2,500U／500U。

---

# （舊）星匣重建 · 暫停交接（2026-12-10）

> 下次接手：先讀這份，再讀 `BRIEF.md`（規格）與 `STATUS.md`（各組進度）。
> 使用者說「繼續星匣」／「繼續 gacha-dapp」就從「四、下一步」開始。

## 一、現在的狀態

- 工作目錄：`/Users/tim/Desktop/gacha-dapp`，本機分支 `main`，最新 commit `75802f7`（工作目錄乾淨）。
- **正式站已換成新版**（12/10 使用者要求「先部署到正式版」）：`https://gacha-dapp.pages.dev`，部署 `92189f71`（程式＝`4c8b4e0`）。正式 D1 開始有真實訪客資料（含 1 筆冒煙測試局「訪客 2516」）。要退回舊版：Cloudflare 後台 Pages › gacha-dapp › Deployments › `fe6cd768`（cb7ddb8）› Rollback。
- **已推上 GitHub `main`**（12/11，使用者同意；從 Juno 的 `cb7ddb8` 往後快轉，沒有蓋掉任何人的 commit）。正式站與 GitHub main 是同一份程式。
- 預覽站：`https://preview.gacha-dapp.pages.dev`（12/10 重新部署成 `4c8b4e0` 的版本，接獨立的預覽資料庫）。
- 本機測試站（12/10 開的）：`http://localhost:5177`、同網路手機 `http://192.168.31.251:5177`（API 在 8793，資料在 `.wrangler/state-local`，log 在 `/tmp/starbox-api.log`、`/tmp/starbox-vite.log`）。
- 驗證：`npx tsc -b` 0 錯誤；`npx vitest run` 34 檔 233 項全過；`npm run build` 成功（主程式 151 KB gzip，遊戲按需載入）；`ROUNDS=20000 npm run simulate` 83 案 0 不通過。

- 12/11 修正：「收藏」不再放棄回購（開卡按鈕改「放進收藏」、卡片詳情與左滑拿掉收藏、舊收藏 API 不動作、migration 0003 已套用到正式與預覽：正式有 5 張共 95.39 測試 USDT 的卡恢復成可賣回）。正式站部署 b6787753。
- 12/11 21 點加分牌：六副牌（每局重洗）、同點數頭兩張可分一次、分 A 各補一張、分牌後 21 不算 Blackjack、分牌後可加倍；RTP 1,600 萬局實測 99.59%。沒帶參數的舊局照舊單副牌不能分牌（驗算不變）。下注面板最多 4 顆按鈕。commit 0d394f5，正式站部署 d670a222（線上實打一局分牌：兩注都有扣、結算正確）。
- 12/11 其他上線（同一天稍早）：音效修好（第一次點擊解鎖、按鈕輕點擊聲）、電腦版收成置中手機欄位、搜尋框藍框、火箭領取一按就結算、猜大小加「跳過這張牌」、遊戲名稱拿掉開卡／開箱。
- 12/11 使用者已自己測過 13 款遊戲、紙牌深色、全站，**第四節 1、2、4（除了真手機錢包）不用再做**。內部整理（3、5、6、7）已完成：共用模組搬到 `src/games/_shared/`、開站改直接 `POST /api/session`（不再有 401）、刪掉 `legacy/` 與指向舊 token 的腳本、README／README-DESIGN 重寫。全站程式審查的 3 個 must_fix 已修：別的網站送來的寫入一律 403（避免換掉訪客 cookie）、動作帶步數（`step`，局面變了回 409 ROUND_CHANGED 並重建畫面）、火箭舊局的等待回應不會蓋掉新局。另修猜大小跳過次數猜對後歸零、4 款 RTP 標示改成精確值。
- 12/11 首頁加「用錢包登入」卡（訪客才看到）：MetaMask、Trust、OKX、Coinbase、Bitget、Binance 六個 Logo；瀏覽器有錢包就直接簽名登入，手機沒有就跳到該錢包 App 打開本站（網址帶 `?login=<id>`，進去後自動請你簽名）；Binance 沒有官方跳轉連結，改成提示複製網址。程式在 `src/pages/wallets.ts`、`LoginCard.tsx`。以上 12/11 正式站部署 558279db。
- 12/11 **測試網儲值／提領已上線**（網站 ab02bdf5、排程 Worker `gacha-dapp-money`）：說明在 `docs/money/README.md`。測試幣地址在 `contracts/test-tokens/addresses.json`。下一步：使用者用自己的 OKX 錢包實測；之後做正式網小額內測（另開一套、只開放使用者錢包 0x44ce90098aE2Dc3888306AE4f874F7A88895162D、新的出款錢包、正式網 USDT）。

## 二、已完成（commit）

| commit | 內容 |
|---|---|
| 7e3ac78 / d83cde4 | 骨架：iOS 27 token（`src/styles/tokens.css`）、共用契約（`shared/`）、舊前端移到 `legacy/`、25 款封面 |
| 308d227 | 後端：Pages Functions（`functions/api/[[route]].ts` → `server/`）＋ D1；訪客／錢包簽名登入、伺服器開局與結算、卡片回購、可驗證公平、測試網儲值、帳本、管理報表；77 項測試 |
| df3ee59 | 25 款引擎（`shared/games/*.ts`）＋ 156 項測試；修正舊版數學（見 `修改紀錄.md` 12/01 22:35） |
| 99d246a | 紙牌 7 款畫面（21 點、百家樂、龍虎、安達巴哈、紅狗、視訊撲克、猜大小）＋ `src/games/_cards` |
| 2759f34 | iOS 27 介面：`src/ui` 元件庫、`src/app` 外殼（分頁、推頁、左緣滑回）、`src/game-kit`（下注面板、開卡、Dynamic Island 結果）、全部頁面、連接錢包、PWA 圖示 |
| 091be5b | 驗收完成：火箭、挖礦、高塔、骰寶、酒吧轉盤；預覽環境獨立 D1；快取標頭（`public/_headers`，打包檔在 `/_app/`） |
| 75802f7 | **WIP**：其餘 13 款畫面（程式都有、型別檢查過，但沒有逐款實玩驗收） |

## 三、Cloudflare 現況（帳號 timyu729@gmail.com，wrangler 已登入）

- Pages 專案：`gacha-dapp`（Direct Upload，沒有接 Git）。
- D1 正式：`gacha-dapp-db`（f56272d0-23e0-479a-84e8-f0ec65bcfe88），migrations 0001、0002 已套用，**沒有資料**。
- D1 預覽：`gacha-dapp-db-preview`（d82d74bd-17b6-49a2-978e-fe1240789313），已套用，有冒煙測試資料。
- Secret `ADMIN_KEY`：正式與預覽都設好了；值只存在本機 `~/.config/gacha-dapp/admin-key`（權限 600，不進 repo）。管理報表：`curl -H "x-admin-key: $(cat ~/.config/gacha-dapp/admin-key)" https://<網址>/api/admin/report`。
- `wrangler.toml`：正式＝頂層設定；預覽＝`[env.preview]`（遷移要加 `--env preview`）。

## 四、下一步（照順序）

1. **逐款驗收剩下 13 款畫面**（每款：本機 API＋Vite 實玩多局，淺／深色 390×844、360×780 截圖逐張看，修掉不對的）：
   - 快玩：彈珠、小雞、骰子（g1c 剛開始就被中斷）；林波、滑軌（g1d 說做完了但沒寫 STATUS，快速複驗）；氣球、硬幣（g1d 沒做完，助手寫的，要仔細看）。
   - 機台：鑽石（g3c 新做好、型別檢查過，規則說明還沒寫完）、猜拳（未驗）；輪盤、幸運轉盤、老虎機、基諾（g3d 做到輪盤轉動，未完成）。
2. 紙牌 7 款補深色模式驗收（g2 只完整跑過淺色）。
3. 整理：`src/games/roulette/g3/`（音效、轉動、結果徽章共用模組，骰寶／猜拳／鑽石／幸運轉盤／基諾／老虎機都在用）搬到 `src/games/_shared/` 並改 import。
4. 全站 QA：首頁貨架、搜尋、收藏（卡片 sheet、左滑、全部賣回）、紀錄、帳戶設定、連接錢包（手機上用 MetaMask／Trust 實測 deep link 與簽名）、390／360／430 淺深色、減少動態。
5. 小修：開站時改成直接 `POST /api/session`（現在先打 `GET /api/me` 會在 console 留一筆 401）。
6. 收尾：刪除 `legacy/` 與舊腳本（`scripts/deploy-prod.mjs` 等指向 `~/workspace` token 的）；README 補前端一節；`README-DESIGN.md` 改寫成新設計說明＋數學修正。
7. 開一個子代理做程式碼審查（只修 must_fix）。
8. 之後每次更新上線：`git fetch` 檢查 Juno 有沒有新 commit（有就 rebase／合併）→ 推 GitHub `main`（commit 不加 Claude 署名）→ `npm run deploy`（打包＋`wrangler pages deploy dist --project-name gacha-dapp --branch main`）→ 驗證：`curl -fsSI https://gacha-dapp.pages.dev/`、`/api/config`、跑一局、`/api/admin/report` → 記 `修改紀錄.md`。

本機開發（另一組埠也可以）：
```
mkdir -p /tmp/lead-static
npx wrangler d1 migrations apply gacha-dapp-db --local --persist-to .wrangler/state-lead
npx wrangler pages dev /tmp/lead-static --port 8793 --persist-to .wrangler/state-lead --binding ADMIN_KEY=lead-local-admin-key-123456
PORT=5177 API_PROXY=http://127.0.0.1:8793 npx vite --bypass-lock --host 127.0.0.1
node scripts/shoot.mjs --url http://127.0.0.1:5177/games/plinko --out /tmp/shots/plinko.png --scheme dark
```

## 五、子代理注意（這次吃過的虧）

中轉站 `api.xoneworld.co` 這次出過三種錯：503 `auth_not_found`（額度／憑證用完）、524（單次回應超過 120 秒被 Cloudflare 切斷，上下文越長越容易）、429（帳號頻率上限，冷卻約 15 分鐘）。所以：
- 同時最多 2–3 個子代理；不要讓子代理再開子代理。
- 驗收類工作用 `opus-xhigh`、每個只給 2–4 款、要求每輪短、分小段寫檔；上下文長的舊代理不要接續（一接續就 524），改開新的。
- 中轉站不穩時，主代理自己做也可以（交接內容都在檔案裡）。

## 六、已經替使用者決定的事（技術性）

- 金流：測試網額度（新帳號 100、每 60 分鐘可領 100、不能提領），不接主網真錢。
- 訪客可直接玩；連錢包（EIP-4361 簽名，簽名文字用英文以符合規格，中文說明在介面上）後換到錢包帳號，不合併訪客餘額。
- 數學修正：猜拳每勝 ×1.98、猜大小 0.99×12/k（上限 100x）、骰寶大小 2.04x、視訊撲克皇家 800x、彈珠 8 排表修正；`shared/catalog.ts` 的 RTP 文字已同步。
- 單局最高回購：測試網 1,000,000、正式 100,000（超過直接拒絕並說明可下最高金額）。
- 分類：快玩／闖關／紙牌／轉盤／機台（骰寶歸機台）。
- 21 點：12/11 起六副牌＋分牌（單副牌加分牌 RTP 會到 100%）。新局參數 `{ decks: 6 }`；`{}` 是舊牌桌（單副牌、不能分牌），只為了舊局驗算與舊分頁保留。
- 實體卡兌換：顯示「正式上線後開放」，不做假流程。
- 地區封鎖：程式有（`GEO_BLOCK=off|log|enforce`），目前關閉；名單是舊範例且含台灣，開啟前要換成律師確認的名單。

## 七、要問使用者的事（上線前一次問）

1. ~~換正式站、推 GitHub main~~：12/10 已部署正式站、12/11 已推 GitHub。
2. Juno 是否還會改這個 repo？要的話請它先暫停，避免互相覆蓋。
3. 之後要不要接 WalletConnect（需要使用者到 cloud.reown.com 申請 projectId），讓沒有內建瀏覽器的錢包也能連。
