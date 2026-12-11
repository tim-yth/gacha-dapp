# 星匣 StarBox 重建 · 共用 Brief（所有子代理必讀）

日期：2026-12-01。專案：`/Users/tim/Desktop/gacha-dapp`（GitHub `tim-yth/gacha-dapp`，部署到 Cloudflare Pages 專案 `gacha-dapp`）。
使用者：Tim（台灣，繁體中文）。產品介面文字一律繁體中文（台灣用語）。

## 1. 目標

把整個 App 重做成「手機上看起來像 Apple 第一方 iOS 27 App」的版本，並讓前後端真正運作：

1. **UI/UX 全面重設計**：最新 iOS 系統風格（iOS 27 Liquid Glass、系統配色、SF 字體節奏、彈簧動效、絲滑手勢）。淺色／深色都要完整。
2. **真的後端**：Cloudflare Pages Functions（`/api`，同網域）＋ D1。伺服器決定每一局結果（可驗證公平），帳本、卡片、回購、紀錄全部存在伺服器。
3. **25 款遊戲全部可玩**，規則與賠付表維持現狀（數學已驗證過，見 `README-DESIGN.md`）。
4. 部署到 `gacha-dapp.pages.dev`。

**金流界線**：這一版以「測試網額度」運作（`MODE=testnet`）：新帳號送 100 測試 USDT，可在「儲值」免費領測試額度，不能提領。不做主網入金／出金、不碰真錢。介面上餘額寫 USDT，但在錢包／儲值等處清楚標示「測試網」。

## 2. 產品規則（不可改）

- 每一局：扣下注 → 遊戲結果給出倍率 → **鑄造一張收藏卡**，卡的回購價 = 下注 × 倍率（`payoutMult` 以基本下注為基準，含本金；平手 1.00、贏 2.00）。
- 卡片 72 小時內可「賣回」換回餘額；可選「收藏」（放棄回購）；逾時未賣回 → 回購權消失（`expired`）。回購價 0 的卡直接進收藏。
- 稀有度由倍率決定（`shared/cards.ts` 的 `tierForMult`），卡面由 `cardForMult` 決定（不再二次隨機）。
- 每局結束一定進卡盒：撕開封包 → 3D 翻卡 → 顯示卡（Tim 指定）。要快（約 1.2 秒）、可點一下跳過；設定裡有「快速開卡」（只顯示精簡結果）與「開卡後自動賣回」（預設關）。
- 金額一律小數 2 位；倍率 `2.35x`；每款遊戲的 RTP 文字照 `shared/catalog.ts` 的 `rtpLabel` 誠實顯示。
- 禁止 emoji；禁止假資料（不得出現假交易雜湊、假 VRF、假玩家、假統計）。
- 介面不寫技術字（不寫 API、D1、HMAC、SIWE、EIP、Worker 等）。用使用者聽得懂的話說「結果」和「動作」。公平驗證頁可用「伺服器種子／你的種子／局數」並附一句白話說明，細節收合。

## 3. 設計語言：iOS 27

參考 Apple HIG（iOS 27，2026/9 正式版）：Liquid Glass 是「功能層」（導覽列、分頁列、按鈕、底部面板、sheet），內容層（清單、卡片、遊戲畫面）用實心系統背景。iOS 27 相對 iOS 26：預設透明度降低、玻璃邊緣（rim）更清楚、少用陰影、設定裡可調「清透 ↔ 霧面」。

### 3.1 Token
全部在 `src/styles/tokens.css`（系統色 light-dark()、背景、文字、填色、分隔線、玻璃、字級、圓角、間距、彈簧曲線、z-index）。**只用 token，不要自己發明顏色。** Tint = 系統藍。贏 = 系統綠、輸 = 系統紅。稀有度：N 灰、R 青（teal）、SR 紫、SSR 橘、UR 彩虹漸層（`--rarity-ur-gradient`）。大獎時刻可用 `--glow-gradient`（Apple Intelligence 式螢幕邊緣光暈）。

