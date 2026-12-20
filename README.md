# Aevum Till — take stablecoin payments anywhere

Aevum Till is a hybrid **merchant + everyday payments** app on the
**QDay Aevum testnet**, built for **Aevum Builder Challenge #1**. One contract,
one app: merchants get payment links with QR checkout, and everyone gets P2P
sends, bill splits, and tips — all in the test stablecoin **tUSD8**, with
instant settlement and verifiable on-chain receipts.

> Testnet only. Every token here is a test token with no real value.

Public proof, including explorer source verification and a fresh wallet payment run from December 14, 2026, is recorded in [PROOF.md](PROOF.md).

## Features

**Merchant side**

- **Payment links** — amount + memo + optional expiry and use limit. Amount left
  empty means "pay any amount".
- **QR checkout** — every link gets a QR code and a shareable checkout page.
  Customers connect a wallet, approve exactly the payment amount, and pay.
- **Dashboard** — create links, copy/QR them, cancel them, and see their status
  and use counts.
- **Instant settlement** — link payments move payer → merchant in the same
  transaction. The contract never holds merchant funds.

**Everyday side**

- **Send** — tUSD8 to any address with a memo. The memo rides in an on-chain
  receipt event, so the story of the payment is never lost.
- **Bill splits** — set per-person shares and a deadline; each person pays their
  exact share; when fully funded, anyone can settle and the total goes to the
  payee. Missed the deadline? Everyone who paid can refund their share.
- **Tips** — tip anyone by address, or share a standing tip link (any amount, no
  expiry, unlimited uses).
- **Activity** — your payments, shares, and settlements, read from contract
  events. No account, no database.

## How it works

```
┌────────────────────────────┐      ┌──────────────────────────┐
│  Frontend (static SPA)     │      │  PayHub (one contract)   │
│  React + Vite + viem       │─────▶│  payment links           │
│  injected wallet, hash     │      │  memo payments           │
│  routing, client-side QR   │      │  bill splits + refunds   │
└────────────────────────────┘      │  receipt events          │
                                    └────────────┬─────────────┘
                                                 │ tUSD8 (ERC-20, 6 decimals,
                                                 │ already deployed by QDay)
                                                 ▼
                                    ┌──────────────────────────┐
                                    │  QDay Aevum testnet      │
                                    │  chain ID 44005          │
                                    └──────────────────────────┘
```

- **No custody for merchants.** `payLink` pulls tUSD8 from the payer and sends
  it straight to the merchant. The only funds the contract ever holds are
  bill-split shares, and those are always refundable.
- **Least-privilege approvals.** The frontend approves exactly the amount being
  paid — never unlimited allowances.
- **Receipts by default.** Every payment, share, settlement, and refund emits an
  event with the parties, amount, and memo. Activity is verifiable by anyone.

## Network

| | |
|---|---|
| Network | QDay Aevum testnet |
| Chain ID | **44005** |
| RPC | `https://rpc-test.qday.info` |
| Explorer | `https://explorer-test.qday.info` |
| Faucet | `https://faucet.qday.info/en` (tQDAY for gas) |
| Stablecoin | tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483` (6 decimals) |
| PayHub contract | `0xB1FDa2756c5A3B61DC9768b696cb631EC3e0632d` |

## Repository layout

```
contracts/   Foundry project: PayHub.sol, tests, deploy script
app/         Vite + React + TypeScript frontend (static build in app/dist)
DESIGN.md    Design note, incl. source-of-truth conflicts found during research
```

## Run it locally

Prerequisites: [Foundry](https://book.getfoundry.sh/) and Node.js 20+.

### 1. Contracts

```sh
cd contracts
forge build
forge test
AEVUM_FORK_TEST=true forge test --match-contract PayHubForkTest
```

### 2. Frontend (against the deployed contract)

```sh
cd app
npm install
VITE_HUB_ADDRESS=<deployed PayHub address> npm run dev
```

Without `VITE_HUB_ADDRESS` the app runs in "not deployed yet" mode: wallet
connection and balances work, hub actions show a clear notice.

### 3. Full local demo (no testnet, no keys)

```sh
# Terminal 1: local chain with Aevum's chain ID
anvil --chain-id 44005 --port 8545

# Terminal 2: deploy mock tUSD8 + PayHub with anvil's unlocked accounts
cd contracts
forge create --unlocked --broadcast \
  --from 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 \
  test/mocks/MockUSD8.sol:MockUSD8 --rpc-url http://127.0.0.1:8545
TUSD8_ADDRESS=<mock address> forge script script/Deploy.s.sol \
  --rpc-url http://127.0.0.1:8545 --broadcast --unlocked \
  --sender 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266

# End-to-end smoke test with the same ABI the frontend ships:
cd ../app
MOCK_USD8=<mock> PAYHUB=<hub> node scripts/smoke.mjs
```

To click through the UI against anvil, point a wallet at the local RPC and run
the frontend with `VITE_HUB_ADDRESS=<hub>` — the app's network config targets
chain 44005 either way.

## Deploy

The deploy script is ready; deployment uses a throwaway testnet-only deployer
key supplied at deploy time (never committed, never reused on mainnet):

```sh
cd contracts
forge script script/Deploy.s.sol --rpc-url https://rpc-test.qday.info \
  --broadcast --private-key "$PRIVATE_KEY"
```

Then rebuild the frontend with the deployed address and host the static bundle:

```sh
cd app
VITE_HUB_ADDRESS=<deployed PayHub address> npm run build
# serve app/dist/ on any static host
```

Verify the deployment on the explorer (contract verification follows the
explorer's standard flow; the build uses solc 0.8.24, optimizer on, 200 runs).

## Testing

- **32 unit tests** — links (create/pay/expire/cancel/limits), memo payments,
  splits (create/fund/settle/cancel/refund/deadline), access control, a 256-run
  fuzz test over split flows, and a hostile-token reentrancy test.
- **3 fork tests** — against live Aevum testnet state with the real tUSD8:
  token metadata, link payment end-to-end, memo payment end-to-end. Read-only;
  nothing is broadcast.
- **10-check smoke test** (`app/scripts/smoke.mjs`) — drives the deployed
  contracts through viem with the exact ABI the frontend ships: funding, link
  creation/payment/settlement, memo payment, split lifecycle, event emission,
  and a negative test (double-spend of a single-use link reverts).

## Security notes

- `ReentrancyGuard` on all payable functions; `SafeERC20` for token transfers.
- No owner, no pause, no fees, no upgradeability.
- Memos capped at 280 bytes; splits capped at 50 participants; duplicate
  participants and zero shares rejected.
- This is a hackathon entry for a testnet. It has not been audited. Do not use
  it with real funds.

## AI-tools disclosure

As the challenge rules require: this entry was built with AI assistance
(implementation, tests, and documentation drafted with the help of an AI coding
assistant, Muse, and reviewed by the entrant). The product design, contract
architecture, and all deployment/submission decisions are the entrant's.

## License

MIT — see [LICENSE](LICENSE).
