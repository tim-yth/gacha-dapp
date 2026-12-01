// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { GameEngine } from './GameEngine.sol';

/// @title MockRandomness — 測試用隨機源（立即回調）
/// @notice 只用於 Hardhat 測試與本地演示。主網 / 測試網一律用 ChainlinkVRFAdapter。
contract MockRandomness {
    GameEngine public engine;
    uint256 public forcedRandom;
    bool public useForced;

    function setEngine(address engine_) external {
        engine = GameEngine(engine_);
    }

    /// @notice 測試用：強制下一次回調的隨機數（決定稀有度池：r%100：<40 N，40–59 R，60–79 SR，80–94 SSR，95–99 UR）。
    function setForcedRandom(uint256 v) external {
        forcedRandom = v;
        useForced = true;
    }

    function requestRandomness(uint256 requestId) external {
        uint256 randomValue = useForced
            ? forcedRandom
            : uint256(keccak256(abi.encodePacked(requestId, block.timestamp, block.prevrandao)));
        useForced = false;
        engine.fulfillRandomness(requestId, randomValue);
    }
}