### 3.2 材質（Liquid Glass 的網頁做法）
- 玻璃：`background: var(--glass-fill); backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate));` ＋ 0.5px 內緣亮邊（`--glass-rim`）＋ 頂部高光（`--glass-specular`）＋ 外緣細線（`--glass-rim-outer`）＋ 淡陰影（`--glass-shadow`）。
- 按下：玻璃微亮、scale 0.96–0.98，用彈簧回彈。
- 同時在畫面上的 backdrop-filter 層不要超過 3–4 層（效能）。
- 圓角同心：內層圓角 = 外層圓角 − 內距。

### 3.3 字體
系統字（`--font-sans`）；大數字（餘額、倍率、金額）用 `--font-rounded` + `font-variant-numeric: tabular-nums`。字級照 Dynamic Type Large（tokens）。中文不要負字距；字距 token 只用在英數。

### 3.4 版面元件（全部自己做成 React 元件，放 `src/ui/`）
- **Large Title 導覽**：分頁根畫面左上 34px 粗體大標題（左距 20px），右上帳戶頭像；往下捲時大標題收進玻璃導覽列成 17px 置中小標題（scroll edge 柔化，不用硬分隔線）。
- **浮動分頁列**：底部玻璃膠囊（4 個分頁：首頁、遊戲、收藏、紀錄）＋右側獨立圓形搜尋鈕（iOS 26/27 樣式）。選中分頁：實心圖示＋tint 色＋玻璃「透鏡」底，切換時透鏡用彈簧滑過去；手指在分頁列上拖曳時透鏡跟手。
- **清單**：inset grouped（左右 16px、圓角 26px、列高 ≥ 44px、分隔線從文字起點開始、chevron 用 label-3、按下 fill-4 底色），支援 iOS 式左滑動作（例如「賣回」「收藏」）。
- **按鈕**：膠囊玻璃。主要 = tint 實心玻璃（白字）；次要 = 一般玻璃；成功 = 綠（領取／收手）；危險 = 紅。尺寸：大 52px（下注面板）、一般 44px、小 32px。圖示鈕 = 44px 玻璃圓。
- **分段控制**：膠囊軌（fill-3）＋ 玻璃滑塊（彈簧滑動）。
- **開關**：iOS 26 樣式（綠軌、白色膠囊旋鈕，按住會拉長）。
- **滑桿**：細軌＋tint 填色＋玻璃膠囊拇指（拖動時放大）。
- **Stepper / 數字欄**：−／＋ 玻璃膠囊。
- **Sheet**：底部面板，grabber、detent（中 ≈ 50%、大 ≈ 92%）；中 detent 是懸浮玻璃（距螢幕邊 8px、大圓角），大 detent 貼邊、背後畫面縮小 0.92 並加圓角（iOS 26 推回效果）；可拖曳關閉（看速度）。
- **Alert**：置中玻璃卡，膠囊按鈕。
- **Dynamic Island 橫幅**：結果／錯誤提示從螢幕頂端中央的黑色膠囊用彈簧展開（例：「＋24.50 USDT · SR 霜月兔」），2.5 秒後收回。
- **圖示**：自畫 SVG，仿 SF Symbols 筆觸（24 viewBox、1.6–1.8 線寬、圓角端點），分頁選中用實心版本。不可使用 SF Symbols 原檔（授權不允許網頁使用）。
- **遊戲封面**：`/assets/games/<id>.webp`（512）與 `<id>-256.webp`（清單用），像 App Store 的 App 圖示：圓角約邊長 22.37%、0.5px 內描邊。

### 3.5 動效（絲滑度是驗收重點）
- UI 動作一律彈簧：CSS 用 `--spring-*` + `--spring-*-ms`；JS 用 `motion/react`（`{ type: 'spring', visualDuration, bounce }`，等同 SwiftUI `.spring(duration:bounce:)`）。預設 smooth（bounce 0），按鈕／切換用 snappy（0.15），慶祝才用 bouncy（0.3）。
- 推頁（push）：新頁從右滑入、舊頁往左退 30% 並微暗；返回反向。左緣 24px 內可**互動式滑回**（跟手、看放開速度決定完成或取消）。若返回是瀏覽器自己的手勢／返回鍵觸發（popstate 非來自我們的返回鈕），不要再播一次轉場（Safari 已經播過）。
- 分頁切換：快速淡入淡出（iOS 分頁切換不滑動），每個分頁保留自己的捲動位置。
- 首頁精選卡 → 遊戲頁：App Store 式放大轉場（共享元素，`motion` 的 layoutId）。
- 數字（餘額、倍率）跳動用彈簧滾動。
- 60fps：只動 transform / opacity；遊戲迴圈用 requestAnimationFrame + ref / CSS 變數，不要每幀 setState；不要動畫 layout 屬性。
- `prefers-reduced-motion` 或 App 內「減少動態」→ 改成淡入，結果照常顯示。

