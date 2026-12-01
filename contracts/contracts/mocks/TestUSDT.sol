// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { ERC20 } from '@openzeppelin/contracts/token/ERC20/ERC20.sol';

/// @title TestUSDT — 測試用 USDT（6 位小數），只用於 Hardhat 測試與本地演示。
contract TestUSDT is ERC20 {
    constructor() ERC20('Test USDT', 'tUSDT') {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
