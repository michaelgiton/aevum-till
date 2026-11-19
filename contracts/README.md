# Contracts — PayHub

One contract, `src/PayHub.sol`, powers all of Aevum Till on QDay Aevum testnet
(chain ID 44005). It moves the already-deployed test stablecoin
**tUSD8** (`0x456569838f1d43009A91ebA4263147Afd7233483`, 6 decimals) — it never
deploys its own token.

## What it does

| Feature | Functions | Money flow |
|---|---|---|
| Payment links | `createLink`, `cancelLink`, `payLink` | Payer → merchant directly; the contract never holds merchant funds. Amount `0` means "any amount"; expiry `0` means none; max uses `0` means unlimited. |
| Memo payments | `pay` | Payer → recipient directly, with a receipt event carrying the memo. |
| Bill splits | `createSplit`, `payShare`, `settleSplit`, `cancelSplit`, `refundShare` | Shares are held only until the split is fully funded, then settle to the payee. If the deadline passes unfunded (or the organizer cancels), each payer can refund their own share. |

Reads: `getLink`, `getSplit`, `getSplitParticipants`, `getShare`, plus paginated
`merchantLinks` and `participantSplits` indexes and `linkCount` / `splitCount`.

Every state change emits an event (`LinkCreated`, `LinkPaid`, `PaymentSent`,
`SplitCreated`, `SharePaid`, `SplitSettled`, `SplitCancelled`, `ShareRefunded`,
…), so receipts and activity are readable straight from the chain.

## Safety properties

- `ReentrancyGuard` on all payable functions; `SafeERC20` for token moves.
- No owner, no pause, no fees, no upgradeability, no backdoors.
- Memos capped at 280 bytes; splits capped at 50 participants.
- Custom errors throughout; amounts are exact (fixed-amount links reject
  over/underpayment).

## Build, test, deploy

Requires [Foundry](https://book.getfoundry.sh/) (`forge`, `cast`, `anvil`).

```sh
forge build
forge test                                   # 32 unit tests + fuzz + reentrancy guard test
AEVUM_FORK_TEST=true forge test --match-contract PayHubForkTest   # 3 fork tests, real tUSD8, read-only
```

Deploy (deployer key supplied at deploy time, never committed):

```sh
forge script script/Deploy.s.sol --rpc-url https://rpc-test.qday.info \
  --broadcast --private-key "$PRIVATE_KEY"
```

Dry-run the deployment against live state first (no broadcast, no key):

```sh
forge script script/Deploy.s.sol --rpc-url https://rpc-test.qday.info
```

See the [root README](../README.md) for the full story, the local anvil demo,
and the AI-tools disclosure.
