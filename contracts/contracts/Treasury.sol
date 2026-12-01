// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { IERC20 } from '@openzeppelin/contracts/token/ERC20/IERC20.sol';
import { AccessControl } from '@openzeppelin/contracts/access/AccessControl.sol';

/// @title Treasury — 收入分流金庫（計劃書第 10 章）
/// @notice 收入分流：回購準備 70% / 營運 20% / 風險儲備 10%（比例可改，但改動需多簽批准並公告，
/// 不溯及已開賣的期數）。owner 必須是多簽錢包（Gnosis Safe 3/5），禁止單一 EOA 當 owner 上主網。
contract Treasury is AccessControl {
    bytes32 public constant TREASURER_ROLE = keccak256('TREASURER_ROLE');

    IERC20 public immutable usdt;
    address public buybackVault;
    address public operations;
    address public reserve;

    uint256 public buybackShare = 70;
    uint256 public operationsShare = 20;
    uint256 public reserveShare = 10;

    event Split(uint256 buyback, uint256 operations, uint256 reserve);
    event SharesChanged(uint256 buyback, uint256 operations, uint256 reserve);

    constructor(address usdt_, address multisig) {
        _grantRole(DEFAULT_ADMIN_ROLE, multisig);
        _grantRole(TREASURER_ROLE, multisig);
        usdt = IERC20(usdt_);
    }

    function setDestinations(address vault_, address ops_, address reserve_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        buybackVault = vault_;
        operations = ops_;
        reserve = reserve_;
    }

    function setShares(uint256 b, uint256 o, uint256 r) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(b + o + r == 100, 'shares must sum 100');
        buybackShare = b;
        operationsShare = o;
        reserveShare = r;
        emit SharesChanged(b, o, r);
    }

    function split() external onlyRole(TREASURER_ROLE) {
        uint256 total = usdt.balanceOf(address(this));
        require(total > 0, 'empty');
        require(buybackVault != address(0) && operations != address(0) && reserve != address(0), 'destinations unset');
        uint256 b = (total * buybackShare) / 100;
        uint256 o = (total * operationsShare) / 100;
        uint256 r = total - b - o;
        require(usdt.transfer(buybackVault, b), 'buyback transfer failed');
        require(usdt.transfer(operations, o), 'ops transfer failed');
        require(usdt.transfer(reserve, r), 'reserve transfer failed');
        emit Split(b, o, r);
    }
}
