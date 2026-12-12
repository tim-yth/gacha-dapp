# 前台出入金畫面（C）進度

- [x] 1. endpoints.ts：addWithdrawAddress、removeWithdrawAddress；requestWithdrawal 註解
- [x] 2. money.tsx：Google 帳號可用、DepositRequest.to、訪客說明（Google＋錢包）
- [x] 新檔 QrCode.tsx、DepositAddress.tsx；money.css 新樣式
- [x] 3. DepositSheet：專屬地址＋QR、錢包帳號切換「轉帳到我的地址／從錢包儲值」、Google 測試網說明（tsc 過）
- [~] 4. 新檔 WithdrawAddresses.tsx（AddressPicker、AddAddressSheet、fmtDelay）；WithdrawSheet 接線中
- [x] 4. WithdrawSheet：地址簿選擇、未生效倒數、新增／移除、wagerDue 提示與停用（tsc 過）
- [x] 5. Account.tsx Google 說明改掉（資產區、首頁本來就不分帳號，閘門在 sheet 裡）
- [x] 6. i18n：zh-Hans／en 新增文案，移除不用的舊 key
- [~] 7. 本機實測：pages dev 8803、vite 5187、D1 種子 acc_fe_google(11..)/acc_fe_wallet(22..)/acc_fe_google2(33..)；截圖腳本 /tmp/fe-shoot.mjs → /tmp/starbox-money-shots
  - 截圖修正：地址分組、網路名換行、可提領→餘額（有 wagerDue）、地址排序、中文模板去多餘空格
  - 新增地址加入大小寫檢查（viem isAddress strict，動態載入）；新增流程實測成功
  - 沒有地址時提領按鈕改成「新增提領地址」；錢包帳號儲值兩種模式截圖 OK
- [x] 8. tsc 0 錯、npm run build 成功、vitest test/i18n.test.ts 13/13
- 完成：伺服器已關（8803、5187）；截圖 /tmp/starbox-money-shots/