### 3.6 觸感與音效
- `haptic(kind)`：iOS 18+ Safari 用隱藏的 `<input type="checkbox" switch>` 在使用者手勢內觸發系統觸感；Android 用 `navigator.vibrate`；不支援就略過。選擇類用 selection、按鈕 light、贏 success、輸／錯誤 error。設定可關。
- 音效：Web Audio 合成（`src/lib/sound.ts`），短、輕、不搶戲；設定可關。

## 4. 資訊架構

網址用 History API（`/`、`/games`、`/games/:id`、`/collection`、`/activity`、`/activity/:playId`、`/account`、`/fairness`、`/search`、`/help`）。Android 返回鍵與 iOS 滑回都要能正確返回。

- **首頁**（App Store「Today」＋ Wallet）：小字日期＋大標題「今天」＋右上頭像。錢包式餘額卡（大數字、測試網標籤、儲值／明細）；有待賣回卡時顯示提醒卡（張數、合計、最快到期、「全部賣回」）；精選遊戲大卡（封面滿版、標題壓圖）；各分類橫向貨架（App 圖示列＋「開始」膠囊鈕）；最近大獎（真實資料，沒有就不顯示）。
- **遊戲**：大標題「遊戲」；分類分段（全部／快玩／闖關／紙牌／轉盤與骰子／機台）；清單列：64px App 圖示、名稱、一句話、RTP 小字、右側「開始」膠囊（fill-3 底、tint 粗體字，像 App Store 的「取得」）。
- **搜尋**（分頁列右側圓鈕）：底部玻璃搜尋欄（iOS 26/27 搜尋位置），即時篩選遊戲，空白時顯示精選。
- **收藏**：大標題「收藏」；分段：可賣回／已收藏／圖鑑。可賣回：總額＋張數＋最快到期＋「全部賣回」；卡片列有倒數（< 6 小時橘、< 1 小時紅），左滑「賣回」「收藏」；點卡 → 卡片詳情 sheet（大卡面、依稀有度的全息反光、傾斜跟手；局資訊；賣回／收藏）。圖鑑：20 張卡、稀有度、系列、參考價、我擁有幾張。實體卡顯示「實體」標籤；兌換實體寫「正式上線後開放」。
- **紀錄**：大標題「紀錄」；依日期分組（Wallet 交易樣式）：遊戲圖示、名稱、時間、下注 → 倍率／回購（綠／紅）；可篩選遊戲。點一局 → 局詳情：結果、卡片、公平資訊、「驗證這一局」（在瀏覽器用 `shared/` 引擎重算，顯示一致）。
- **帳戶**（頭像進入，設定 App 樣式）：頭像（依帳號產生的漸層圓）、名稱、訪客／錢包、地址複製；錢包（連接／中斷）；資產（餘額、儲值、提領＝測試網不可用並說明、餘額明細）；戰績（總投入、總回購、淨盈虧綠正紅負、勝率、局數、待賣回價值）；偏好（外觀 自動／淺色／深色、玻璃效果 清透／預設／霧面、音效、觸感回饋、減少動態、快速開卡、開卡後自動賣回）；公平驗證；玩法說明；關於（版本、網路：BNB Smart Chain 測試網）。
- **連接錢包 sheet**：偵測到的瀏覽器錢包（EIP-6963，用錢包自己提供的圖示與名稱）＋常見錢包（MetaMask、Trust Wallet、Binance Wallet、OKX Wallet，Logo 在 `public/assets/logos/`）。手機瀏覽器沒有注入錢包時，點錢包用 deep link 在該錢包 App 內開啟本站。流程：連接 → 簽名確認身分（說明「簽名只用來確認你是錢包主人，不會產生任何費用」）→ 完成。訪客也能直接玩（自動建立訪客帳號），連接錢包後換到該錢包的帳號。

