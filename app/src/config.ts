import { defineChain } from 'viem';

/** QDay Aevum testnet — chain ID 44005, verified live against the public RPC. */
export const AEVUM = defineChain({
  id: 44005,
  name: 'QDay Aevum',
  nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc-test.qday.info'] } },
  blockExplorers: {
    default: { name: 'Aevum Explorer', url: 'https://explorer-test.qday.info' },
  },
  testnet: true,
});

/** tUSD8 — already deployed by QDay. Never deploy your own. */
export const TUSD8_ADDRESS =
  '0x456569838f1d43009A91ebA4263147Afd7233483' as const;

/**
 * PayHub address, set at deploy time. Build with VITE_HUB_ADDRESS=<address>
 * once the contract is deployed; until then the app runs in "not deployed
 * yet" mode and all hub reads/writes are disabled with a clear notice.
 */
export const HUB_ADDRESS = (import.meta.env.VITE_HUB_ADDRESS as string | undefined) ??
  '0x0000000000000000000000000000000000000000';
export const HUB_DEPLOYED =
  HUB_ADDRESS.toLowerCase() !== '0x0000000000000000000000000000000000000000';

export const FAUCET_URL = 'https://faucet.qday.info/en';
export const EXPLORER_URL = 'https://explorer-test.qday.info';

export const explorerTx = (hash: string) => `${EXPLORER_URL}/tx/${hash}`;
export const explorerAddress = (addr: string) => `${EXPLORER_URL}/address/${addr}`;
