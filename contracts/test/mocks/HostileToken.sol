// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

interface IPayLink {
    function payLink(uint256 linkId, uint256 amount) external;
}

/// @notice Hostile ERC-20 that tries to re-enter the hub from transferFrom.
///  Used to prove PayHub's ReentrancyGuard holds: the re-entrant call must
///  revert, the outer call must complete exactly once.
contract HostileToken is ERC20 {
    address public hub;
    uint256 public linkId;
    uint256 public attackAmount;
    bool public attacking;

    constructor() ERC20("HOSTILE", "HOSTILE") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function arm(address hub_, uint256 linkId_, uint256 attackAmount_) external {
        hub = hub_;
        linkId = linkId_;
        attackAmount = attackAmount_;
        attacking = true;
    }

    function transferFrom(address from, address to, uint256 amount) public override returns (bool) {
        if (attacking) {
            attacking = false; // only attempt re-entry once
            try IPayLink(hub).payLink(linkId, attackAmount) {
                // If this ever succeeds, the guard failed; the test asserts
                // balances/uses, which would then be wrong.
            } catch {
                // Expected: ReentrancyGuard reverts the nested call.
            }
        }
        return super.transferFrom(from, to, amount);
    }
}
