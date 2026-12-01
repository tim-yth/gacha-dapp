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
- 錢包 Logo：見 public/assets/logos/。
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

## 2026-12-01 八點重做：賠付重設（買回價 = 下注 × 遊戲倍率）

### 問題根源（Tim 的例子：Plinko 1.4x、下注 10，回購卻只有 5）
舊模型是「遊戲結果 → 檔位 → 檔位內隨機抽一張卡，賣回價 = 那張卡的參考價」。
倍率和卡價是兩次獨立隨機：倍率贏了，卡卻可能抽到低價；輸了也可能抽到高價。
更嚴重的是舊檔位平均價本身就不等於賠付表：UR 池三張卡 100/50/50，均值 66.67
（賠付表寫 10x 大獎 1% 應為 100，但抽到 50 的機率是 2/3），N 池均值 1（不是 0）。

### 對照 Binance Gacha 怎麼做
Binance Gacha（Renaiss 營運）沒有「輸贏」這層：付一包的錢 → VRF 從已鎖池的卡池
抽一張 → 每包一定拿到一張卡，卡的價值就是結果；72 小時內可按報價賣回，
逾期 NFT 轉進錢包、初次回購機制消失。抽卡不放回（set 內不重複）。
我們的產品在上面多了一層「遊戲」：遊戲結果必須有意義，所以規則改成——
輸了只能拿低價卡（回購 0），贏了才進高檔；每包還是會開出一張卡（和 Binance
一樣，輸家拿的是價值 0 的普通卡），但卡的價值由遊戲倍率直接決定，不再二次隨機。

### 新模型（src/data.ts、src/store.tsx openPack）
- 每一局先算出「遊戲倍率 m」，買回價 = 下注 × m（四捨五入到分）。
- 卡面依 m 選最接近目標參考價的卡（`drawCardForMult`），卡只是金額的容器；
  收藏/開包畫面顯示的賣回金額一律是「下注 × m」，卡池頁的價標為「參考回購價」。
- 檔位只決定卡面稀有度：m≥3 UR、≥2 SSR、≥1 SR、≥0.5 R、其餘 N。
- 開包流程不變：每局結束一定進卡盒（撕開 → 3D 翻牌），再顯示卡，不直接冒出一張卡。

### 每款遊戲的倍率（期望值目標 0.90x，$10 包期望值 $9）
| 遊戲 | 倍率規則 | 期望值 | 莊家優勢 |
|---|---|---|---|
| 21 點 | 輸/爆牌 0x · 平手 1x · 贏 17–19 點 1.3x · 20 點 2x · 21 點/Blackjack 3x | 0.903x（60 萬局蒙地卡羅） | 9.7% |
| 火箭 | 爆點分布 P(爆點>x)=0.90/x（上限 20x），領取幾倍就回購幾倍 | 0.900x（解析，與領取時機無關） | 10.0% |
| 骰子 | 達標倍率 = 0.90 ÷ 勝率，沒達標 0x | 0.900x（解析） | 10.0% |
| 挖礦 | 收手倍率 = 0.90 ÷ 存活率（精確組合數），上限 10x，踩雷 0x | ≤0.900x（解析，上限只會降低期望值） | ≥10.0% |
| 彈珠 | 落格倍率表以二項分布校準（見下），期望值 0.90x | 0.896–0.901x（精確枚舉，9 種排數×風險組合） | 9.9–10.4% |

驗算腳本：`npm run simulate`（scripts/simulate-rtp.ts），2026-12-01 實測五款全部 ≤0.91x。
舊規則的虧損點（已修掉）：舊 Crash 在 2.5x 領取期望值 1.18x（勝率 59% × SSR 2x）、
舊 Dice 50% 勝率期望值 1.00x（SSR 2x），長期必虧。

### 彈珠倍率表怎麼校準
基礎表 → 風險塑形（低風險向 1 收斂、高風險向兩端拉開）→ 夾在 [0.1, 20] →
以二項分布算期望 → 等比縮放到期望 0.90（`plinkoTable(rows, risk)`，src/data.ts）。
原 16 排表只有 16 格、17 個落點會溢出，已補齊為 17 格。
16 排/中風險邊格原始 27.99x 被 20x 上限夾住，期望值 0.896x（莊家更有利）。

### 本輪其他改動
- **動畫重做（參考開源）**：Crash 火箭沿倍率曲線上升（尾焰閃爍、煙霧拖尾、爆掉爆炸，
  參考 beUI Casino Crash 的紙飛機沿曲線飛行、Paidguy/casino 的 React 賭場遊戲結構）；
  Plinko 球預先算整條路徑、一格格下墜，碰到的釘子閃一下、落格脈衝；
  21 點有發牌區（毛氈桌 + 莊家/玩家區 + 右上角牌靴，牌從牌靴一張張飛出來、140ms 錯開）。
  全部遊戲加 Web Audio 音效（src/sound.ts，無外部音檔：發牌、翻牌、開包撕開、贏/輸、
  火箭點火/爆炸、骰子、彈珠釘、寶石/地雷、按鈕聲；「我的」頁可關）。
- **自家設計**：21 點用星匣牌背（深藍底 + 金色星 +「星匣 STARBOX」，翻牌時也好看）；
  Mines 礦格四態（未翻石面＋星匣刻紋／已翻寶石凹陷發光／地雷紅裂紋／局後揭曉半透明）；
  Crash 火箭、Dice 點數骰（六面點陣，不再顯示數字面）、Plinko 金色星紋彈珠都是自畫 SVG。
- **卡池重做**：20 張卡面改用自畫 SVG 插畫（scripts/gen-card-art.mjs 生成，
  public/assets/cards/c01–c20.svg，統一風格：深色場景 + 月白動物剪影 + 金色點綴，
  每張專屬場景）。image 2.5 未用：自 2026-11-19 起 429/503 不穩，等待它會拖住上線；
  內建圖片模型亦未用：20 張風格一致的點陣圖在本機無法逐張驗圖，SVG 可逐張檢視且
  檔案小、可重跑；之後要換 AI 繪圖時，同一批 SVG 可直接替換。
- **導覽 bug**：底部「遊戲」原直接跳 21 點（App.tsx NAV id 寫死 blackjack），
  改為遊戲大廳頁（src/pages/Games.tsx，5 款都能選）；遊戲內頁也高亮「遊戲」。
- **盈虧顯示**：大廳與「我的」頁加 Pnl（src/components/ui.tsx）：已實現淨盈虧
  （綠正 / 紅負，= 已回購 − 已投入）、總投入、總回購、勝率、持有卡未實現價值，
  全部取自 store 的 spent/earned/plays/collection，不寫死。
- **刪句**：全站刪「錢包品牌 Logo 為各品牌官方原始 SVG。」（Me 頁可見句、
  ui.tsx/icons.tsx 註解、README 同類表述）；錢包 Logo 本身（public/assets/logos/）不動。
- **卡池觸控**：橫向卡排不再攔截縱向滾動——.snap-x/.pool-row/.cc-tilt 皆放行 pan-y，
  卡片傾斜只跟滑鼠（pointerType 判斷），App 頁面左右滑手勢跳過橫滑區與拉桿。
- **頂欄排版（截圖問題）**：品牌按鈕 flex-shrink:0 + white-space:nowrap（「星匣」不再
  拆成兩行），餘額單行，頂欄動效開關移出（已在「我的」頁），錢包按鈕限寬 + 省略號。
