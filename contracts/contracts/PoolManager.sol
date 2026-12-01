// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { AccessControl } from '@openzeppelin/contracts/access/AccessControl.sol';
import { Pausable } from '@openzeppelin/contracts/utils/Pausable.sol';

/// @title PoolManager — 卡池鎖定（計劃書第 7–8 章）
/// @notice createPool 寫入 Merkle Root、包價、起訖；lockPool 後參數 immutable，
/// 任何改卡 / 改價的呼叫都會 revert。暫停權在 Pauser 角色，升級權在多簽 + Timelock（部署設定）。
contract PoolManager is AccessControl, Pausable {
    bytes32 public constant OPERATOR_ROLE = keccak256('OPERATOR_ROLE');
    bytes32 public constant PAUSER_ROLE = keccak256('PAUSER_ROLE');

    struct Pool {
        bytes32 merkleRoot;
        uint256 packPrice; // USDT（6 位小數）
        uint256 startsAt;
        uint256 endsAt;
        bool locked;
        bool exists;
    }

    mapping(string => Pool) public pools;

    event PoolCreated(string indexed poolId, bytes32 merkleRoot, uint256 packPrice);
    event PoolLocked(string indexed poolId, bytes32 merkleRoot);
    event PoolPaused(string indexed poolId);

    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(OPERATOR_ROLE, msg.sender);
        _grantRole(PAUSER_ROLE, msg.sender);
    }

    function createPool(string calldata poolId, bytes32 merkleRoot, uint256 packPrice, uint256 startsAt, uint256 endsAt)
        external
        onlyRole(OPERATOR_ROLE)
    {
        require(!pools[poolId].exists, 'pool exists');
        require(endsAt > startsAt, 'bad window');
        require(packPrice > 0, 'bad price');
        pools[poolId] = Pool({ merkleRoot: merkleRoot, packPrice: packPrice, startsAt: startsAt, endsAt: endsAt, locked: false, exists: true });
        emit PoolCreated(poolId, merkleRoot, packPrice);
    }

    /// @notice 鎖池後唯讀：之後任何改 merkleRoot / packPrice 的嘗試都會失敗（本合約根本沒有 setter）。
    function lockPool(string calldata poolId) external onlyRole(OPERATOR_ROLE) {
        Pool storage p = pools[poolId];
        require(p.exists, 'no pool');
        require(!p.locked, 'already locked');
        p.locked = true;
        emit PoolLocked(poolId, p.merkleRoot);
    }

    function pausePool(string calldata poolId) external onlyRole(PAUSER_ROLE) {
        require(pools[poolId].exists, 'no pool');
        _pause();
        emit PoolPaused(poolId);
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    function isLive(string calldata poolId) external view returns (bool) {
        Pool storage p = pools[poolId];
        return p.exists && p.locked && !paused() && block.timestamp >= p.startsAt && block.timestamp <= p.endsAt;
    }
}
