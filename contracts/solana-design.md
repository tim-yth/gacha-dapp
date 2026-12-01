# Solana 版設計說明（Phase 3，獨立實作）

計劃書第 9 章：Solana 不是 EVM 合約的翻譯，是獨立實作。共用的是產品規則、後端 API 與美術資產，不是合約碼。

- Program：Anchor（Rust），對應 EVM 的 PoolManager / GameEngine / BuybackVault / Collection。
- NFT：Metaplex Token Metadata，metadata 含 backing_type / grade / cert_no / buyback_price / pool_id。
- 隨機數：Switchboard Randomness（VRF 對等物）。
- 錢包：Wallet Adapter（Phantom / Solflare）。
- 金庫：Squads 多簽；每條鏈的金庫獨立，餘額不跨鏈共用。
- 審計：Solana Program 必須獨立審計，不得沿用 EVM 審計報告宣稱已審計。
- 上架：Solana DApp Store / Solflare / Phantom DApp 提交，NFT 須符合 Metaplex 標準。

本目錄目前只有設計說明，Rust 實作在 Phase 3 另開專案。
