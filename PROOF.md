# Aevum Till proof

Checked on December 14, 2026. This page records public proof for the submitted testnet build. It does not claim real users, real funds, or an audit.

## Submitted build

* Demo, https://michaelgiton.github.io/aevum-till/
* Repository, https://github.com/michaelgiton/aevum-till
* DoraHacks build, https://dorahacks.io/build/52042
* PayHub, `0xB1FDa2756c5A3B61DC9768b696cb631EC3e0632d`
* Chain, QDay Aevum testnet, chain ID 44005
* Explorer, https://explorer-test.qday.info/address/0xB1FDa2756c5A3B61DC9768b696cb631EC3e0632d
* Deployed from commit `3713e83`, with the deployed address recorded in commit `0b99e5f`

## Explorer source verification

PayHub source verification passed on December 14, 2026. The explorer reports contract name PayHub, file `src/PayHub.sol`, compiler `v0.8.24+commit.e11b9ed9`, optimizer on, 200 runs, EVM version cancun, and 10 additional source files. Verification receipt, `b1fda2756c5a3b61dc9768b696cb631ec3e0632d6b2008c4`.

## Fresh wallet proof

A brand new testnet payer wallet was created on December 14, 2026, funded only with testnet tokens, and used to pay a new merchant link and send a memo payment through the same PayHub calls the app uses.

* Merchant, `0x9DB9cf6A7A9F9659362631F6246F4Be1059cF695`
* Fresh payer, `0x49Ea7006dDb0bA1D4b2c92E9574946e2271e4FAc`
* Link ID, 1, amount 0.25 tUSD8, memo, Fresh wallet proof Dec 14, uses after payment, 1 of 1
* Fresh payer before funding, 0 tQDAY and 0 tUSD8
* Fresh payer after funding, 0.02 tQDAY and 1 tUSD8
* Fresh payer after both payments, 0.019735658 tQDAY and 0.65 tUSD8
* Merchant after both payments, 0.956984369 tQDAY and 3.6 tUSD8
* PayHub after both payments, 0 tQDAY and 0 tUSD8

Transactions, all successful:

1. Create link, https://explorer-test.qday.info/tx/0x4cbba8f28a6b9c3c2b853e44a262260621c1492a2bd24801109617593933a0b3
2. Fund fresh payer with gas, https://explorer-test.qday.info/tx/0x37ba4d9a1ee39565071eb156bfe2d1b2b0bdd0e9bd7584ef33454ce35cf0723e
3. Fund fresh payer with tUSD8, https://explorer-test.qday.info/tx/0xa32554c55ab87b92f9d75c755afe3f9d2a5c2b50d354dfd543ffc3d36e7c8dbe
4. Fresh payer approves link amount, https://explorer-test.qday.info/tx/0xab4fe97dded31f535be757dc54bc409cf2145c510b2388a4887af79eb37b9376
5. Fresh payer pays link, https://explorer-test.qday.info/tx/0x03c6ccfcceea327bf570333c087e9090eefe5d7411675355e7266d7ac2d81b1c
6. Fresh payer approves memo payment, https://explorer-test.qday.info/tx/0xd1d0bbac668ad82f1575057e522e7c30fc4778931ca2adb0433bf90c15392090
7. Fresh payer sends memo payment, https://explorer-test.qday.info/tx/0x46d336bc858780305a2542d4b893f8407f53fe29b1c55a7b83e19dc1076f5956

## Honest limits

The fresh wallet flow was signed through the contract interface, not by clicking through a browser wallet. The demo was checked separately, but this proof does not claim a stranger completed signup unaided. The app has no account signup, wallet connection is the entry point. The testnet RPC dropped some responses during the run, so each uncertain send was confirmed by receipt and chain state before continuing, with no blind resend.
