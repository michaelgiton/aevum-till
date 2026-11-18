import { type Abi, type Address, type Hash, parseAbiItem } from 'viem';
import PayHubJson from '../abi/PayHub.json';
import { HUB_ADDRESS } from '../config';
import { getWalletClient, publicClient, waitReceipt } from './web3';

export const PAYHUB_ABI = PayHubJson as Abi;
const HUB = HUB_ADDRESS as Address;

export interface LinkData {
  id: bigint;
  merchant: Address;
  amount: bigint;
  memo: string;
  expiry: bigint;
  maxUses: bigint;
  uses: bigint;
  cancelled: boolean;
}

export interface SplitData {
  id: bigint;
  organizer: Address;
  payee: Address;
  memo: string;
  deadline: bigint;
  total: bigint;
  funded: bigint;
  settled: boolean;
  cancelled: boolean;
}

export interface ShareData {
  share: bigint;
  paid: boolean;
  refunded: boolean;
}

type RawLink = {
  merchant: Address;
  amount: bigint;
  memo: string;
  expiry: bigint;
  maxUses: bigint;
  uses: bigint;
  cancelled: boolean;
};

type RawSplit = {
  organizer: Address;
  payee: Address;
  memo: string;
  deadline: bigint;
  total: bigint;
  funded: bigint;
  settled: boolean;
  cancelled: boolean;
};

export async function readLink(id: bigint): Promise<LinkData> {
  const raw = (await publicClient.readContract({
    address: HUB,
    abi: PAYHUB_ABI,
    functionName: 'getLink',
    args: [id],
  })) as RawLink;
  return { id, ...raw };
}

export async function readMerchantLinks(merchant: Address): Promise<LinkData[]> {
  const ids = (await publicClient.readContract({
    address: HUB,
    abi: PAYHUB_ABI,
    functionName: 'merchantLinks',
    args: [merchant, 0n, 100n],
  })) as bigint[];
  const links = await Promise.all(ids.map(readLink));
  return links.reverse(); // newest first
}

export async function readSplit(id: bigint): Promise<SplitData> {
  const raw = (await publicClient.readContract({
    address: HUB,
    abi: PAYHUB_ABI,
    functionName: 'getSplit',
    args: [id],
  })) as RawSplit;
  return { id, ...raw };
}

export async function readSplitParticipants(id: bigint): Promise<Address[]> {
  return (await publicClient.readContract({
    address: HUB,
    abi: PAYHUB_ABI,
    functionName: 'getSplitParticipants',
    args: [id],
  })) as Address[];
}

export async function readShare(id: bigint, participant: Address): Promise<ShareData> {
  const [share, paid, refunded] = (await publicClient.readContract({
    address: HUB,
    abi: PAYHUB_ABI,
    functionName: 'getShare',
    args: [id, participant],
  })) as [bigint, boolean, boolean];
  return { share, paid, refunded };
}

export async function readParticipantSplits(participant: Address): Promise<SplitData[]> {
  const ids = (await publicClient.readContract({
    address: HUB,
    abi: PAYHUB_ABI,
    functionName: 'participantSplits',
    args: [participant, 0n, 100n],
  })) as bigint[];
  const splits = await Promise.all(ids.map(readSplit));
  return splits.reverse();
}

// ------------------------------------------------------------------ writes

async function writeHub(
  account: Address,
  functionName: string,
  args: unknown[],
): Promise<Hash> {
  const walletClient = getWalletClient();
  const hash = await walletClient.writeContract({
    account,
    address: HUB,
    abi: PAYHUB_ABI,
    functionName,
    args,
  });
  await waitReceipt(hash);
  return hash;
}

export async function createLinkTx(
  account: Address,
  amount: bigint,
  memo: string,
  expiry: bigint,
  maxUses: bigint,
): Promise<Hash> {
  return writeHub(account, 'createLink', [amount, memo, expiry, maxUses]);
}

export async function cancelLinkTx(account: Address, linkId: bigint): Promise<Hash> {
  return writeHub(account, 'cancelLink', [linkId]);
}

export async function payLinkTx(
  account: Address,
  linkId: bigint,
  amount: bigint,
): Promise<Hash> {
  return writeHub(account, 'payLink', [linkId, amount]);
}

export async function payTx(
  account: Address,
  to: Address,
  amount: bigint,
  memo: string,
): Promise<Hash> {
  return writeHub(account, 'pay', [to, amount, memo]);
}

export async function createSplitTx(
  account: Address,
  payee: Address,
  participants: Address[],
  amounts: bigint[],
  memo: string,
  deadline: bigint,
): Promise<Hash> {
  return writeHub(account, 'createSplit', [payee, participants, amounts, memo, deadline]);
}

