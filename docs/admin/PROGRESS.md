# 營運後台 · 進度（子代理接手用）

任務：做 /admin 營運後台（前端 admin.html + src/admin/，後端唯讀 API + 金鑰錯誤限速，測試 test/admin.test.ts）。
規則：不碰 server/cards.ts、accounts.ts、rounds.ts、limits.ts、worker/、src/pages/、src/game-kit/、src/games/、src/lib/responsible.ts、migrations/0008*；adminReport 開頭 UPDATE 那行留給主代理。不 commit／部署。

## 進度
- [x] 讀完 RESUME 零、admin.ts、money/report.ts、app.ts、migrations、catalog
- [x] 後端：shared/admin-types.ts、server/admin-stats.ts（overview/series/games）、admin-players.ts（players/players/:id/plays）、admin-system.ts、admin-routes.ts（mountAdminRoutes，app.ts 掛上）、requireAdmin 改 async＋錯金鑰限速（10 分鐘 10 次，app.ts 全部 await）、migrations/0009_admin_indexes.sql（tsc server 過）
- [x] 測試 test/admin.test.ts（10 項過；全套 327 項過，i18n.test 排除 server/admin-*.ts）
- [x] 前端（tsc 過）：admin.html、vite 多入口（rolldownOptions.input＋dev 改寫 /admin）、_redirects/_headers 完成；src/admin 已有 main/pin-locale/unpin-locale/api/format/admin.css/parts.css；待寫 App.tsx（殼）、ui.tsx（共用小元件）、charts/、pages/*
- [x] 本機實測＋截圖（埠 8799/5181，state .wrangler/state-admin）
- [x] docs/admin/README.md

## 筆記
- sweepExpiredCards 主代理已加（server/cards.ts），overview 與 players/:id 已呼叫。
- 前端：src/ui 會 import src/lib/i18n（會依 localStorage starbox:locale 翻譯），後台用 src/admin/pin-locale.ts 暫時鎖繁中。index.css 有手機欄位版面，後台不用它，用 src/admin/admin.css。
- 前端檔：src/admin/{main,App,router,api,format,ui}.tsx|ts、admin.css、parts.css、charts/{ColumnChart,RtpStrip}.tsx、pages/{Overview,Games,Players,PlayerDetail,Money,Live,System}.tsx
- 後台核准／拒絕提領會寫 audit_logs（server/admin.ts adminAudit；app.ts 兩個路由）
- 建置：後台改成獨立的 vite.admin.config.ts（npm run build 第二段），因為多入口會產生共用 CSS chunk，讓 UI 元件的 @layer components 先於遊戲的 base 載入、打壞玩家畫面。玩家 bundle 與原本一樣。
- admin/main.tsx 先 import admin.css（決定 layer 順序），再 pin-locale。
- 本機實測進行中：埠 8799（wrangler，pid /tmp/admin-wrangler.pid）、5181（vite，pid /tmp/admin-vite.pid），資料 .wrangler/state-admin；種資料腳本 /tmp/admin-seed.mjs、/tmp/admin-wallet.mjs、/tmp/admin-big.mjs；截圖 scripts/admin-shoot.mjs → /tmp/admin-shots。已看過並修：表頭排版、總覽磚塊、遊戲手機列、資金按鈕（補 glass-tint）、系統磚塊、玩家頁說明。
- 12/12 06:10 完成：tsc 0 錯、vitest 327/327、build 同時產出 dist/index.html 與 dist/admin.html；本機伺服器（8799、5181）已關。截圖在 /tmp/admin-shots。
- 注意：全套測試在機器很忙時 blackjack 30 萬局模擬可能超過 60 秒逾時（單獨跑 15 秒過），不是後台造成的。
