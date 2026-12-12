# Voxa Bet 標誌定稿

B 聲波 Pulse 的圖示（五條音軌組成的 V）＋ A 刀鋒 Blade 的字標（粗斜體大寫「VOXA」＋小字「BET」），顏色用 B 的青色系。

![總覽](overview.png)

## 怎麼組合在一起
- **同一個斜角**：音軌圖示跟字母一樣斜 12°，圓角是在斜過之後才做，四個角大小一致，看起來是同一套字形。
- **高度比例**：圖示高度＝VOXA 大寫高度 × 1.24，置中對齊大寫，上下各多出一點，讓圖示看起來不會比字小。
- **間距**：圖示和 V 之間留 0.36 個大寫高度（以大寫頂端量，斜體才不會看起來太開）。
- **BET**：大寫高度的 40%，跟 VOXA 同一條基線，緊貼在 A 後面。
- **音軌**：條寬 22、間距 7（以 100 單位高計），比 B 原稿略粗，跟粗體字母的筆畫重量一致。

## 色碼
| 用途 | 色碼 |
| --- | --- |
| 主色・訊號青（深底的圖示、BET） | `#20D6FF` |
| 圖示漸層頂端（App 圖示、牌背） | `#8CF0FF` |
| 淺底用青（淺底的圖示、BET） | `#0091C2` |
| 深色底 | `#06131C` |
| 深底文字（VOXA） | `#FFFFFF` |
| 淺底文字（VOXA） | `#0A1D29` |
| 淺色底 | `#F1F6F9` |

## 檔案
| 檔案 | 用途 |
| --- | --- |
| `icon.svg` | App 圖示 1024×1024，滿版方形（系統自己會套圓角）。 |
| `icon-maskable.svg` | Android 可遮罩圖示，圖示縮小留安全邊距，圓形遮罩也不會切到。 |
| `favicon.svg` | 網頁小圖示，32 格線重畫（條比較細、間距比較寬），16px 仍看得出五條。 |
| `mark.svg`／`mark-light.svg` | 只有圖示、透明底（深底青／淺底青）。 |
| `wordmark-dark.svg`／`wordmark-light.svg` | 橫式完整標誌，含底色與留白，深底／淺底。 |
| `wordmark-dark-clear.svg`／`wordmark-light-clear.svg` | 同上但透明底、不留白，放進網頁用。 |
| `wordmark-white.svg` | 全白版，給彩色底或照片上。 |
| `*.png` | 預覽圖（icon 1024／180／32／16、favicon 32／16、字標 2 倍）。 |

## 使用規則
- 深色底用 dark 版，淺色底用 light 版；彩色底或照片用全白版。不要把青色字標放在藍色、紫色底上。
- 周圍至少留「一條音軌的寬度 × 2」的空白；完整標誌最小高度 20px，再小就只用圖示。
- 不要把圖示轉正、拉長、加外框或換顏色；不要把 VOXA 改成細體或正體。

## 網站上用在哪
- `public/favicon.svg`、`public/icons/`（icon-192／512、apple-touch-icon、icon-maskable-512、icon.svg）。
- 程式元件 `src/ui/brand.tsx`：`BrandWordmark`（完整標誌，深淺色自動切換）、`BrandGlyph`（只有圖示）、`BrandMark`（App 圖示方塊）。圖形資料在 `src/ui/brand-paths.ts`（自動產生，不要手改）。
- 卡包、收藏卡背面、撲克牌背、前台側欄、後台登入頁與側欄。

## 重新產生
原始程式在 `../_src/`（所有字母與圖形都是幾何路徑，沒有外部字型）：
```sh
cd docs/brand/voxa/_src
node final-build.js     # 這個資料夾的 SVG 與 PNG
node final-overview.js  # overview.png，並複製到桌面
node final-site.js      # 網站用的 favicon、PWA 圖示、src/ui/brand-paths.ts
```
參數在 `final.js`（色碼、斜角、音軌）、`lockup.js`（比例、間距）、`final-icons.js`（App 圖示與 favicon）。
