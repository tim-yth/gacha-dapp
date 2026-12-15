# Voxa Bet · 上鏈存證（防竄改的公開時間戳）

每一組伺服器種子的承諾（指紋），和每一局結算後的紀錄，都會放進一棵 Merkle 樹，把樹根寫到 BNB Smart Chain 上的 `StarBoxAnchor` 合約。之後任何人拿著一筆紀錄和它的證明，都能確認這筆紀錄在上鏈當時就是這個樣子、之後沒有被改過。

程式：`shared/anchor.ts`（葉子、樹、證明，伺服器和瀏覽器共用）、`server/anchor/`（設定、鏈、排程工作、證明）、`contracts/anchor/StarBoxAnchor.sol`、`migrations/0005_anchor.sql`；測試：`test/anchor.test.ts`（假鏈）。

## 怎麼運作

1. 排程 Worker `gacha-dapp-money` 每 5 分鐘跑一次上鏈（第 2 分；儲值／提領另外每分鐘跑，各自的鎖，上鏈出錯不影響出款；為了省 D1 寫入，見 docs/money/README.md「D1 寫入量」）。
2. 每次都會追蹤「已送出、還沒確認」的那一批，直到確認（12 個區塊）。
3. 距離上一批至少 `ANCHOR_INTERVAL_MINUTES` 分鐘、而且有還沒上鏈的紀錄時，才開新的一批：取最舊的最多 1,000 筆（種子依建立時間、局依結算時間；同一毫秒種子在前，再依 id），算出樹根，用上鏈錢包簽好 `anchor(root, count, firstSeq)`。
4. 簽好的交易、順序號（nonce）和這批每一筆紀錄的葉子，**在同一個 D1 交易裡存好之後才送出**；送出失敗只會重送同一筆交易，不會重複上鏈。一次只會有一批在路上。
5. 同一筆紀錄只會在一批有效的批次裡（`anchor_items` 的 `UNIQUE (kind, ref)`）。交易失敗（reverted，或順序號已被別的交易用掉）時，這批標成 `failed`，紀錄放回去，下一批重新上鏈。
6. 很久沒上鏈（15 分鐘）會在 `anchors.reason` 註明，請人工確認。
7. `firstSeq`：批次依序編號，第一批從 0 開始，每批接著上一批（失敗的批次不算）。紀錄的全域序號＝`first_seq + idx`。

## 葉子的編碼（瀏覽器會照這個重算）

`abi.encode` 是 Solidity 的標準 ABI 編碼（`viem` 的 `encodeAbiParameters`）。

**種子承諾**

```
keccak256(abi.encode(string "seed", string seedId, bytes32 serverSeedHash, uint64 createdAt))
```

**結算的一局**

```
keccak256(abi.encode(
  string "round", string playId, string game, bytes32 serverSeedHash, string clientSeed, uint64 nonce,
  bytes32 keccak256(paramsJson), bytes32 keccak256(actionsJson),
  uint64 stakeCents, uint64 payoutCents, uint64 settledAt))
```

- `serverSeedHash`：伺服器種子的 sha256 指紋（64 個十六進位字元，不分大小寫）。
- `createdAt`、`settledAt`：Unix 毫秒。
- `paramsJson`、`actionsJson`：`GET /api/plays/:id` 回傳的 `play.params` 和 `actions` 再 `JSON.stringify` 一次的文字（UTF-8）；`keccak256` 對這段文字的位元組計算。伺服器上鏈時也是先解析資料庫的 JSON，再用同樣方式轉回文字。
- `stakeCents`、`payoutCents`：`play.stake`、`play.payout`（USDT）× 100 取整數。
- 對應 API 欄位：`playId`＝`play.id`、`game`＝`play.game`、`clientSeed`／`nonce`＝`play.fairness.clientSeed`／`play.fairness.nonce`；種子的 `seedId`、`createdAt` 在 `seedAnchor.seedId`、`seedAnchor.seedCreatedAt`。

## 樹和證明

- 父節點＝`keccak256(較小 ‖ 較大)`（兩個 32 位元組排序後相接，和 OpenZeppelin `MerkleProof` 相同）。
- 每層最後落單的節點直接升到上一層；只有一筆時，樹根就是那個葉子。
- 證明＝從葉子往上每層的兄弟節點（沒有兄弟的層不列）。驗證：把葉子依序和證明裡的每個值做上面的配對雜湊，最後要等於樹根。
- 鏈上確認：交易收據裡，合約地址發出的 `Anchored(bytes32 indexed root, uint32 count, uint64 firstSeq)` 事件，`topics[1]` 就是樹根。

`GET /api/plays/:id` 的 `anchor`（這一局）和 `seedAnchor`（這局用的種子）提供 `status`（`pending`／`done`）、`root`、`txHash`、`explorerUrl`、`contract`、`chainId`、`index`、`proof`、`leaf`、`anchoredAt`；還沒排進任何一批時是 `null`。`anchorIntervalMinutes` 是開啟時的批次間隔（關閉時 `null`）。

## 設定（`wrangler.toml` 與 `wrangler.money.toml` 要一致）

| 變數 | 說明 |
|---|---|
| `ANCHOR` | `on` 才開始上鏈 |
| `ANCHOR_CONTRACT` | `StarBoxAnchor` 合約地址 |
| `ANCHOR_CHAIN_ID` | 97＝BSC 測試網（預設）、56＝正式網 |
| `ANCHOR_INTERVAL_MINUTES` | 多久開一批（預設 10；小於 5 也是 5 分鐘一批）；排程每 5 分鐘跑，追蹤進行中的批次 |
| `CHAIN_RPC_URL` | 和 `CHAIN_ID` 同一條鏈時共用；否則用 publicnode 公開節點 |
| `ANCHOR_KEY` | **只放排程 Worker 的 secret**：`npx wrangler secret put ANCHOR_KEY -c wrangler.money.toml` |

## 測試網

- 合約 `0x1E01BCC84Fc8FA3E7D573dB86A661557e3f547D8`（`contracts/anchor/address.json`）。
- 上鏈錢包 `0x0bf66d84Ed8c384A1A7DFBAdE6f017eEED8F016A`，私鑰在 `~/.config/gacha-dapp/testnet-anchor.key`（權限 600）。它只做上鏈，和出款錢包分開，順序號不會互相卡住。
- 每批約 26,000 gas（測試網約 0.0000026 BNB）；錢包低於 0.0002 BNB 會暫停開新批並在 log 註明。
- 重新部署或換錢包：`SOLC_PATH=/tmp/solc-build/node_modules/solc node scripts/deploy-anchor.mjs [--redeploy]`（必要時先從營運錢包補到 0.02 測試 BNB）。

## 開啟步驟

1. `npx wrangler d1 migrations apply gacha-dapp-db --remote`（0005）。
2. `npx wrangler secret put ANCHOR_KEY -c wrangler.money.toml`（貼上鏈錢包私鑰；不要出現在對話或檔案裡）。
3. 兩個 toml 的 `ANCHOR = "on"`；`npx wrangler deploy -c wrangler.money.toml`，再 `npm run deploy`。
4. 驗證：玩一局，約 `ANCHOR_INTERVAL_MINUTES` 分鐘內局詳情顯示「已上鏈」，按「核對鏈上紀錄」顯示和鏈上一致（種子還沒公開也能核對，只用公開資料）；種子公開後「驗算這一局」也會一併核對；測試網瀏覽器查合約的 `Anchored` 事件。

開啟後，既有的種子和局也會從最舊的開始補上鏈，每批 1,000 筆。
