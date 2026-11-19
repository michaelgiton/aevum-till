# Design note — Aevum Builder Challenge #1 entry (hybrid merchant + everyday payments)

Working product name: **Aevum Till** (provisional — see README; final name is Lloyd's call).
Track: submitted under the merchant-payments track; everyday features built into the same app.
Date: 2026-11-18. Build window: Nov 16 – Dec 11, 2026.

## 1. Source-of-truth conflicts found (flagged for the parent)

The task brief, the qday.io challenge page, and the official starter-kit PDF disagree
on several points. The starter kit calls itself "your single source of truth".
Where they conflict, this build follows the starter kit / live chain, and the
submission-time choices are left to Lloyd.

| Topic | Website (qday.io) | Starter kit PDF | Used here |
|---|---|---|---|
| Chain ID | 22001 (per Chainlist note) | 44005 | **44005 — verified live** via `eth_chainId` on `https://rpc-test.qday.info` (0xabe5). The brief's 22001 is wrong; do not use it. |
| Tracks | Everyday, Merchant, Cross-border/FX, DeFi, Open | Invoice Payments, Payroll & Vesting, Crowdfunding, Confirmation of Payee, Decentralized Payments, Digital Ownership, Native AI Assistants, other business payment tools | Product fits "Merchant" (website) and "Invoice Payments / Decentralized Payments" (PDF). **Confirm the actual track list on DoraHacks at submission.** |
| Prizes | 5 prizes: 750/400/200/100/50 | 3 prizes: 800/500/200 | Total $1,500 either way. Do not quote a split as certain. |
| Deadline | Dec 11, 23:59 UTC | Dec 11, 16:00 HKT = **08:00 UTC** | Plan for **08:00 UTC** (earlier = safe). |
| Video | 2–3 min walkthrough + live Demo Day | Top 5 invited to a 3–5 min live video-call demo | Parent handles video; confirm format at submission. |
| Judging | Usefulness 25 / working 25 / UX 20 / innovation 15 / contract 15 | UX 15 / demo 10 / docs 10 / innovation 20 / technical 15 / utility 15 / safety 15 | Build to satisfy BOTH: strong UX + docs + safety controls + receipts. |

Verified live (2026-11-18, read-only, RPC `https://rpc-test.qday.info`):
- `eth_chainId` = 0xabe5 (44005); block ~3,515,318; gas price 1 gwei.
- tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483` (EIP-55 checksum as
  enforced by solc; the brief's `...47AfD...` casing is an invalid checksum
  for the same address bytes): code present, name "tUSD8",
  symbol "tUSD8", decimals 6, totalSupply 51,300,000 tUSD8.
- tQDAY is the gas token (18 decimals). Faucet: https://faucet.qday.info/en
  (5 tQDAY / 24h per address). Explorer: https://explorer-test.qday.info

## 2. Problem

Small merchants and everyday users in cash-heavy, mobile-first markets need a
simple way to request and send stablecoin payments without building their own
infrastructure: a shareable payment link with a QR code, a checkout page that
just works, and everyday flows (send money, split a bill, tip someone) in the
same place — with receipts anyone can verify on-chain.

## 3. Product: one app, two sides, one contract

### Merchant side
- Create a payment link: amount (or "any amount"), memo, optional expiry,
  max uses (1 = single-use, 0 = unlimited).
- QR code per link + copyable checkout URL (`#/pay/<linkId>`).
- Hosted checkout: payer connects a wallet, approves tUSD8 once, pays.
  Settlement is instant and direct: tUSD8 moves payer → merchant in the same
  transaction. The contract never holds merchant funds.
- Merchant dashboard: my links (status, uses, QR, cancel), received payments,
  totals. Cancel/void a link any time before it is fully used.
- Receipts: every payment emits an event with payer, merchant, amount, memo,
  link id; the UI shows a receipt with tx hash + explorer link.

### Everyday side
- Send: P2P tUSD8 transfer with a memo, routed through the hub so the payment
  has an on-chain receipt event (plain ERC-20 transfers carry no memo).
- Bill splits: organizer creates a split (payee, participants, per-person
  amounts, memo, deadline). Each participant pays their share into the hub;
  when fully funded, anyone can settle → funds go to the payee. If the
  deadline passes unfunded, participants can refund their share. Organizer
  can cancel before settlement (then all shares refundable).
- Tips: tip any address with a message (uses the same memo-payment path);
  "any amount" payment links double as tip jars.

### Deliberately out of scope
No fees, no escrow-for-goods, no subscriptions/streaming, no fiat on/off-ramp,
no accounts (wallet = identity), no backend (fully static frontend + contract;
activity is read from on-chain state + events). A smaller working product beats
a sprawling broken one.

## 4. Contracts (Foundry + OpenZeppelin)

Single contract: `PayHub.sol`. Immutable tUSD8 address set in the constructor.
No owner, no pause, no upgradeability, no fee extraction — nothing to rug.

State:
- `Link { merchant, amount (0 = any), memo, expiry (0 = none), maxUses
  (0 = unlimited), uses, cancelled }`, `links[]`, `merchantLinks[merchant]`.
- `Split { organizer, payee, memo, deadline, total, funded, settled,
  cancelled }`, `splits[]`, `shares[splitId][participant]`,
  `paid[splitId][participant]`, `participants[splitId]`.

Functions:
- `createLink(amount, memo, expiry, maxUses) -> linkId` (event `LinkCreated`)
- `cancelLink(linkId)` — merchant only, not fully used (event `LinkCancelled`)
- `payLink(linkId, amount)` — pulls tUSD8 from payer, forwards to merchant,
  increments uses, event `LinkPaid` (receipt). Reverts if expired, cancelled,
  fully used, or amount mismatches a fixed-amount link.
- `pay(to, amount, memo)` — memo payment, event `PaymentSent`.
- `createSplit(payee, participants, amounts, memo, deadline) -> splitId`
  (event `SplitCreated`). Validates: ≥2 participants, no duplicates, no zero
  addresses/amounts, deadline in the future.
- `payShare(splitId)` — participant pays their exact share (once), event
  `SharePaid`. Reverts after deadline or if already paid.
- `settleSplit(splitId)` — requires fully funded, not settled/cancelled;
  sends total to payee, event `SplitSettled`.
- `refundShare(splitId)` — participant reclaims their share if the split is
  cancelled, or the deadline passed without settlement (event `ShareRefunded`).
- `cancelSplit(splitId)` — organizer only, before settlement (event
  `SplitCancelled`).
- Views: `getLink`, `getSplit`, `getShare`, `linkCount`, `splitCount`,
  paginated `linksByMerchant` / `splitsByParticipant` enumeration.

Security: `ReentrancyGuard` on all fund-moving functions, `SafeERC20`,
checks-effects-interactions, no external calls except the tUSD8 token,
bounded loops only over caller-supplied arrays validated up front.

## 5. Frontend (Vite + React + viem, static bundle)

- No backend. Hash routing so the bundle works on any static host.
- Wallet: injected provider (`window.ethereum`), EIP-3085 add/switch to
  QDay Aevum (44005). Balances: tUSD8 + tQDAY. Faucet link.
- Screens: Home · Dashboard (merchant) · Checkout (`#/pay/:id`) · Send ·
  Splits · Tips · Receipt/activity.
- Pay flow UX: single "Approve & Pay" button that sequences
  approve → pay with step status; clear errors (wrong network, insufficient
  balance/allowance, expired link, already paid).
- QR codes rendered client-side (`qrcode` package). No tracking, no analytics.
- Config in `src/config.ts`: chain params, RPC, explorer, tUSD8 address,
  hub address (zero-address until deployed; UI degrades gracefully with a
  "not deployed yet" notice).

## 6. Testing plan

- Foundry unit tests with a 6-decimal mintable mock ERC-20 mirroring tUSD8:
  full lifecycle of links (fixed/flexible, expiry, cancel, maxUses), memo
  payments, splits (fund/settle/refund/cancel paths), access-control and
  revert cases, reentrancy attempt via a hostile token mock.
- Fork test against the live Aevum RPC with the REAL tUSD8 (read-only calls
  + `deal`-funded end-to-end flow on the fork). No testnet transactions.
- Frontend: production build must compile clean; contract-interaction smoke
  test with viem against a local anvil fork running the deployed hub.

## 7. Deployment (prepared, NOT executed)

`contracts/script/Deploy.s.sol` (forge script) deploys `PayHub` with the real
tUSD8 address and prints the address + verification command. No private key
is generated, stored, or used by this build. Deployment, faucet claims, and
the GitHub/DoraHacks steps await Lloyd's decisions.

## 8. Open questions for the parent (not blocking the build)

1. Final product name (proposals in the report; "Aevum Till" is provisional).
2. Deployer key decision (who holds the testnet deployer key).
3. GitHub account/org for the public repo; hosting for the static demo.
4. DoraHacks track name at submission (see §1).
5. Video format (see §1).
