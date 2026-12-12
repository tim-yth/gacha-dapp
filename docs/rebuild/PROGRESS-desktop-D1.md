# D1 電腦版外殼與頁面 — 進度

## 已讀
- index.css：≥640px 時 body 收成 440px 欄位（transform 讓 fixed 層留在欄位內）
- Shell.tsx / shell.css：每個分頁一個堆疊，浮動分頁列在 .shell 內；搜尋框在分頁列裡（搜尋模式）
- Sheet.tsx：portal 到 body，pushBack 讓 #app 縮小；lockBackground 讓 #app inert
- .screen 有 contain: layout paint size → 遊戲裡的 fixed 層本來就被關在 .screen 內
- portal 到 body 的：Sheet、Alert、Banner（island）、開卡 RevealOverlay（game-kit，D2）

## 計畫
- 斷點：<768 手機（640–767 維持 440 欄位，與現在相同）；≥768 桌面外殼（側欄＋內容區）
- 側欄放在 #app 裡（Sheet 開啟時一起 inert）；分頁層移到 .shell-main
- Sheet 在 ≥768 改置中對話框（不推縮背景）
- 頁面：.page-content 限寬置中，各頁格線

## 進度
- [ ] 改前手機截圖 /tmp/desktop-shots/before-*
- [ ] index.css 斷點
- [ ] Shell 側欄
- [ ] Sheet 對話框
- [ ] 各頁格線
- [ ] DESKTOP.md
- [ ] 截圖驗證、tsc、build、i18n test
- [x] 改前截圖（390 深淺、1440 深 home/games/deposit）/tmp/desktop-shots/before-*；腳本 /tmp/desktop-shots/shoot-d1.mjs
- [x] index.css：640–767 仍是 440 欄位；≥768 桌面變數（--sidebar-w 232/264、--content-max 1280、--content-pad 28/40）
- [x] src/ui/breakpoints.ts（DESKTOP_QUERY、useDesktop）
- [x] Sidebar.tsx / sidebar.css；Shell 加 .shell-main、桌面不渲染 TabBar
- [x] Page width='reading' 屬性；shell.css 桌面欄位規則
- [x] Sheet 桌面 DialogImpl＋sheet.css；island 置中於內容區
- [x] 首頁桌面格線（登入卡｜餘額卡＋賣回提醒、精選橫幅＋大獎側欄、分類 GameGrid）
- [x] 遊戲／搜尋桌面用 GameGrid；搜尋分類、紀錄清單 pg-narrow；收藏分頁限寬、可賣回兩欄、卡片格線
- [x] 帳戶／限制／公平／說明／明細／局詳情 width="reading"
- [x] 發現 game-kit .cf 的圓角用 cqw（無上層容器時＝視窗寬）→ 桌面在 .card-tile／.cardsheet-face 加 container-type（DESKTOP.md 已註明給 D2）
- 下一步：1024×768、淺色、390 對照、卡片詳情、build
- [x] 遊戲分類切換限寬；收藏可賣回在桌面改提示「點一張卡可以看詳情或賣回」（新增 zh-Hans／en 翻譯）
- [x] 驗證：Esc／點背景關閉對話框、側欄導覽／帳戶／搜尋；390 改前改後像素比對（只有頭像顏色、資料不同）
- [x] tsc 0 錯、build 成功、i18n test 13/13；打包版 1440／390 首頁截圖正常
- 完成
- [x] 依主代理轉 D2 提醒複查卡片：1440／1024 圖鑑、已收藏、卡片詳情對話框正常；首頁沒有 CardFace；局詳情與可賣回的 CardThumb 用 px 不受影響。容器修正改成 ≥640px（640–767 欄位原本卡片是藥丸形、角標被切，一起修好；390 不變）
