# 星匣 StarBox · 前端重設計說明

> 這次重設計的執行紀錄：Claude opus 5.5（--effort xhigh）做了兩輪，
> 兩輪都在約 20–22 分鐘被執行時限終止（第一輪外部 SIGTERM、第二輪
> 20 分鐘 timeout；都不是 503），只留下基礎層（設計 token、自畫 icon、
> 卡面徽章、品牌 SVG）。接線與頁面重排由 Juno 按同一份 brief 完成。
> 機率 / 回購價數字未動，遊戲邏輯未動，後端與合約未動。

## 為什麼這樣改

舊版像 AI 前端的原因（已全部改掉）：
1. 奶油底 + 全站同款 glass 圓角卡片堆疊，沒有層級。
2. 29 處漸層，卡片每張彩虹漸層、高飽和撞色。
3. 30 多處 emoji 當圖示。
4. 字階無系統，到處 extrabold + text-3xl。
5. 大廳一屏塞爆（hero + 跑馬燈 + 4 格統計 + 5 遊戲 + 6 精選卡 + 新手 3 步 + 賠付表 + 鏈選擇）。
6. 動效廉價（無限掃光、跑馬燈）。

新方向：深色星空底 + 奶油金點綴 + iOS 26 Liquid Glass 材質，
品牌識別「星匣」，每屏只講一件事（Tim 要求：簡單明瞭）。

## 配色 token（src/index.css @theme）

| 用途 | Token | 值 |
| --- | --- | --- |
| 夜空底 | night-950 / 900 / 850 | #070912 / #0B0E1A / #10142A |
| 月白主文 | moon | #F2F0E8 |
| 次文 | mist / dusk | #9AA0B5 / #767C99 |
| 奶油金點綴 | gold-500 / 300 / 100 | #D4A437 / #E8C878 / #F6E9C6 |
| 稀有度 | r-n / r-r / r-sr / r-ssr / r-ur | #8D93A8 / #7FA9C9 / #A79BD8 / #E8C878 / #F4E4B4 |

禁止：大面積紫藍漸層、高飽和撞色、彩虹漸層、奶油底大面積留白。

## 字階（四級 + 遊戲數字）

- Display：28/700，緊字距（頁標題）
- Title：18/700（區塊標題、卡片名用 serif）
- Body：15/400（內文）
- Caption：12/600，字母間距 0.08em，全大寫標籤
- 數字：tabular-nums 等寬對齊；大數字 48px（Crash 倍率）

## 間距與觸控

- 設計寬度 390px 為主，桌面 max-w 480px 置中。
- 螢幕左右 gutter 20px；主按鈕 min-height 52px；次要操作 44px。
- 底部導覽：浮動膠囊（bottom 12px、左右 16px、圓角 28px），
  最多 5 個：大廳、遊戲、卡池、收藏、我的；active 有玻璃 pill + 金色 icon。
- 遊戲操作放拇指區，操作欄 sticky bottom；遊戲頁自動隱藏導覽列（focus 模式）。

## 圖示

- 功能 icon：全部自畫 SVG（src/components/icons.tsx，24 viewBox、1.5px 描邊、currentColor）。
- 卡面：SVG 星座徽章（src/components/card/emblems.ts + EmblemArt.tsx），每張卡專屬幾何圖形 + serif 單字母。
- 錢包品牌 Logo：官方原始 SVG（public/assets/logos/），不改色、不重繪。
- 全站 emoji 零殘留（src 與 dist JS 皆已 grep 驗證）。

## 動效（參考 Stake Originals 的節奏，包進 Liquid Glass）

- 曲線：cubic-bezier(0.22, 1, 0.36, 1)；彈簧：cubic-bezier(0.34, 1.56, 0.64, 1)。
- 頁面切換：新頁帶玻璃光澤由右滑入，舊頁淡出縮小 0.96，0.45s；手機左右滑手勢（>60px 才切頁，否則回彈）。
- 開包：先撕封包（0.5s），再 3D 翻面（0.6s）；SSR/UR 加光暈擴散 + 粒子 + 震動一次。
- 卡片：厚度（多層陰影 + 金邊）、反光跟指標走、傾斜最多 10deg 帶慣性回正。
- 21 點：發牌滑入 + 輕微旋轉，stagger 80ms；Crash：倍率曲線 SVG 即時繪製；
  Dice：3D 骰子滾動 0.7s 定格；Mines：翻格 0.25s + 寶石浮現，踩雷全盤震動；
  Plinko：球逐格掉落每格 90ms。
- 尊重 prefers-reduced-motion 與「我的 › 動效」開關：關閉時全部改淡入。

## image 2.5 實測狀態

- 上一輪 Claude 的工作草稿裡有 try-image.mjs，但草稿目錄在收尾前已刪除，
  其執行結果記錄已不可考，無法謊稱成功或失敗。
- 上線的視覺資產 100% 是自畫 SVG（icon、卡面徽章、品牌星空、襯線字體子集），
  沒有使用任何 AI 生成圖片；image 2.5 未用於本次交付。

## 390px 手算驗收清單（本機無瀏覽器，以 390px 為基準手算）

內容寬 = 390 − 20×2 = 350px。

- [x] Mines 格子：(350 − 4×8) / 5 = 63.6px ≥ 56px
- [x] 導覽列：膠囊寬 390 − 32 = 358px，5 項各約 71px，icon 22px + 11px 標籤放得下
- [x] 21 點手牌：64px 寬，5 張重疊偏移 36px，總寬 64 + 4×36 = 208px < 350px
- [x] 金額 chips：可換行，每顆 min-height 44px
- [x] 主按鈕 min-height 52px；Plinko 13 格：每格約 26px，11px 字體符合下限
- [x] 卡池/收藏雙欄：(350 − 12) / 2 = 169px 寬，5/7 卡面高約 236px
- [x] 大廳精選卡輪播：168px 卡片 + scroll-snap，邊緣漸隱遮罩
- [x] 無橫向溢出：.screen overflow-x hidden；.snap-x 僅內部橫向捲動
- [x] 功能不變：開包、賣回/保留/兌換、72h 倒數、localStorage、錢包連接，邏輯未動
- [x] `npm run build` 0 error；emoji grep src + dist JS 皆為 0

## 改了哪些檔案

- 新增：src/components/icons.tsx、src/components/card/EmblemArt.tsx、src/pages/Me.tsx、
  public/assets/brand/、public/assets/fonts/、README-DESIGN.md
- 重寫：src/App.tsx、src/components/ui.tsx、src/pages/Lobby.tsx、Blackjack.tsx、
  Crash.tsx、Dice.tsx、Mines.tsx、Plinko.tsx
- 整理：src/pages/Collection.tsx、Pool.tsx、Records.tsx、Verify.tsx、Help.tsx
  （亮色 class → 深色 token、emoji → 自畫 icon）
- 小改：src/store.tsx（Page 增加 'me'，其餘 API 不變）、src/data.ts（卡面視覺欄位）、
  src/index.css（整套設計系統）
