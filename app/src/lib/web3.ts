import {
  type Address,
  createPublicClient,
  createWalletClient,
  custom,
  type Hash,
  http,
  parseAbi,
} from 'viem';
import { AEVUM, HUB_ADDRESS, TUSD8_ADDRESS } from '../config';

export const publicClient = createPublicClient({
  chain: AEVUM,
  transport: http(),
});

export const ERC20_ABI = parseAbi([
  'function balanceOf(address owner) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
]);

declare global {
  interface Window {
    ethereum?: {
      request: (args: { method: string; params?: unknown }) => Promise<unknown>;
      on?: (event: string, handler: (...args: unknown[]) => void) => void;
      removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
    };
  }
}

export function hasInjectedWallet(): boolean {
  return typeof window !== 'undefined' && !!window.ethereum;
}

export function getWalletClient() {
  if (!window.ethereum) throw new Error('No wallet detected');
  return createWalletClient({ chain: AEVUM, transport: custom(window.ethereum) });
}

export async function connectWallet(): Promise<Address> {
  if (!window.ethereum) throw new Error('No wallet detected — install MetaMask or another injected wallet.');
  const accounts = (await window.ethereum.request({
    method: 'eth_requestAccounts',
  })) as string[];
  if (!accounts.length) throw new Error('No accounts returned by wallet.');
  return accounts[0] as Address;
}

/** Switch to Aevum testnet, adding the network first if the wallet lacks it. */
export async function ensureAevumNetwork(): Promise<void> {
  if (!window.ethereum) throw new Error('No wallet detected');
  try {
    await window.ethereum.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: '0xabe5' }],
    });
  } catch (err) {
    const code = (err as { code?: number })?.code;
    if (code === 4902) {
      await window.ethereum.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: '0xabe5',
            chainName: 'QDay Aevum',
            nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 },
            rpcUrls: ['https://rpc-test.qday.info'],
            blockExplorerUrls: ['https://explorer-test.qday.info'],
          },
        ],
      });
    } else {
      throw err;
    }
  }
}

export async function getChainId(): Promise<number> {
  if (!window.ethereum) return 0;
  const hex = (await window.ethereum.request({ method: 'eth_chainId' })) as string;
  return parseInt(hex, 16);
}

export interface Balances {
  tusd8: bigint;
  tqday: bigint;
}

export async function getBalances(owner: Address): Promise<Balances> {
  const [tusd8, tqday] = await Promise.all([
    publicClient.readContract({
      address: TUSD8_ADDRESS,
      abi: ERC20_ABI,
      functionName: 'balanceOf',
      args: [owner],
    }),
    publicClient.getBalance({ address: owner }),
  ]);
  return { tusd8, tqday };
}

/**
 * Ensure the hub may pull `amount` tUSD8 from `owner`, approving the exact
 * amount (least privilege) when the current allowance is too low.
 * Returns the approval tx hash, or null when no approval was needed.
 */
export async function ensureAllowance(
  owner: Address,
  amount: bigint,
  onStatus: (msg: string) => void,
): Promise<Hash | null> {
  const allowance = await publicClient.readContract({
    address: TUSD8_ADDRESS,
    abi: ERC20_ABI,
    functionName: 'allowance',
    args: [owner, HUB_ADDRESS as Address],
  });
  if (allowance >= amount) return null;
  onStatus('Approving tUSD8 spend…');
  const walletClient = getWalletClient();
  const hash = await walletClient.writeContract({
    account: owner,
    address: TUSD8_ADDRESS,
    abi: ERC20_ABI,
    functionName: 'approve',
    args: [HUB_ADDRESS as Address, amount],
    chain: AEVUM,
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function waitReceipt(hash: Hash) {
  return publicClient.waitForTransactionReceipt({ hash });
}

/** Friendly one-line explanations for common failures. */
export function humanizeError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (lower.includes('user rejected') || lower.includes('user denied')) {
    return 'Transaction rejected in your wallet.';
  }
  if (lower.includes('insufficient funds')) {
    return 'Not enough tQDAY for gas — claim test tokens from the faucet.';
  }
  if (lower.includes('linkexpired')) return 'This payment link has expired.';
  if (lower.includes('amountmismatch')) return 'The amount must match the link exactly.';
  if (lower.includes('linkfullyused')) return 'This link has already been fully used.';
  if (lower.includes('linkcancelled')) return 'This link was cancelled by the merchant.';
  if (lower.includes('splitdeadlinepassed')) return 'The split deadline has passed.';
  if (lower.includes('shareaeadypaid') || lower.includes('sharealreadypaid')) {
    return 'You already paid your share of this split.';
  }
  if (lower.includes('notparticipant')) return 'You are not a participant in this split.';
  if (lower.includes('splitnotfunded')) return 'The split is not fully funded yet.';
  if (lower.includes('nothintorefund')) return 'There is nothing to refund for you here.';
  if (lower.includes('chain') && lower.includes('mismatch')) {
    return 'Your wallet is on the wrong network — switch to QDay Aevum (44005).';
  }
  // viem shortMessage is usually the most readable part.
  const short = (err as { shortMessage?: string })?.shortMessage;
  if (short && short.length < 200) return short;
  return msg.length > 200 ? `${msg.slice(0, 200)}…` : msg;
}
