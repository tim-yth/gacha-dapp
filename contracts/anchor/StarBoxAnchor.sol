// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title StarBox anchor
/// @notice Public, tamper-evident timestamps for 星匣 StarBox records. Every few minutes the
/// server puts its newest seed commitments and settled rounds in a Merkle tree and writes the
/// root here. Anyone holding a record and its proof can check that the record existed, unchanged,
/// when this event was emitted (leaf encoding: docs/anchor/README.md).
/// @dev The contract stores nothing: the event log is the record. Proofs use sorted-pair
/// keccak256 hashing (OpenZeppelin MerkleProof).
contract StarBoxAnchor {
    /// @notice The only address allowed to anchor (the dedicated anchor wallet).
    address public owner;

    /// @param root Merkle root of the batch.
    /// @param count Records in the batch.
    /// @param firstSeq Sequence number of the first record (batches are numbered back to back).
    event Anchored(bytes32 indexed root, uint32 count, uint64 firstSeq);
    event OwnerChanged(address indexed previousOwner, address indexed newOwner);

    error NotOwner();
    error EmptyBatch();
    error ZeroAddress();

    constructor() {
        owner = msg.sender;
        emit OwnerChanged(address(0), msg.sender);
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    /// @notice Publish one batch.
    function anchor(bytes32 root, uint32 count, uint64 firstSeq) external onlyOwner {
        if (count == 0) revert EmptyBatch();
        emit Anchored(root, count, firstSeq);
    }

    /// @notice Hand anchoring to a new wallet (e.g. after rotating its key).
    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnerChanged(owner, newOwner);
        owner = newOwner;
    }
}
