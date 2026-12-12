# 星匣 電腦版／平板外殼規則（D1）

給遊戲畫面（D2，`src/game-kit/`、`src/games/`）和之後改版的人看。手機版不變。

## 斷點

| 寬度 | 版面 |
| --- | --- |
| < 640px | 手機：浮動分頁列、底部 Sheet（原樣） |
| 640–767px | 跟以前一樣：置中 440px 手機欄位，`body` 有 `transform`，所有 `position: fixed` 的層留在欄位裡 |
| ≥ 768px | 桌面外殼：左側導覽列＋右側內容區；Sheet 改成置中對話框；不顯示底部分頁列 |

- JS 用 `src/ui/breakpoints.ts`：`DESKTOP_QUERY = '(min-width: 768px)'`、`isDesktop()`、`useDesktop()`。CSS 寫 `@media (min-width: 768px)`，兩邊要一致。
- ≥ 768px 時 `body` **沒有** `transform`，`position: fixed` 是相對整個視窗。

## 變數（`src/index.css` 的 `:root`，手機上是 0／none）

| 變數 | 768–1199px | ≥ 1200px | 說明 |
| --- | --- | --- | --- |
| `--sidebar-w` | 232px | 264px | 左側導覽列寬度（手機 0px） |
| `--content-max` | 1280px | 1280px | 一般頁面內容欄最大寬度（手機 none） |
| `--content-pad` | 28px | 40px | 內容欄左右留白（手機 0px） |
| `--tabbar-space` | 40px | 40px | 桌面沒有分頁列，只留一般底部空白 |

`--gutter`（16px）、`--safe-*` 在桌面不變。

## 外殼結構（`src/app/Shell.tsx`）

```
#app.shell[data-desktop]
├─ aside.sidebar-wrap（只在桌面渲染，寬 --sidebar-w，內含玻璃面板）
├─ .shell-main（手機 inset:0；桌面 left: var(--sidebar-w)）
│   ├─ .tab-layer × 分頁 → .screen（contain: layout paint size）→ 頁面或遊戲
│   └─ .offline-pill
└─ nav.tabbar（只在手機渲染）
```

- 推頁／返回動畫在 `.shell-main` 內水平滑動（寬度＝內容區寬度）。
- `.shell-main[data-fullscreen]`：目前是遊戲頁（`isFullScreen(path)`）。

## 遊戲頁（`/games/<id>`）在桌面

- **側欄保留**，遊戲畫面填滿右側內容區：`.screen` 的大小＝`100vw - --sidebar-w` × `100vh`。
- `.screen` 有 `contain: layout paint size`，所以遊戲裡 `position: fixed` 的元素（下注面板等）**本來就被關在 `.screen` 裡**，不會蓋到側欄。請用容器寬度排版（`100%`、container query、`cqw`），**不要用 `100vw`／`innerWidth`**（會多算側欄寬度）。
- 桌面內容區很寬（約 500–1650px），遊戲桌面建議：遊戲舞台置中、限制最大寬度，下注面板放右側或舞台下方，由 D2 決定。
- Portal 到 `document.body` 的層（不在 `.screen` 裡）：
  - Sheet（含遊戲的「玩法說明」、輪盤選號）→ 桌面自動變成置中對話框，不用改。
  - Alert → 置中，不用改。
  - 頂部提示（island banner）→ 已改成置中在內容區上方（`left: var(--sidebar-w)`）。
  - 開卡動畫 `RevealOverlay`（`src/game-kit/reveal.tsx`，`.rv`、`.edge-glow` 是 `position: fixed; inset: 0`）→ D2 決定桌面保留蓋住整個視窗（含側欄）；卡片圓角已由 D2 在 `.rv-stage` 加容器修好。

## 一般頁面（`src/app/Page.tsx`）

- `.page-content` 在桌面：`max-width: calc(var(--content-max) + 2 * var(--content-pad))`、置中、左右留白；裡面的元件照舊用 `--gutter`。
- `<Page width="reading">`：設定型頁面（帳戶、遊戲限制、公平驗證、玩法說明、餘額明細、局詳情）內容欄 760px。
- 頁首大標題的帳戶頭像在桌面隱藏（側欄已有帳戶入口）。
- 推頁在桌面維持堆疊＋返回鍵，返回鍵對齊內容欄左緣。

## Sheet → 對話框（`src/ui/Sheet.tsx`）

- 桌面用 `DialogImpl`：寬 540px、最高 `min(100%, 860px)`、內容可捲動、點背景或 Esc 關閉（`dismissible={false}` 時不行）、不推縮背景。
- 手機維持原本的底部抽屜（detents、拖曳）。視窗跨過 768px 時會自動換成另一種。

## 頁面元件（桌面）

- `GameGrid`（`src/pages/parts.tsx`）：遊戲封面格線（`auto-fill, minmax(156–168px)`，約 4–6 欄），首頁分類、遊戲列表、搜尋結果在桌面用它；手機仍用原本的橫向貨架／清單。
- 首頁：登入卡｜餘額卡＋賣回提醒並排；今日精選橫幅（右側方形封面＋模糊底）；有大獎資料時放在橫幅右側。
- `.pg-narrow`：清單限寬 860px、靠左（紀錄、搜尋分類）。收藏的可賣回改兩欄（合計卡固定在左）。
- 卡片：game-kit 的 `.cf` 圓角用 `cqw`，但 `.cf` 本身就是容器，所以它自己的圓角會量「上一層容器」，沒有就量視窗寬（桌面上變成很圓的膠囊）。寬度 ≥ 640px 時在 `.card-tile`、`.cardsheet-face` 加了 `container-type: inline-size` 修掉（640–767 的手機欄位原本也有這個問題，一起修；< 640 不變）；遊戲裡如果有把 `CardFace` 放在很寬的畫面，D2 也要在外層加容器（或把 `.cf` 圓角改成不靠 cqw）。
