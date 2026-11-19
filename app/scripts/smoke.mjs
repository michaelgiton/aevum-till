/**
 * End-to-end smoke test for Aevum Till against a local anvil chain.
 *
 * Uses the SAME PayHub ABI the frontend ships (src/abi/PayHub.json) and the
 * same viem call shapes the UI uses, so a pass here means the frontend's
 * contract calls are valid. No private keys: anvil accounts are unlocked and
 * transactions are sent via eth_sendTransaction with bare addresses.
 *
 * Usage:
 *   1. anvil --chain-id 44005 --port 8545
 *   2. forge create --unlocked --broadcast --from 0xf39F... test/mocks/MockUSD8.sol:MockUSD8
 *   3. TUSD8_ADDRESS=<mock> forge script script/Deploy.s.sol --broadcast --unlocked --sender 0xf39F...
 *   4. MOCK_USD8=<mock> PAYHUB=<hub> node scripts/smoke.mjs
 *
 * The default addresses below are anvil's deterministic first two deploys
 * from account 0, so step 4 works with no env vars on a fresh anvil.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, defineChain, http, parseAbi } from 'viem';

const RPC = process.env.ANVIL_RPC ?? 'http://127.0.0.1:8545';
const MOCK = process.env.MOCK_USD8 ?? '0x5FbDB2315678afecb367f032d93F642f64180aa3';
const HUB = process.env.PAYHUB ?? '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512';

const A0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266'; // merchant / organizer
const A1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'; // payer / participant
const A2 = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC'; // payee
const A3 = '0x90F79bf6EB2c4f870365E785982E1f101E93b906'; // participant

const chain = defineChain({
  id: 44005,
  name: 'anvil-aevum',
  nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});

const here = dirname(fileURLToPath(import.meta.url));
const PAYHUB_ABI = JSON.parse(readFileSync(join(here, '../src/abi/PayHub.json'), 'utf8'));
const ERC20_ABI = parseAbi([
  'function mint(address to, uint256 amount)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function balanceOf(address owner) view returns (uint256)',
]);

const publicClient = createPublicClient({ chain, transport: http(RPC) });
const wallet = (account) => createWalletClient({ account, chain, transport: http(RPC) });

let failures = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failures += 1;
}

async function write(client, { address, abi, functionName, args }) {
  const hash = await client.writeContract({ address, abi, functionName, args });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

async function bal(addr) {
  return publicClient.readContract({ address: MOCK, abi: ERC20_ABI, functionName: 'balanceOf', args: [addr] });
}

async function main() {
  const chainId = await publicClient.getChainId();
  check('chain id is 44005', chainId === 44005, `got ${chainId}`);

  // 1. Fund test accounts with mock tUSD8.
  for (const [to, amt] of [[A1, 1000_000000n], [A2, 1000_000000n], [A3, 1000_000000n]]) {
    await write(wallet(A0), { address: MOCK, abi: ERC20_ABI, functionName: 'mint', args: [to, amt] });
  }
  check('mock balances funded', (await bal(A1)) === 1000_000000n && (await bal(A3)) === 1000_000000n);

  // 2. Merchant creates a fixed-amount link.
  await write(wallet(A0), {
    address: HUB, abi: PAYHUB_ABI, functionName: 'createLink',
    args: [25_500000n, 'Coffee order #42', 0n, 1n],
  });
  const link = await publicClient.readContract({ address: HUB, abi: PAYHUB_ABI, functionName: 'getLink', args: [0n] });
  check('link created with right fields', link.merchant === A0 && link.amount === 25_500000n && link.memo === 'Coffee order #42', `merchant=${link.merchant} amount=${link.amount}`);

  // 3. Payer approves exactly and pays the link; merchant settles instantly.
  const m0 = await bal(A0);
  await write(wallet(A1), { address: MOCK, abi: ERC20_ABI, functionName: 'approve', args: [HUB, 25_500000n] });
  await write(wallet(A1), { address: HUB, abi: PAYHUB_ABI, functionName: 'payLink', args: [0n, 25_500000n] });
  const linkAfter = await publicClient.readContract({ address: HUB, abi: PAYHUB_ABI, functionName: 'getLink', args: [0n] });
  check('link payment settled to merchant', (await bal(A0)) === m0 + 25_500000n && linkAfter.uses === 1n, `merchant bal delta=${(await bal(A0)) - m0} uses=${linkAfter.uses}`);

  // 4. Memo payment (P2P send).
  const a2Before = await bal(A2);
  await write(wallet(A1), { address: MOCK, abi: ERC20_ABI, functionName: 'approve', args: [HUB, 10_000000n] });
  await write(wallet(A1), { address: HUB, abi: PAYHUB_ABI, functionName: 'pay', args: [A2, 10_000000n, 'Thanks for lunch'] });
  check('memo payment arrived', (await bal(A2)) === a2Before + 10_000000n);

  // 5. Bill split: create, fund both shares, settle.
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
  await write(wallet(A0), {
    address: HUB, abi: PAYHUB_ABI, functionName: 'createSplit',
    args: [A2, [A1, A3], [4_000000n, 6_000000n], 'Dinner', deadline],
  });
  const split = await publicClient.readContract({ address: HUB, abi: PAYHUB_ABI, functionName: 'getSplit', args: [0n] });
  check('split created, total 10', split.total === 10_000000n && split.funded === 0n, `total=${split.total}`);
  await write(wallet(A1), { address: MOCK, abi: ERC20_ABI, functionName: 'approve', args: [HUB, 4_000000n] });
  await write(wallet(A1), { address: HUB, abi: PAYHUB_ABI, functionName: 'payShare', args: [0n] });
  await write(wallet(A3), { address: MOCK, abi: ERC20_ABI, functionName: 'approve', args: [HUB, 6_000000n] });
  await write(wallet(A3), { address: HUB, abi: PAYHUB_ABI, functionName: 'payShare', args: [0n] });
  const funded = await publicClient.readContract({ address: HUB, abi: PAYHUB_ABI, functionName: 'getSplit', args: [0n] });
  check('split fully funded', funded.funded === 10_000000n, `funded=${funded.funded}`);
  const a2Pre = await bal(A2);
  await write(wallet(A0), { address: HUB, abi: PAYHUB_ABI, functionName: 'settleSplit', args: [0n] });
  const settled = await publicClient.readContract({ address: HUB, abi: PAYHUB_ABI, functionName: 'getSplit', args: [0n] });
  check('split settled to payee', settled.settled === true && (await bal(A2)) === a2Pre + 10_000000n);

  // 6. Events the Activity view reads are emitted.
  const logs = await publicClient.getLogs({ address: HUB, fromBlock: 0n });
  const kinds = new Set(logs.map((l) => l.topics[0]));
  check('receipt events emitted', logs.length >= 6 && kinds.size >= 4, `${logs.length} logs, ${kinds.size} event types`);

  // 7. Negative: a fully-used single-use link rejects a second payment.
  // (waitForTransactionReceipt does not throw on revert, so check status.)
  let reverted = false;
  try {
    const hash = await wallet(A1).writeContract({ address: HUB, abi: PAYHUB_ABI, functionName: 'payLink', args: [0n, 25_500000n] });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    reverted = receipt.status === 'reverted';
  } catch {
    reverted = true;
  }
  check('second payment on single-use link reverts', reverted);

  console.log(failures === 0 ? '\nSMOKE TEST: ALL PASS' : `\nSMOKE TEST: ${failures} FAILURE(S)`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('SMOKE TEST CRASHED:', err?.shortMessage ?? err?.message ?? err);
  process.exit(1);
});
