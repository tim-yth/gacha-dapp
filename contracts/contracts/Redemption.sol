// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { AccessControl } from '@openzeppelin/contracts/access/AccessControl.sol';
import { Collection } from './Collection.sol';

/// @title Redemption — 實體兌換（計劃書第 10–11 章）
/// @notice 保留 NFT 後申請：燒毀 / 鎖定 NFT、產生兌換單號，防一卡兩兌。
/// 物流（揀貨、面單、追蹤號）走鏈下後台，本合約只保證「一張 NFT 只能兌換一次」。
contract Redemption is AccessControl {
    bytes32 public constant OPERATOR_ROLE = keccak256('OPERATOR_ROLE');

    Collection public immutable collection;

    struct Order {
        address user;
        uint256 tokenId;
        string shippingRef;
        bool fulfilled;
    }

    mapping(uint256 => Order) public orders; // redemptionId → Order
    mapping(uint256 => bool) public redeemed; // tokenId → 已兌換
    uint256 public nextRedemptionId = 1;

    event Redeemed(uint256 indexed redemptionId, address indexed user, uint256 indexed tokenId, string shippingRef);
    event Shipped(uint256 indexed redemptionId, string trackingNo);

    constructor(address collection_) {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(OPERATOR_ROLE, msg.sender);
        collection = Collection(collection_);
    }

    /// @notice 兌換者必須是 NFT 持有人；兌換即燒毀 NFT，防一卡兩兌。
    function redeem(uint256 tokenId, string calldata shippingRef) external returns (uint256) {
        require(collection.ownerOf(tokenId) == msg.sender, 'not owner');
        require(!redeemed[tokenId], 'already redeemed');
        redeemed[tokenId] = true;
        uint256 id = nextRedemptionId++;
        orders[id] = Order({ user: msg.sender, tokenId: tokenId, shippingRef: shippingRef, fulfilled: false });
        collection.burn(tokenId);
        emit Redeemed(id, msg.sender, tokenId, shippingRef);
        return id;
    }

    function markShipped(uint256 redemptionId, string calldata trackingNo) external onlyRole(OPERATOR_ROLE) {
        require(orders[redemptionId].user != address(0), 'no order');
        orders[redemptionId].fulfilled = true;
        emit Shipped(redemptionId, trackingNo);
    }
}