### 4.1 遊戲畫面結構（所有遊戲共用，由 `src/game-kit` 提供）
- 導覽列（玻璃、浮在遊戲畫面上）：左返回（玻璃圓鈕）、中遊戲名、右「i」（資訊 sheet：玩法、賠付表、RTP、公平說明、音效開關）。
- 遊戲區（stage）：填滿中間，內容依容器大小縮放（cqw/cqh）。
- 下注面板（底部玻璃、上緣大圓角、含安全區）：第一列金額（餘額小字、−／金額欄／＋、½、2×）；第二列遊戲專屬控制；最後一列 1–3 個按鈕。局進行中金額鎖定。
- 結果：遊戲區大字倍率（贏綠／輸灰紅）＋ Dynamic Island 橫幅 ＋ 開卡（見 §2）。
- 重新進入有未完成的局（21 點、挖礦…）→ 自動接續。
- 不顯示底部分頁列。

## 5. 架構與檔案歸屬

```
shared/                 前後端共用（純 TS，不可用 DOM 或 Workers 專屬 API）
  fair.ts               可驗證隨機（已完成，有測試）
  engine.ts             引擎介面 GameEngine / Step / Outcome / replay（契約，勿改語意）
  catalog.ts            25 款遊戲清單（名稱、一句話、分類、RTP 文字、封面）
  cards.ts              20 張卡、稀有度、tierForMult、cardForMult
  api-types.ts          HTTP 契約（DTO、錯誤碼、路由表）
  games/<id>.ts         各遊戲引擎（遊戲負責人實作），games/index.ts 是登錄表（勿改）
server/ functions/ migrations/ wrangler.toml scripts/simulate.ts   後端負責人
src/api/                前端 API 用戶端與帳戶狀態（後端負責人）
src/styles/ src/ui/ src/app/ src/pages/ src/game-kit/ src/lib/ src/main.tsx index.html public/manifest*   前端平台負責人
src/games/<id>/         各遊戲畫面（遊戲負責人）；src/games/registry.ts 是登錄表（勿改）
src/games/_cards/       撲克牌視覺元件（紙牌組負責人；其他人可唯讀引用）
legacy/                 舊版程式（唯讀參考，不進打包；2026-12-11 已刪除，要看用 `git show 9ae09c2:legacy/<路徑>`）：legacy/src/pages/*.tsx、NewGames.tsx、data.ts、sound.ts、format.ts
contracts/              不要動
backend/                舊 Worker（後端負責人移植後刪除）
```

契約檔：`shared/engine.ts`、`shared/api-types.ts`、`src/game-kit/types.ts`。只能「加欄位」不能改語意；真的需要改，寫進 `docs/rebuild/REQUESTS.md`。

## 6. 引擎規則（shared/games/<id>.ts）

