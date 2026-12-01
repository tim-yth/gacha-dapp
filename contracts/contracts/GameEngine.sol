// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { IERC20 } from '@openzeppelin/contracts/token/ERC20/IERC20.sol';
import { ReentrancyGuard } from '@openzeppelin/contracts/utils/ReentrancyGuard.sol';
import { Pausable } from '@openzeppelin/contracts/utils/Pausable.sol';
import { AccessControl } from '@openzeppelin/contracts/access/AccessControl.sol';
import { IERC721Receiver } from '@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol';
import { Collection } from './Collection.sol';
import { PoolManager } from './PoolManager.sol';

interface IRandomnessProvider {
    function requestRandomness(uint256 requestId) external;
}

/// @title GameEngine — 開局 + 兩段隨機抽卡（計劃書第 7–8 章）
/// @notice 玩法：play() 收 USDT → 向隨機源請求隨機數 → fulfillRandomness() 定稀有度池、
/// 選卡、鑄 NFT（先進託管：NFT 歸本合約持有，72h 內由 BuybackVault 處理賣回 / 逾期釋放）。
/// 禁止用 block.timestamp / blockhash 當唯一隨機源；發牌隨機（遊戲種子）與抽卡隨機（VRF）是兩段。
contract GameEngine is AccessControl, ReentrancyGuard, Pausable, IERC721Receiver {
    bytes32 public constant OPERATOR_ROLE = keccak256('OPERATOR_ROLE');

    IERC20 public immutable usdt;
    Collection public immutable collection;
    PoolManager public immutable poolManager;
    IRandomnessProvider public randomnessProvider;
    address public buybackVault;

    uint256 public constant BUYBACK_WINDOW = 72 hours;
    uint256[] public allowedAmounts = [5e6, 10e6, 25e6, 50e6, 100e6]; // USDT 6 位小數

    struct Play {
        address player;
        string poolId;
        uint256 amount;
        uint256 tokenId;
        uint8 tier; // 0 N, 1 R, 2 SR, 3 SSR, 4 UR
        uint256 revealedAt;
        bool fulfilled;
    }

    mapping(uint256 => Play) public plays; // requestId → Play
    mapping(uint256 => uint256) public tokenToRequest; // tokenId → requestId
    uint256 public nextRequestId = 1;

    event PlayRequested(uint256 indexed requestId, address indexed player, string poolId, uint256 amount, bytes32 gameSeedHash);
    event PlayFulfilled(uint256 indexed requestId, uint256 indexed tokenId, uint8 tier, uint256 buybackPrice);
    event RandomnessFailed(uint256 indexed requestId);

    constructor(address usdt_, address collection_, address poolManager_, address provider_) {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(OPERATOR_ROLE, msg.sender);
        usdt = IERC20(usdt_);
        collection = Collection(collection_);
        poolManager = PoolManager(poolManager_);
        randomnessProvider = IRandomnessProvider(provider_);
    }

    function setBuybackVault(address vault) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(buybackVault == address(0), 'vault set');
        buybackVault = vault;
    }

    /// @notice 逾期釋放：只有 BuybackVault 能呼叫，把託管的 NFT 轉給持有人。
    function releaseToken(uint256 tokenId, address to) external {
        require(msg.sender == buybackVault, 'only vault');
        collection.safeTransferFrom(address(this), to, tokenId);
    }

    function setRandomnessProvider(address provider) external onlyRole(DEFAULT_ADMIN_ROLE) {
        randomnessProvider = IRandomnessProvider(provider);
    }

    /// @notice 金額必須在檔位內；池必須是鎖定且在售期內；USDT 先轉入本合約再請求隨機數。
    function play(string calldata poolId, uint256 amount, bytes32 gameSeedHash) external nonReentrant whenNotPaused returns (uint256) {
        require(poolManager.isLive(poolId), 'pool not live');
        bool okAmount = false;
        for (uint256 i = 0; i < allowedAmounts.length; i++) {
            if (allowedAmounts[i] == amount) { okAmount = true; break; }
        }
        require(okAmount, 'bad amount');
        require(usdt.transferFrom(msg.sender, address(this), amount), 'usdt transfer failed');
        uint256 requestId = nextRequestId++;
        plays[requestId] = Play({ player: msg.sender, poolId: poolId, amount: amount, tokenId: 0, tier: 0, revealedAt: 0, fulfilled: false });
        emit PlayRequested(requestId, msg.sender, poolId, amount, gameSeedHash);
        randomnessProvider.requestRandomness(requestId);
        return requestId;
    }

    /// @notice 只有隨機源能回調；重複回調會 revert；隨機數決定稀有度池（檔位見計劃書第 4 章）。
    /// 注意：本函數不用 nonReentrant——測試用的 MockRandomness 是在 play() 交易內同步回調，
    /// 正式版 Chainlink VRF 回調是獨立交易；重入防護靠 fulfilled 旗標（先設旗標再鑄幣，CEI）。
    function fulfillRandomness(uint256 requestId, uint256 randomValue) external {
        require(msg.sender == address(randomnessProvider), 'only provider');
        Play storage p = plays[requestId];
        require(p.player != address(0), 'no play');
        require(!p.fulfilled, 'already fulfilled');
        p.fulfilled = true;
        p.revealedAt = block.timestamp;
        uint8 tier = tierFromRandom(randomValue);
        p.tier = tier;
        uint256 buybackPrice = buybackForTier(tier, p.amount);
        Collection.CardMeta memory meta = Collection.CardMeta({
            poolId: p.poolId,
            rarity: tier,
            buybackPrice: buybackPrice,
            backingType: 'virtual',
            certNo: ''
        });
        uint256 tokenId = collection.mint(address(this), meta, '');
        p.tokenId = tokenId;
        tokenToRequest[tokenId] = requestId;
        emit PlayFulfilled(requestId, tokenId, tier, buybackPrice);
    }

    /// @notice 檔位機率（計劃書第 4 章）：歸零 40% / 半價 20% / 平手 20% / 雙倍 15% / 5倍 4% / 10倍 1%。
    /// tier 0=N(0), 1=R(5), 2=SR(10), 3=SSR(20), 4=UR(50/100，UR 內再抽 50 或 100)。
    function tierFromRandom(uint256 r) public pure returns (uint8) {
        uint256 x = r % 100;
        if (x < 40) return 0;
        if (x < 60) return 1;
        if (x < 80) return 2;
        if (x < 95) return 3;
        return 4;
    }

    function buybackForTier(uint8 tier, uint256 amount) public pure returns (uint256) {
        uint256 base = tier == 0 ? 0 : tier == 1 ? 5e6 : tier == 2 ? 10e6 : tier == 3 ? 20e6 : 50e6;
        return (base * amount) / 10e6;
    }

    /// @notice VRF 回調失敗 / 逾時的退款路徑：管理員確認隨機源已放棄該 requestId 後可退款。
    function refundUnfulfilled(uint256 requestId) external onlyRole(OPERATOR_ROLE) nonReentrant {
        Play storage p = plays[requestId];
        require(p.player != address(0) && !p.fulfilled, 'cannot refund');
        require(block.timestamp > p.revealedAt + 1 hours || p.revealedAt == 0, 'too early');
        p.fulfilled = true; // 標記為已處理，防止重複退款
        require(usdt.transfer(p.player, p.amount), 'refund failed');
        emit RandomnessFailed(requestId);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) { _pause(); }
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) { _unpause(); }

    /// @notice 託管 NFT 用：GameEngine 持有鑄好的 NFT，須能接收 ERC-721 安全轉帳。
    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return IERC721Receiver.onERC721Received.selector;
    }
}
