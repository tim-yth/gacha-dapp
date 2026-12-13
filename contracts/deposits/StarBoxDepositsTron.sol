// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// 星匣 StarBox per-account deposit addresses — TRON (TVM) version of StarBoxDeposits.sol.
//
// Same contracts, two differences for the TVM:
//   - CREATE2 addresses are keccak256(0x41 ‖ deployer ‖ salt ‖ keccak256(init code)) (0xff on the
//     EVM), so addressOf uses 0x41 (shared/tron.ts tronDepositAddressFor computes the same);
//   - USDT on TRON returns false from transfer() even when it moved the money, so flush checks
//     that the balance really left instead of trusting the returned value.
// Compiled for evmVersion paris (no PUSH0 / MCOPY) so it runs on any current TVM.
//
// Every account has its own deposit address: the CREATE2 address of an EIP-1167 minimal proxy
// ("clone") of StarBoxDepositForwarder, deployed by StarBoxDepositFactory with
// salt = keccak256("starbox-deposit:" + accountId). The address is known before anything is
// deployed (shared/deposit-address.ts computes the same thing off chain), so players can send
// tokens to it right away; the tokens simply wait there.
//
// The sweeper wallet (the factory owner) later calls sweep(): the factory deploys the clone if
// it isn't there yet and tells it to move its whole balance of each token to `sweepTo` (the
// withdrawal wallet). Nothing else can move money out of a deposit address:
//   - a clone's flush functions only accept calls from the factory (immutable in the
//     implementation, so every clone shares it);
//   - the factory only flushes to `sweepTo`, and only for its owner;
//   - there is no selfdestruct, no upgrade, no arbitrary call.

/// @dev The ERC-20 view used here (transfer is called low-level, see flush).
interface IERC20Balance {
    function balanceOf(address owner) external view returns (uint256);
}

/// @title Deposit address logic (one implementation; each deposit address is a clone of it)
contract StarBoxDepositForwarder {
    /// @notice The only caller allowed to move money. Immutable values live in the code, so every
    /// clone (which runs this code with delegatecall) sees the same factory.
    address public immutable factory;

    error NotFactory();
    error TransferFailed();

    constructor(address factory_) {
        factory = factory_;
    }

    /// @notice Accepts TRX (someone may send it by mistake; the owner can sweep it with sweepNative).
    receive() external payable {}

    /// @notice Move this address's whole balance of `token` to `to`. Factory only.
    /// @return amount What was moved (0 = nothing there, nothing done).
    function flush(address token, address to) external returns (uint256 amount) {
        if (msg.sender != factory) revert NotFactory();
        amount = IERC20Balance(token).balanceOf(address(this));
        if (amount == 0) return 0;
        // USDT on TRON returns false even on success: judge by the balance, not the returned value.
        // A revert, no code at `token`, or money still here after the call fails.
        if (token.code.length == 0) revert TransferFailed();
        (bool ok, ) = token.call(abi.encodeWithSelector(0xa9059cbb, to, amount)); // transfer(address,uint256)
        if (!ok || IERC20Balance(token).balanceOf(address(this)) != 0) revert TransferFailed();
    }

    /// @notice Move this address's whole TRX balance to `to`. Factory only.
    function flushNative(address payable to) external returns (uint256 amount) {
        if (msg.sender != factory) revert NotFactory();
        amount = address(this).balance;
        if (amount == 0) return 0;
        (bool ok, ) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}

/// @title Deploys deposit addresses and sweeps them to the withdrawal wallet
contract StarBoxDepositFactory {
    /// @notice The sweeper wallet: the only address allowed to sweep or change settings.
    address public owner;
    /// @notice Where swept money goes (the withdrawal wallet).
    address public sweepTo;
    /// @notice The StarBoxDepositForwarder every deposit address is a clone of.
    address public immutable implementation;
    /// @notice keccak256 of the clone creation code (used in the CREATE2 address).
    bytes32 public immutable cloneCodeHash;

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event SweepToChanged(address indexed previousSweepTo, address indexed newSweepTo);
    event DepositAddressDeployed(bytes32 indexed salt, address indexed depositAddress);
    /// @param token The token moved, or address(0) for BNB.
    event Swept(bytes32 indexed salt, address indexed depositAddress, address indexed token, address to, uint256 amount);

    error NotOwner();
    error ZeroAddress();
    error DeployFailed();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address sweepTo_) {
        if (sweepTo_ == address(0)) revert ZeroAddress();
        owner = msg.sender;
        sweepTo = sweepTo_;
        address impl = address(new StarBoxDepositForwarder(address(this)));
        implementation = impl;
        cloneCodeHash = keccak256(_cloneCode(impl));
        emit OwnershipTransferred(address(0), msg.sender);
        emit SweepToChanged(address(0), sweepTo_);
    }

    // ---------- addresses ----------

    /// @notice The deposit address for `salt`, whether or not it has been deployed yet.
    function addressOf(bytes32 salt) public view returns (address) {
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0x41), address(this), salt, cloneCodeHash)))));
    }

    /// @dev EIP-1167 minimal proxy creation code (same bytes as OpenZeppelin Clones and
    /// shared/deposit-address.ts cloneInitCode): 10-byte constructor, then runtime code that
    /// delegatecalls everything to `impl`.
    function _cloneCode(address impl) private pure returns (bytes memory) {
        return abi.encodePacked(hex"3d602d80600a3d3981f3363d3d373d3d3d363d73", impl, hex"5af43d82803e903d91602b57fd5bf3");
    }

    /// @dev The deposit address for `salt`, deployed now if it has no code yet.
    function _deployed(bytes32 salt) private returns (address payable a) {
        a = payable(addressOf(salt));
        if (a.code.length != 0) return a;
        bytes memory code = _cloneCode(implementation);
        address created;
        assembly ("memory-safe") {
            created := create2(0, add(code, 0x20), mload(code), salt)
        }
        if (created != a) revert DeployFailed();
        emit DepositAddressDeployed(salt, a);
    }

    // ---------- sweeping (owner only) ----------

    /// @notice For each salt, move the deposit address's whole balance of each token to sweepTo.
    /// A deposit address is deployed only when it holds one of the tokens; zero balances are skipped.
    function sweep(bytes32[] calldata salts, address[] calldata tokens) external onlyOwner {
        address to = sweepTo;
        for (uint256 i = 0; i < salts.length; ++i) {
            address payable d = payable(addressOf(salts[i]));
            for (uint256 j = 0; j < tokens.length; ++j) {
                if (IERC20Balance(tokens[j]).balanceOf(d) == 0) continue;
                d = _deployed(salts[i]);
                uint256 amount = StarBoxDepositForwarder(d).flush(tokens[j], to);
                emit Swept(salts[i], d, tokens[j], to, amount);
            }
        }
    }

    /// @notice For each salt, move the deposit address's whole TRX balance to sweepTo.
    function sweepNative(bytes32[] calldata salts) external onlyOwner {
        address payable to = payable(sweepTo);
        for (uint256 i = 0; i < salts.length; ++i) {
            address payable d = payable(addressOf(salts[i]));
            if (d.balance == 0) continue;
            d = _deployed(salts[i]);
            uint256 amount = StarBoxDepositForwarder(d).flushNative(to);
            emit Swept(salts[i], d, address(0), to, amount);
        }
    }

    // ---------- settings (owner only) ----------

    function setSweepTo(address newSweepTo) external onlyOwner {
        if (newSweepTo == address(0)) revert ZeroAddress();
        emit SweepToChanged(sweepTo, newSweepTo);
        sweepTo = newSweepTo;
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }
}
