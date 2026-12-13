# 自動下注（長按）進度

範圍（使用者決定）：只有彈珠 plinko＋老虎機 slot。其他遊戲不加。

- [x] 共用 hook `src/game-kit/autoplay.tsx`（useAutoPlay、AutoPlayRule），由 `src/game-kit/index.ts` 匯出
- [x] 彈珠改用共用 hook（行為不變）
- [x] 老虎機：長按自動、快速停輪（Stage.tsx land quick）、提示條、規則一句；自動時金額檢查交給 round.start（餘額不足會跳提示條）
- [x] 字典 zh-Hans／en 新增 3 條
- [x] tsc 0 錯、i18n 測試 13/13、build 成功
- [x] playwright 實測彈珠＋老虎機（長按進自動、放開持續、點一下停、餘額不足自動停）；截圖 /tmp/autoplay-shots/
