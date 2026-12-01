# 合約（Solidity + Hardhat）

計劃書第 7–8、10 章。BSC Testnet 首發；EVM 各鏈同源部署。

## 模組

| 合約 | 職責 |
| --- | --- |
| Collection.sol | ERC-721 收藏卡；mint / burn；metadata 含回購價 |
| PoolManager.sol | 建池 / 鎖池（鎖後 immutable）/ 暫停 |
| GameEngine.sol | play 收 USDT → 隨機源回調 → 定池選卡鑄 NFT（託管） |
| ChainlinkVRFAdapter.sol | Chainlink VRF v2.5 適配器 |
| MockRandomness.sol | 測試用隨機源（立即回調），主網禁用 |
| BuybackVault.sol | 72h 賣回（燒 NFT 轉 USDT）、逾期釋放、單日上限排隊 |
| Treasury.sol | 收入分流 70/20/10，多簽持有 |
| Redemption.sol | 實體兌換：燒 NFT、單號、防一卡兩兌 |

## 指令

```bash
npm install
npx hardhat compile
npx hardhat test
npx hardhat run scripts/deploy-testnet.ts --network bscTestnet
```

部署細節見 DEPLOY.md；主網檢查清單見 AUDIT-CHECKLIST.md。
