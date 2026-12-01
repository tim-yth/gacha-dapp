# 合約部署（BSC Testnet → 主網）

計劃書第 8–9 章。**主網部署前必須完成審計清單（見 AUDIT-CHECKLIST.md），未經審計與多簽確認禁止執行主網部署。**

## 準備

```bash
npm install
npx hardhat compile
npx hardhat test
```

## BSC Testnet 部署

```bash
# .env（不要進 repo；見 .env.example）
PRIVATE_KEY=          # 測試網專用部署帳號私鑰，絕對不要用主網錢包
BSC_TESTNET_RPC=https://data-seed-prebsc-1-s1.binance.org:8545
USDT_TESTNET=0x...    # BSC Testnet USDT 地址
VRF_COORDINATOR=0x... # Chainlink VRF Coordinator（BSC Testnet）
VRF_SUBSCRIPTION_ID=123
VRF_KEY_HASH=0x...

npx hardhat run scripts/deploy-testnet.ts --network bscTestnet
```

部署後：
1. 把地址填進 `addresses.json`。
2. 在 Chainlink VRF 訂閱管理頁把 `ChainlinkVRFAdapter` 加為 consumer。
3. 在 BscScan 驗證全部合約。
4. 跑冒煙測試：開局 → 抽卡 → 賣回 → 保留領 NFT，全程錄影存證。
5. 金庫注資：BuybackVault 須先存入 >= 該期全部卡回購總值，才可開賣。

## 多鏈部署檢查（每加一條鏈重跑）

合約部署 + 驗證 + 地址登記 · VRF 在該鏈可用 · 金庫注資 + 多簽 · Indexer 上線 · 該鏈錢包逐一實測 · 地區封鎖同樣生效 · 監控告警接上。
