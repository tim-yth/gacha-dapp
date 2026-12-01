// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { ERC721 } from '@openzeppelin/contracts/token/ERC721/ERC721.sol';
import { AccessControl } from '@openzeppelin/contracts/access/AccessControl.sol';

/// @title Collection — 收藏卡 NFT（ERC-721）
/// @notice 一張卡一個 NFT；metadata 含 backing_type / grade / cert_no / buyback_price / pool_id。
/// 回購價寫在鏈上，鎖池後由 PoolManager 保證不可改。
contract Collection is ERC721, AccessControl {
    bytes32 public constant MINTER_ROLE = keccak256('MINTER_ROLE');
    bytes32 public constant BURNER_ROLE = keccak256('BURNER_ROLE');

    struct CardMeta {
        string poolId;
        uint8 rarity; // 0 N, 1 R, 2 SR, 3 SSR, 4 UR
        uint256 buybackPrice; // USDT（6 位小數），鎖池時寫入
        string backingType; // "virtual" | "physical"
        string certNo;
    }

    mapping(uint256 => CardMeta) public cardMeta;
    mapping(uint256 => string) private _tokenURIs;
    uint256 public nextTokenId = 1;

    event CardMinted(uint256 indexed tokenId, address indexed to, string poolId, uint256 buybackPrice);
    event CardBurned(uint256 indexed tokenId);

    constructor() ERC721('StarBox Card', 'SBOX') {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    function mint(address to, CardMeta calldata meta, string calldata tokenURI_) external onlyRole(MINTER_ROLE) returns (uint256) {
        uint256 tokenId = nextTokenId++;
        cardMeta[tokenId] = meta;
        _tokenURIs[tokenId] = tokenURI_;
        _safeMint(to, tokenId);
        emit CardMinted(tokenId, to, meta.poolId, meta.buybackPrice);
        return tokenId;
    }

    function burn(uint256 tokenId) external onlyRole(BURNER_ROLE) {
        _burn(tokenId);
        delete cardMeta[tokenId];
        delete _tokenURIs[tokenId];
        emit CardBurned(tokenId);
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        return _tokenURIs[tokenId];
    }

    function supportsInterface(bytes4 interfaceId) public view override(ERC721, AccessControl) returns (bool) {
        return super.supportsInterface(interfaceId);
    }
}