export async function payShareTx(account: Address, splitId: bigint): Promise<Hash> {
  return writeHub(account, 'payShare', [splitId]);
}

export async function settleSplitTx(account: Address, splitId: bigint): Promise<Hash> {
  return writeHub(account, 'settleSplit', [splitId]);
}

export async function cancelSplitTx(account: Address, splitId: bigint): Promise<Hash> {
  return writeHub(account, 'cancelSplit', [splitId]);
}

export async function refundShareTx(account: Address, splitId: bigint): Promise<Hash> {
  return writeHub(account, 'refundShare', [splitId]);
}

// ------------------------------------------------------------------ events

export interface ActivityItem {
  kind: 'LinkPaid' | 'PaymentSent' | 'SharePaid' | 'SplitSettled';
  txHash: Hash;
  blockNumber: bigint;
  from: Address;
  to: Address;
  amount: bigint;
  memo: string;
  linkId?: bigint;
  splitId?: bigint;
}

const LINK_PAID = parseAbiItem(
  'event LinkPaid(uint256 indexed linkId, address indexed payer, address indexed merchant, uint256 amount, string memo)',
);
const PAYMENT_SENT = parseAbiItem(
  'event PaymentSent(address indexed from, address indexed to, uint256 amount, string memo)',
);
const SHARE_PAID = parseAbiItem(
  'event SharePaid(uint256 indexed splitId, address indexed participant, uint256 amount)',
);
const SPLIT_SETTLED = parseAbiItem(
  'event SplitSettled(uint256 indexed splitId, address indexed payee, uint256 total)',
);

const LOOKBACK_BLOCKS = 60_000n;
const CHUNK = 10_000n;

/** Recent hub activity involving `user`, newest first. Best-effort: an RPC
 *  that refuses log ranges returns what it can, and failures surface as an
 *  empty list rather than a crash. */
export async function readActivity(user: Address): Promise<ActivityItem[]> {
  const latest = await publicClient.getBlockNumber();
  const from = latest > LOOKBACK_BLOCKS ? latest - LOOKBACK_BLOCKS : 0n;
  const items: ActivityItem[] = [];
  for (let start = from; start <= latest; start += CHUNK + 1n) {
    const end = start + CHUNK > latest ? latest : start + CHUNK;
    try {
      const [linkPaid, sent, received, shares, settled] = await Promise.all([
        publicClient.getLogs({ address: HUB, event: LINK_PAID, args: { merchant: user }, fromBlock: start, toBlock: end }),
        publicClient.getLogs({ address: HUB, event: PAYMENT_SENT, args: { from: user }, fromBlock: start, toBlock: end }),
        publicClient.getLogs({ address: HUB, event: PAYMENT_SENT, args: { to: user }, fromBlock: start, toBlock: end }),
        publicClient.getLogs({ address: HUB, event: SHARE_PAID, args: { participant: user }, fromBlock: start, toBlock: end }),
        publicClient.getLogs({ address: HUB, event: SPLIT_SETTLED, args: { payee: user }, fromBlock: start, toBlock: end }),
      ]);
      for (const l of linkPaid) {
        items.push({ kind: 'LinkPaid', txHash: l.transactionHash, blockNumber: l.blockNumber, from: l.args.payer as Address, to: l.args.merchant as Address, amount: l.args.amount as bigint, memo: (l.args.memo as string) ?? '', linkId: l.args.linkId as bigint });
      }
      for (const l of [...sent, ...received]) {
        items.push({ kind: 'PaymentSent', txHash: l.transactionHash, blockNumber: l.blockNumber, from: l.args.from as Address, to: l.args.to as Address, amount: l.args.amount as bigint, memo: (l.args.memo as string) ?? '' });
      }
      for (const l of shares) {
        items.push({ kind: 'SharePaid', txHash: l.transactionHash, blockNumber: l.blockNumber, from: l.args.participant as Address, to: HUB, amount: l.args.amount as bigint, memo: '', splitId: l.args.splitId as bigint });
      }
      for (const l of settled) {
        items.push({ kind: 'SplitSettled', txHash: l.transactionHash, blockNumber: l.blockNumber, from: HUB, to: l.args.payee as Address, amount: l.args.total as bigint, memo: '', splitId: l.args.splitId as bigint });
      }
    } catch {
      // RPC refused this range — keep what we have and move on.
    }
  }
  // De-duplicate self-payments appearing in both sent and received queries.
  const seen = new Set<string>();
  return items
    .filter((it) => {
      const key = `${it.txHash}:${it.kind}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => (a.blockNumber > b.blockNumber ? -1 : 1));
}
