// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { GameEngine } from './GameEngine.sol';

/// @title ChainlinkVRFAdapter — Chainlink VRF v2.5 適配器（計劃書第 7 章）
/// @notice 不依賴 @chainlink/contracts 套件（該套件帶 GitHub git 依賴，本環境無法安裝），
/// 直接按 VRF v2.5 的 ABI 寫最小介面：requestRandomWords + rawFulfillRandomWords。
/// 欄位佈局與 Chainlink 的 VRFV2PlusClient.RandomWordsRequest 一致，部署前請對照官方文件覆核。
/// BSC Testnet：先在 Chainlink 訂閱管理頁建立 VRF 訂閱、儲值 LINK、把本合約加為 consumer。
interface IVRFCoordinatorV2Plus {
    struct RandomWordsRequest {
        bytes32 keyHash;
        uint256 subId;
        uint16 requestConfirmations;
        uint32 callbackGasLimit;
        uint32 numWords;
        bytes extraArgs;
    }

    function requestRandomWords(RandomWordsRequest calldata req) external returns (uint256 requestId);
}

contract ChainlinkVRFAdapter {
    bytes4 internal constant EXTRA_ARGS_V1_TAG = bytes4(keccak256('VRF ExtraArgsV1'));

    address public immutable coordinator;
    GameEngine public immutable engine;
    uint256 public immutable subscriptionId;
    bytes32 public immutable keyHash;
    uint32 public constant CALLBACK_GAS_LIMIT = 300000;
    uint16 public constant REQUEST_CONFIRMATIONS = 3;

    mapping(uint256 => uint256) public vrfToRequest; // VRF requestId → GameEngine requestId

    event VRFRequested(uint256 indexed vrfRequestId, uint256 indexed requestId);

    constructor(address coordinator_, uint256 subId, bytes32 keyHash_, address engine_) {
        coordinator = coordinator_;
        subscriptionId = subId;
        keyHash = keyHash_;
        engine = GameEngine(engine_);
    }

    function _extraArgsV1() internal pure returns (bytes memory) {
        return abi.encodeWithSelector(EXTRA_ARGS_V1_TAG, false); // nativePayment = false（用 LINK 付費）
    }

    function requestRandomness(uint256 requestId) external {
        require(msg.sender == address(engine), 'only engine');
        uint256 vrfRequestId = IVRFCoordinatorV2Plus(coordinator).requestRandomWords(
            IVRFCoordinatorV2Plus.RandomWordsRequest({
                keyHash: keyHash,
                subId: subscriptionId,
                requestConfirmations: REQUEST_CONFIRMATIONS,
                callbackGasLimit: CALLBACK_GAS_LIMIT,
                numWords: 1,
                extraArgs: _extraArgsV1()
            })
        );
        vrfToRequest[vrfRequestId] = requestId;
        emit VRFRequested(vrfRequestId, requestId);
    }

    /// @notice 由 VRF Coordinator 回調；只有 coordinator 能呼叫。
    function rawFulfillRandomWords(uint256 vrfRequestId, uint256[] calldata randomWords) external {
        require(msg.sender == coordinator, 'only coordinator');
        uint256 requestId = vrfToRequest[vrfRequestId];
        require(requestId != 0, 'unknown vrf request');
        engine.fulfillRandomness(requestId, randomWords[0]);
    }
}
