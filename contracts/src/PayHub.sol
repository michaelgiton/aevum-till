// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title PayHub — payment links, memo payments, and bill splits in tUSD8
/// @notice One contract for the OpenTill hybrid product on QDay Aevum testnet.
///  Merchant payments settle instantly and directly (payer -> merchant); the
///  contract never holds merchant funds. Bill-split shares are the only funds
///  ever held, and they are always refundable. No owner, no pause, no fees,
///  no upgradeability, no backdoors.
contract PayHub is ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice The tUSD8 stablecoin (ERC-20, 6 decimals), already deployed.
    IERC20 public immutable token;

    /// @notice Maximum memo length in bytes, to bound storage griefing.
    uint256 public constant MAX_MEMO_LENGTH = 280;
    /// @notice Maximum participants in one bill split, to bound loop gas.
    uint256 public constant MAX_SPLIT_PARTICIPANTS = 50;

    struct Link {
        address merchant;
        uint256 amount; // 0 = payer chooses any amount (tip jar / flexible)
        string memo;
        uint64 expiry; // 0 = never expires
        uint256 maxUses; // 0 = unlimited uses
        uint256 uses;
        bool cancelled;
    }

    struct Split {
        address organizer;
        address payee;
        string memo;
        uint64 deadline;
        uint256 total;
        uint256 funded;
        bool settled;
        bool cancelled;
    }

    Link[] private _links;
    mapping(address => uint256[]) private _merchantLinks;

    Split[] private _splits;
    mapping(uint256 => address[]) private _splitParticipants;
    mapping(uint256 => mapping(address => uint256)) private _shareOf;
    mapping(uint256 => mapping(address => bool)) private _sharePaid;
    mapping(uint256 => mapping(address => bool)) private _shareRefunded;
    mapping(address => uint256[]) private _participantSplits;

    event LinkCreated(
        uint256 indexed linkId, address indexed merchant, uint256 amount, string memo, uint64 expiry, uint256 maxUses
    );
    event LinkCancelled(uint256 indexed linkId, address indexed merchant);
    event LinkPaid(
        uint256 indexed linkId, address indexed payer, address indexed merchant, uint256 amount, string memo
    );
    event PaymentSent(address indexed from, address indexed to, uint256 amount, string memo);
    event SplitCreated(
        uint256 indexed splitId, address indexed organizer, address indexed payee, uint256 total, uint64 deadline, string memo
    );
    event SharePaid(uint256 indexed splitId, address indexed participant, uint256 amount);
    event SplitSettled(uint256 indexed splitId, address indexed payee, uint256 total);
    event SplitCancelled(uint256 indexed splitId, address indexed organizer);
    event ShareRefunded(uint256 indexed splitId, address indexed participant, uint256 amount);

    error ZeroAddress();
    error ZeroAmount();
    error MemoTooLong();
    error InvalidExpiry();
    error LinkNotFound();
    error LinkExpired();
    error LinkCancelledError();
    error LinkFullyUsed();
    error AmountMismatch();
    error NotMerchant();
    error InvalidSplit();
    error SplitNotFound();
    error NotParticipant();
    error ShareAlreadyPaid();
    error SplitDeadlinePassed();
    error SplitNotFunded();
    error SplitAlreadySettled();
    error SplitCancelledError();
    error NotOrganizer();
    error NothingToRefund();

    constructor(address token_) {
        if (token_ == address(0)) revert ZeroAddress();
        token = IERC20(token_);
    }

    // ---------------------------------------------------------------- links

    /// @notice Create a merchant payment link. `amount == 0` means the payer
    ///  chooses any amount. `expiry == 0` means no expiry. `maxUses == 0`
    ///  means unlimited uses.
    function createLink(uint256 amount, string calldata memo, uint64 expiry, uint256 maxUses)
        external
        returns (uint256 linkId)
    {
        if (bytes(memo).length > MAX_MEMO_LENGTH) revert MemoTooLong();
        if (expiry != 0 && expiry <= block.timestamp) revert InvalidExpiry();
        linkId = _links.length;
        _links.push(Link({
            merchant: msg.sender,
            amount: amount,
            memo: memo,
            expiry: expiry,
            maxUses: maxUses,
            uses: 0,
            cancelled: false
        }));
        _merchantLinks[msg.sender].push(linkId);
        emit LinkCreated(linkId, msg.sender, amount, memo, expiry, maxUses);
    }

    /// @notice Void a link. The merchant can cancel any time before the link
    ///  is fully used; past payments are unaffected.
    function cancelLink(uint256 linkId) external {
        Link storage link = _getLink(linkId);
        if (msg.sender != link.merchant) revert NotMerchant();
        if (link.cancelled) revert LinkCancelledError();
        if (link.maxUses != 0 && link.uses >= link.maxUses) revert LinkFullyUsed();
        link.cancelled = true;
        emit LinkCancelled(linkId, msg.sender);
    }

    /// @notice Pay a link. Funds move payer -> merchant in the same call.
    ///  For fixed-amount links `amount` must match exactly; for flexible
    ///  links any positive amount is accepted.
    function payLink(uint256 linkId, uint256 amount) external nonReentrant {
        Link storage link = _getLink(linkId);
        if (link.cancelled) revert LinkCancelledError();
        if (link.expiry != 0 && block.timestamp > link.expiry) revert LinkExpired();
        if (link.maxUses != 0 && link.uses >= link.maxUses) revert LinkFullyUsed();
        if (link.amount != 0) {
            if (amount != link.amount) revert AmountMismatch();
        } else {
            if (amount == 0) revert ZeroAmount();
        }
        link.uses += 1;
        token.safeTransferFrom(msg.sender, link.merchant, amount);
        emit LinkPaid(linkId, msg.sender, link.merchant, amount, link.memo);
    }

    // --------------------------------------------------------- memo payments

    /// @notice Send tUSD8 to any address with an on-chain memo (a plain
    ///  ERC-20 transfer carries no memo, so this gives everyday payments and
    ///  tips a verifiable receipt event).
    function pay(address to, uint256 amount, string calldata memo) external nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (bytes(memo).length > MAX_MEMO_LENGTH) revert MemoTooLong();
        token.safeTransferFrom(msg.sender, to, amount);
        emit PaymentSent(msg.sender, to, amount, memo);
    }

    // ---------------------------------------------------------------- splits

    /// @notice Create a bill split. Each participant later pays exactly their
    ///  share via `payShare`. When fully funded, anyone may call
    ///  `settleSplit` to release the total to the payee.
    function createSplit(
        address payee,
        address[] calldata participants,
        uint256[] calldata amounts,
        string calldata memo,
        uint64 deadline
    ) external returns (uint256 splitId) {
        if (payee == address(0)) revert ZeroAddress();
        if (participants.length < 2 || participants.length > MAX_SPLIT_PARTICIPANTS) revert InvalidSplit();
        if (participants.length != amounts.length) revert InvalidSplit();
        if (deadline <= block.timestamp) revert InvalidExpiry();
        if (bytes(memo).length > MAX_MEMO_LENGTH) revert MemoTooLong();

        uint256 total;
        for (uint256 i; i < participants.length; ++i) {
            if (participants[i] == address(0) || amounts[i] == 0) revert InvalidSplit();
            for (uint256 j; j < i; ++j) {
                if (participants[j] == participants[i]) revert InvalidSplit();
            }
            total += amounts[i];
        }

        splitId = _splits.length;
        _splits.push(Split({
            organizer: msg.sender,
            payee: payee,
            memo: memo,
            deadline: deadline,
            total: total,
            funded: 0,
            settled: false,
            cancelled: false
        }));
        for (uint256 i; i < participants.length; ++i) {
            _splitParticipants[splitId].push(participants[i]);
            _shareOf[splitId][participants[i]] = amounts[i];
            _participantSplits[participants[i]].push(splitId);
        }
        emit SplitCreated(splitId, msg.sender, payee, total, deadline, memo);
    }

    /// @notice Pay your exact share of a split. One payment per participant.
    function payShare(uint256 splitId) external nonReentrant {
        Split storage split = _getSplit(splitId);
        if (split.settled) revert SplitAlreadySettled();
        if (split.cancelled) revert SplitCancelledError();
        if (block.timestamp > split.deadline) revert SplitDeadlinePassed();
        uint256 share = _shareOf[splitId][msg.sender];
        if (share == 0) revert NotParticipant();
        if (_sharePaid[splitId][msg.sender]) revert ShareAlreadyPaid();
        _sharePaid[splitId][msg.sender] = true;
        split.funded += share;
        token.safeTransferFrom(msg.sender, address(this), share);
        emit SharePaid(splitId, msg.sender, share);
    }

    /// @notice Release a fully funded split to the payee. Callable by anyone.
    ///  Works after the deadline too: once fully funded, the money belongs
    ///  to the payee.
    function settleSplit(uint256 splitId) external nonReentrant {
        Split storage split = _getSplit(splitId);
        if (split.settled) revert SplitAlreadySettled();
        if (split.cancelled) revert SplitCancelledError();
        if (split.funded != split.total) revert SplitNotFunded();
        split.settled = true;
        token.safeTransfer(split.payee, split.total);
        emit SplitSettled(splitId, split.payee, split.total);
    }

    /// @notice Cancel a split before settlement. Paid shares become
    ///  refundable via `refundShare`.
    function cancelSplit(uint256 splitId) external {
        Split storage split = _getSplit(splitId);
        if (msg.sender != split.organizer) revert NotOrganizer();
        if (split.settled) revert SplitAlreadySettled();
        if (split.cancelled) revert SplitCancelledError();
        split.cancelled = true;
        emit SplitCancelled(splitId, msg.sender);
    }

    /// @notice Reclaim a paid share when the split was cancelled, or when the
    ///  deadline passed without settlement.
    function refundShare(uint256 splitId) external nonReentrant {
        Split storage split = _getSplit(splitId);
        if (split.settled) revert SplitAlreadySettled();
        if (!_sharePaid[splitId][msg.sender]) revert NothingToRefund();
        if (_shareRefunded[splitId][msg.sender]) revert NothingToRefund();
        if (!split.cancelled && block.timestamp <= split.deadline) revert SplitDeadlinePassed();
        uint256 share = _shareOf[splitId][msg.sender];
        _shareRefunded[splitId][msg.sender] = true;
        split.funded -= share;
        token.safeTransfer(msg.sender, share);
        emit ShareRefunded(splitId, msg.sender, share);
    }

    // ----------------------------------------------------------------- views

    function linkCount() external view returns (uint256) {
        return _links.length;
    }

    function splitCount() external view returns (uint256) {
        return _splits.length;
    }

    function getLink(uint256 linkId) external view returns (Link memory) {
        return _getLink(linkId);
    }

    function getSplit(uint256 splitId) external view returns (Split memory) {
        return _getSplit(splitId);
    }

    function getSplitParticipants(uint256 splitId) external view returns (address[] memory) {
        if (splitId >= _splits.length) revert SplitNotFound();
        return _splitParticipants[splitId];
    }

    /// @return share the participant's share (0 if not a participant)
    /// @return paid whether the share was paid
    /// @return refunded whether the share was refunded
    function getShare(uint256 splitId, address participant)
        external
        view
        returns (uint256 share, bool paid, bool refunded)
    {
        if (splitId >= _splits.length) revert SplitNotFound();
        return (_shareOf[splitId][participant], _sharePaid[splitId][participant], _shareRefunded[splitId][participant]);
    }

    /// @notice Paginated link ids created by a merchant (newest last).
    function merchantLinks(address merchant, uint256 offset, uint256 limit)
        external
        view
        returns (uint256[] memory)
    {
        return _paginate(_merchantLinks[merchant], offset, limit);
    }

    /// @notice Paginated split ids a participant belongs to.
    function participantSplits(address participant, uint256 offset, uint256 limit)
        external
        view
        returns (uint256[] memory)
    {
        return _paginate(_participantSplits[participant], offset, limit);
    }

    // -------------------------------------------------------------- internal

    function _getLink(uint256 linkId) private view returns (Link storage) {
        if (linkId >= _links.length) revert LinkNotFound();
        return _links[linkId];
    }

    function _getSplit(uint256 splitId) private view returns (Split storage) {
        if (splitId >= _splits.length) revert SplitNotFound();
        return _splits[splitId];
    }

    function _paginate(uint256[] storage ids, uint256 offset, uint256 limit)
        private
        view
        returns (uint256[] memory page)
    {
        uint256 total = ids.length;
        if (offset >= total || limit == 0) return new uint256[](0);
        uint256 end = offset + limit;
        if (end > total) end = total;
        page = new uint256[](end - offset);
        for (uint256 i = offset; i < end; ++i) {
            page[i - offset] = ids[i];
        }
    }
}
