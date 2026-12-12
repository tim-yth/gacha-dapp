# D2 電腦版遊戲畫面 — 進度

## 做法
- `.gs` 設 `container: gs / size`；`@container gs (min-width: 760px)` 時：標題列橫跨頂端（返回＋標題靠左＋玩法說明），舞台在左（absolute、置中、max 980×860、圓角），下注面板在右（寬 clamp(380px, 30cqw, 420px)、內容高度、可捲動）。手機（窄容器）不受影響。
- D1 已上線：側欄 232（768–1199）／264（≥1200），body 在 ≥768 不再是 440 欄位。

## 截圖
- 改前手機：/tmp/desktop-shots/games-before-*-390x844-*.png
- 腳本：/tmp/desktop-shots/d2shoot.mjs、sheet.py

## 進度
- [x] GameScreen 桌面版 CSS（game.css）
- [x] 1440 全 25 款第一輪
- [x] 逐款修正：limbo、mines、wheel、bars、flip、diamonds 桌面加大主體；其餘 1440 已看過（含玩一局）
- [x] reveal：≥640 卡片圓角改用卡片本身寬度（原本會變成藥丸形）、≥768 卡片 300px
- [x] 1024×768 全 25 款（側欄 232，舞台約 364 寬，像手機）
- [x] 島（D1 已置中於內容區）：1440 遊戲結果都正常；reveal 蓋整個視窗（含側欄），維持
- [x] 淺色 1440 代表款；390 改前／改後比對：只差餘額數字與遊戲殘留狀態（keno 已選號、mines／rps 進行中），版面不變
- [x] tsc -b 0 錯、npm run build 成功、vite preview 5197 截 limbo／roulette／blackjack 正常

## 需要 D1 配合
- CardFace（`.cf`）的圓角是 `6.5cqw`，量的是外層容器；若外層沒有 container（例如直接放在桌面頁面上），會用視窗寬度計算，桌面上變成藥丸形。收藏／圖鑑等頁面若有這情況，外層加 `container-type: inline-size` 即可（開卡畫面我已在 card.css 處理）。
