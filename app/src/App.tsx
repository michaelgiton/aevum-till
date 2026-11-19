import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Address } from 'viem';
import { AEVUM, FAUCET_URL, HUB_DEPLOYED } from './config';
import { fmtTqday, fmtTusd8, shortAddr } from './lib/format';
import {
  type Balances,
  connectWallet,
  ensureAevumNetwork,
  getBalances,
  getChainId,
  hasInjectedWallet,
  humanizeError,
} from './lib/web3';
import { ActivityView } from './views/Activity';
import { CheckoutView } from './views/Checkout';
import { DashboardView } from './views/Dashboard';
import { HomeView } from './views/Home';
import { SendView } from './views/Send';
import { SplitsView } from './views/Splits';
import { TipsView } from './views/Tips';

// ------------------------------------------------------------------ wallet

interface WalletState {
  address: Address | null;
  chainId: number;
  onAevum: boolean;
  balances: Balances | null;
  connecting: boolean;
  error: string | null;
  connect: () => Promise<void>;
  refresh: () => Promise<void>;
}

const WalletContext = createContext<WalletState | null>(null);

export function useWallet(): WalletState {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error('useWallet must be used inside WalletProvider');
  return ctx;
}

function useWalletState(): WalletState {
  const [address, setAddress] = useState<Address | null>(null);
  const [chainId, setChainId] = useState(0);
  const [balances, setBalances] = useState<Balances | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!address) return;
    try {
      const [cid, bal] = await Promise.all([getChainId(), getBalances(address)]);
      setChainId(cid);
      setBalances(bal);
    } catch {
      // Balances are best-effort; the UI keeps working without them.
    }
  }, [address]);

  const connect = useCallback(async () => {
    setError(null);
    setConnecting(true);
    try {
      if (!hasInjectedWallet()) {
        throw new Error('No wallet detected — install MetaMask or another injected wallet, then try again.');
      }
      const addr = await connectWallet();
      await ensureAevumNetwork();
      setAddress(addr);
      const [cid, bal] = await Promise.all([getChainId(), getBalances(addr)]);
      setChainId(cid);
      setBalances(bal);
    } catch (err) {
      setError(humanizeError(err));
    } finally {
      setConnecting(false);
    }
  }, []);

  // Silent reconnect + account/chain listeners.
  useEffect(() => {
    if (!hasInjectedWallet()) return;
    window.ethereum
      ?.request({ method: 'eth_accounts' })
      .then(async (accounts) => {
        const list = accounts as string[];
        if (list.length) {
          const addr = list[0] as Address;
          setAddress(addr);
          const [cid, bal] = await Promise.all([getChainId(), getBalances(addr)]);
          setChainId(cid);
          setBalances(bal);
        }
      })
      .catch(() => undefined);
    const onAccounts = (accs: unknown) => {
      const list = accs as string[];
      setAddress(list.length ? (list[0] as Address) : null);
      setBalances(null);
    };
    const onChain = () => {
      void getChainId().then(setChainId);
      void refresh();
    };
    window.ethereum?.on?.('accountsChanged', onAccounts as (...a: unknown[]) => void);
    window.ethereum?.on?.('chainChanged', onChain as (...a: unknown[]) => void);
    return () => {
      window.ethereum?.removeListener?.('accountsChanged', onAccounts as (...a: unknown[]) => void);
      window.ethereum?.removeListener?.('chainChanged', onChain as (...a: unknown[]) => void);
    };
  }, [refresh]);

  const value = useMemo<WalletState>(
    () => ({
      address,
      chainId,
      onAevum: chainId === AEVUM.id,
      balances,
      connecting,
      error,
      connect,
      refresh,
    }),
    [address, chainId, balances, connecting, error, connect, refresh],
  );
  return value;
}

// ------------------------------------------------------------------ routing

export type Route =
  | { name: 'home' }
  | { name: 'dashboard' }
  | { name: 'checkout'; linkId: string }
  | { name: 'send' }
  | { name: 'splits' }
  | { name: 'tips' }
  | { name: 'activity' };

