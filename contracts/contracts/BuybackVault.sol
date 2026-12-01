// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { IERC20 } from '@openzeppelin/contracts/token/ERC20/IERC20.sol';
import { ReentrancyGuard } from '@openzeppelin/contracts/utils/ReentrancyGuard.sol';
import { AccessControl } from '@openzeppelin/contracts/access/AccessControl.sol';
import { Collection } from './Collection.sol';
import { GameEngine } from './GameEngine.sol';

/// @title BuybackVault — 72 小時回購金庫（計劃書第 10 章）
/// @notice 賣回：72h 內，核對回購價、燒 NFT、轉 USDT（CEI 模式 + ReentrancyGuard）。
/// 逾期：任何人可呼叫 expireRelease，NFT 轉給持有人。金庫餘額不足時排隊（發事件，不直接拒絕）。
contract BuybackVault is AccessControl, ReentrancyGuard {
    IERC20 public immutable usdt;
    Collection public immutable collection;
    GameEngine public immutable gameEngine;

    uint256 public dailyCap = 100000e6; // 單日回購上限（USDT），可由管理員調整
    uint256 public soldToday;
    uint256 public dayStart;

    event SoldBack(uint256 indexed tokenId, address indexed player, uint256 price);
    event Released(uint256 indexed tokenId, address indexed player);
    event Queued(uint256 indexed tokenId, address indexed player, uint256 price);

    constructor(address usdt_, address collection_, address gameEngine_) {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        usdt = IERC20(usdt_);
        collection = Collection(collection_);
        gameEngine = GameEngine(gameEngine_);
        dayStart = block.timestamp / 1 days;
    }

    function setDailyCap(uint256 cap) external onlyRole(DEFAULT_ADMIN_ROLE) {
        dailyCap = cap;
    }

    function sellBack(uint256 tokenId) external nonReentrant {
        (address player, uint256 revealedAt, bool fulfilled) = _playOf(tokenId);
        require(fulfilled, 'not fulfilled');
        require(msg.sender == player, 'not owner');
        require(block.timestamp <= revealedAt + gameEngine.BUYBACK_WINDOW(), 'window closed');
        (, , uint256 price, , ) = collection.cardMeta(tokenId);
        require(price > 0, 'no buyback value');
        _rollDay();
        if (usdt.balanceOf(address(this)) < price || soldToday + price > dailyCap) {
            emit Queued(tokenId, player, price);
            return; // 排隊：不 revert，前端顯示排隊狀態
        }
        soldToday += price;
        collection.burn(tokenId);
        require(usdt.transfer(player, price), 'payout failed');
        emit SoldBack(tokenId, player, price);
    }

    function expireRelease(uint256 tokenId) external nonReentrant {
        (address player, uint256 revealedAt, bool fulfilled) = _playOf(tokenId);
        require(fulfilled, 'not fulfilled');
        require(block.timestamp > revealedAt + gameEngine.BUYBACK_WINDOW(), 'window open');
        // NFT 從 GameEngine 託管轉給持有人：需 GameEngine 授權本合約代轉（部署時設定）。
        gameEngineRelease(tokenId, player);
        emit Released(tokenId, player);
    }

    function gameEngineRelease(uint256 tokenId, address to) internal {
        // GameEngine 持有 NFT；只有 BuybackVault 能觸發 GameEngine.releaseToken()。
        GameEngine(address(gameEngine)).releaseToken(tokenId, to);
    }

    function _playOf(uint256 tokenId) internal view returns (address, uint256, bool) {
        uint256 requestId = gameEngine.tokenToRequest(tokenId);
        (address player, , , uint256 tokenId_, , uint256 revealedAt, bool fulfilled) = gameEngine.plays(requestId);
        require(tokenId_ == tokenId, 'bad token');
        return (player, revealedAt, fulfilled);
    }

    function _rollDay() internal {
        uint256 today = block.timestamp / 1 days;
        if (today != dayStart) { dayStart = today; soldToday = 0; }
    }

    /// @notice 金庫注資證明：任何人可查餘額；開賣前須存入 >= 該期全部卡回購總值。
    function reserve() external view returns (uint256) {
        return usdt.balanceOf(address(this));
    }
}