- 匯出 `export const engine: GameEngine<P, S, A, V>`（見 `shared/engine.ts`），另外可匯出 UI 需要的純函式（賠付表、倍率公式、預覽計算）。
- **規則與賠付表照舊版**（`legacy/src/pages/*.tsx`、`legacy/src/pages/NewGames.tsx`、`legacy/src/data.ts`、`README-DESIGN.md` 的表）。不要「順便改數學」。舊版有 bug 的地方修正後要在報告裡寫清楚。
- 所有隨機改用 `rng`（`shared/fair.ts`：`rng.next()`、`rng.int(n)`、`shuffle`、`pickWeighted`）。禁止 `Math.random`、`Date.now`。同樣種子＋參數＋動作序列 → 同樣結果。
- 多步驟遊戲：盡量在 `start` 就把隱藏資訊算好（牌序、地雷位置）放進 state；`act` 需要再抽時，伺服器會把 rng 接續在上一步的位置。
- 進行中的 `view` 不可洩漏隱藏資訊（地雷位置、下一張牌、爆點、莊家暗牌）；`done` 後的 view 可以全部揭露。
- `outcome.payoutMult` 以基本下注為基準；`stakeUnits` 是目前總下注（21 點加倍後 = 2，伺服器會扣差額）。
- 參數驗證用 `bad('白話中文原因')`。
- 測試：`shared/games/<id>.test.ts`（決定性、參數驗證、賠付表、進行中不洩漏、期望值 ≤ 1：能精確枚舉就枚舉，否則模擬，單一測試檔 < 10 秒）。
- 另外匯出 `export const rtpCases: RtpCase[]`（`shared/engine.ts`）：代表性參數＋（多步驟遊戲的）玩法策略＋文件上的 RTP；`npm run simulate` 會逐款跑並列表，任一款 > 1.00 即失敗。
- **火箭（crash）時間規則**（後端與火箭負責人共同遵守）：引擎匯出 `crashMultAt(ms): number`（起飛後 ms 毫秒的倍率，取到小數 2 位、無條件捨去）與 `crashMsFor(mult): number`。參數 `{ target?: number }`（自動領取，1.01–20.00）。`start` 回傳 `done: false`，view 只含 `{ target }`。動作：`{ type: 'cashout', at: number }`（`at` 由伺服器依時間算出，引擎只比對 `at < crashPoint`）與 `{ type: 'end' }`（伺服器在爆點或自動領取時間到時呼叫）。結束 view 揭露 `crashPoint`。

## 7. 協作規則（重要）

- 只改自己負責的路徑；別人的檔案只能讀。需要別人改 → 追加到 `docs/rebuild/REQUESTS.md`（`- [時間] 你 → 對方：內容`），自己先用替代方案繼續。
- 不要 `npm install`、不要改 `package.json`（已安裝：react 19、motion 12、hono 4、viem 2、@noble/hashes 2、vitest 3、wrangler 4、playwright-core、tailwindcss 4）。需要新套件寫進 REQUESTS.md。
- 不要 git commit / stash / reset / checkout / clean。負責人（主代理）統一 commit。
- 不要執行會覆蓋共用 `dist/` 的 `vite build`；要檢查打包用 `npx vite build --outDir /tmp/<你的代號>-dist`。
- `npx tsc -b` 會檢查全部；別人進行中的檔案可能暫時報錯，只修自己路徑內的錯。
- 進度里程碑追加到 `docs/rebuild/STATUS.md`：`- [HH:MM] 代號：完成了什麼／可以用了什麼`。
- 本機開發（各自的埠，避免互相干擾）：
  - API：`mkdir -p /tmp/<代號>-static && npx wrangler pages dev /tmp/<代號>-static --port <API埠> --persist-to .wrangler/state-<代號>`。本機資料庫：`npx wrangler d1 migrations apply gacha-dapp-db --local --persist-to .wrangler/state-<代號>`（migrations 有更新就重跑；後端完成前 `/api` 還不能用，先做引擎與畫面）。
  - 前端：`PORT=<前端埠> API_PROXY=http://127.0.0.1:<API埠> npx vite`。
  - 埠：後端 api 8788／5180；前端平台 ui 8789／5173；快玩組 g1 8790／5174；紙牌組 g2 8791／5175；牌桌機台組 g3 8792／5176。
  - 背景程式用完要關（記下 PID，結束前 kill）。
- 截圖驗收：`node scripts/shoot.mjs --url http://127.0.0.1:<前端埠>/<路徑> --out /tmp/<代號>-shots/<名稱>.png --scheme light|dark [--tap-text 開始]`，用 Read 工具看圖。390×844 淺色＋深色為主，另抽查 360×780 與 430×932（不可橫向溢出、不可被分頁列或面板擋住、可點區 ≥ 44px）。

## 8. 用語表

開始／下注金額（面板上寫「金額」）／餘額／回購價／賣回／收藏／可賣回／已收藏／圖鑑／儲值／提領／測試網／紀錄／公平驗證／伺服器種子／你的種子／局數／領取（火箭、收手類）／再來一局。