function parseHash(hash: string): Route {
  const path = hash.replace(/^#/, '') || '/';
  const payMatch = path.match(/^\/pay\/(\d+)$/);
  if (payMatch) return { name: 'checkout', linkId: payMatch[1] };
  if (path === '/dashboard') return { name: 'dashboard' };
  if (path === '/send') return { name: 'send' };
  if (path === '/splits') return { name: 'splits' };
  if (path === '/tips') return { name: 'tips' };
  if (path === '/activity') return { name: 'activity' };
  return { name: 'home' };
}

function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

function navigate(path: string) {
  window.location.hash = path;
}

// -------------------------------------------------------------------- shell

function Header({ route }: { route: Route }) {
  const wallet = useWallet();
  const links: { path: string; label: string; active: boolean }[] = [
    { path: '#/', label: 'Home', active: route.name === 'home' },
    { path: '#/dashboard', label: 'Dashboard', active: route.name === 'dashboard' },
    { path: '#/send', label: 'Send', active: route.name === 'send' },
    { path: '#/splits', label: 'Splits', active: route.name === 'splits' },
    { path: '#/tips', label: 'Tips', active: route.name === 'tips' },
    { path: '#/activity', label: 'Activity', active: route.name === 'activity' },
  ];
  return (
    <header className="site-header">
      <a href="#/" className="brand" onClick={(e) => { e.preventDefault(); navigate('/'); }}>
        <span className="brand-mark">◈</span>
        <span className="brand-name">Aevum Till</span>
        <span className="brand-net">Aevum testnet</span>
      </a>
      <nav className="site-nav">
        {links.map((l) => (
          <a
            key={l.path}
            href={l.path}
            className={l.active ? 'nav-link active' : 'nav-link'}
            onClick={(e) => { e.preventDefault(); navigate(l.path.slice(1)); }}
          >
            {l.label}
          </a>
        ))}
      </nav>
      <div className="wallet-box">
        {wallet.address ? (
          <>
            <span className="network-badge" title={`Chain ID ${wallet.chainId}`}>
              {wallet.onAevum ? '● Aevum 44005' : `● Chain ${wallet.chainId || '?'}`}
            </span>
            <span className="balance-chip" title="tUSD8 balance">
              {wallet.balances ? `${fmtTusd8(wallet.balances.tusd8)} tUSD8` : '…'}
            </span>
            <span className="balance-chip subtle" title="tQDAY (gas) balance">
              {wallet.balances ? `${fmtTqday(wallet.balances.tqday)} tQDAY` : '…'}
            </span>
            <span className="address-chip">{shortAddr(wallet.address)}</span>
          </>
        ) : (
          <button type="button" className="btn btn-primary" onClick={() => void wallet.connect()} disabled={wallet.connecting}>
            {wallet.connecting ? 'Connecting…' : 'Connect wallet'}
          </button>
        )}
      </div>
    </header>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const wallet = useWallet();
  return (
    <div className="page">
      <Header route={parseHash(window.location.hash)} />
      {!HUB_DEPLOYED && (
        <div className="notice notice-warn page-banner">
          <strong>Contracts not deployed yet.</strong> This build is wired to QDay Aevum testnet
          (chain 44005) and activates automatically once the PayHub contract is deployed and the
          app is rebuilt with its address. Wallet connection and balances work now.
        </div>
      )}
      {wallet.address && !wallet.onAevum && (
        <div className="notice notice-warn page-banner">
          Your wallet is on chain {wallet.chainId || 'unknown'} — switch to QDay Aevum (44005) to
          use Aevum Till.{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void ensureAevumNetwork().then(() => wallet.refresh())}>
            Switch network
          </button>
        </div>
      )}
      {wallet.error && <div className="notice notice-error page-banner">{wallet.error}</div>}
      <main className="main">{children}</main>
      <footer className="site-footer">
        <span>
          Aevum Till runs on QDay Aevum testnet with test tokens only — nothing here has real value.
        </span>
        <span className="footer-links">
          <a href={FAUCET_URL} target="_blank" rel="noreferrer">Faucet</a>
          <a href="https://explorer-test.qday.info" target="_blank" rel="noreferrer">Explorer</a>
          <a href="https://qday.io/build" target="_blank" rel="noreferrer">Build on QDay</a>
        </span>
      </footer>
    </div>
  );
}

export default function App() {
  const wallet = useWalletState();
  const route = useRoute();
  return (
    <WalletContext.Provider value={wallet}>
      <Shell>
        {route.name === 'home' && <HomeView />}
        {route.name === 'dashboard' && <DashboardView />}
        {route.name === 'checkout' && <CheckoutView linkId={route.linkId} />}
        {route.name === 'send' && <SendView />}
        {route.name === 'splits' && <SplitsView />}
        {route.name === 'tips' && <TipsView />}
        {route.name === 'activity' && <ActivityView />}
      </Shell>
    </WalletContext.Provider>
  );
}
