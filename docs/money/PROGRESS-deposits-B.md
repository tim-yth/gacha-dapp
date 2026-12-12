# B 組進度：專屬儲值地址入帳、提領地址簿、rollover（2026-12-12）

- [x] 1 migrations/0011_personal_deposits.sql
- [x] 2 config.ts moneyAllowed(account)
- [x] 3 server/money/addresses.ts（專屬地址、提領地址簿）
- [x] 4 deposits.ts（專屬地址入帳、掃描、rollover、歸集轉帳不算不明儲值）
- [x] 5 withdrawals.ts（toAddress、Google、rollover 檢查）
- [x] 6 rounds.ts 兩個 UPDATE（wager_due_cents 扣減）
- [x] 7 app.ts 路由
- [x] 8 notify：新增提領地址通知、審核訊息收款地址
- [x] 9 i18n
- [x] 10 測試 money.test.ts／notify.test.ts
- [x] 11 docs/money/README.md
- [x] 12 tsc＋vitest（tsc -b 0 錯；全套 347/348，唯一失敗是 A 組 sweeps.ts 的「歸集交易沒有上鏈，會重新歸集」不在 i18n 名單）

決定：
- 共用地址收到「從專屬儲值地址轉來」的錢＝歸集（測試網出款錢包＝共用儲值地址），不記儲值、不當不明來源。
- 最低儲值：專屬地址低於最低儲值記 unmatched（account_id＝主人），共用地址照舊（≥1 分就入帳）。
