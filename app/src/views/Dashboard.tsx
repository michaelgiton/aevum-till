import { useCallback, useEffect, useState } from 'react';
import { useWallet } from '../App';
import { HUB_DEPLOYED } from '../config';
import { fmtCountdown, fmtDateTime, fmtTusd8, parseTusd8, shortAddr } from '../lib/format';
import { cancelLinkTx, createLinkTx, readMerchantLinks, type LinkData } from '../lib/hub';
import { humanizeError } from '../lib/web3';
import { QRCodeCanvas } from '../components/QRCode';
import { CopyButton, EmptyState, Notice, Pill, Spinner, TxLink } from '../components/ui';

const EXPIRY_OPTIONS = [
  { label: 'No expiry', seconds: 0 },
  { label: '1 hour', seconds: 3600 },
  { label: '24 hours', seconds: 86400 },
  { label: '7 days', seconds: 604800 },
  { label: '30 days', seconds: 2592000 },
];

const USES_OPTIONS = [
  { label: 'Single use', value: 1n },
  { label: '5 uses', value: 5n },
  { label: '10 uses', value: 10n },
  { label: 'Unlimited', value: 0n },
];

function checkoutUrl(linkId: bigint): string {
  return `${window.location.origin}${window.location.pathname}#/pay/${linkId}`;
}

function linkStatus(link: LinkData): { label: string; tone: 'ok' | 'warn' | 'bad' | 'muted' } {
  const now = Math.floor(Date.now() / 1000);
  if (link.cancelled) return { label: 'Cancelled', tone: 'bad' };
  if (link.expiry !== 0n && Number(link.expiry) <= now) return { label: 'Expired', tone: 'warn' };
  if (link.maxUses !== 0n && link.uses >= link.maxUses) return { label: 'Fully used', tone: 'muted' };
  return { label: 'Active', tone: 'ok' };
}

export function DashboardView() {
  const wallet = useWallet();
  const [links, setLinks] = useState<LinkData[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [expirySeconds, setExpirySeconds] = useState(0);
  const [maxUses, setMaxUses] = useState<bigint>(1n);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdHash, setCreatedHash] = useState<string | null>(null);
  const [newLink, setNewLink] = useState<LinkData | null>(null);
  const [cancelling, setCancelling] = useState<bigint | null>(null);

  const load = useCallback(async () => {
    if (!wallet.address || !HUB_DEPLOYED) return;
    setLoading(true);
    setLoadError(null);
    try {
      setLinks(await readMerchantLinks(wallet.address));
    } catch (err) {
      setLoadError(humanizeError(err));
    } finally {
      setLoading(false);
    }
  }, [wallet.address]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!wallet.address) return;
    setCreateError(null);
    setCreatedHash(null);
    setNewLink(null);
    const parsed = amount.trim() === '' ? 0n : parseTusd8(amount);
    if (parsed === null) {
      setCreateError('Enter a valid amount (up to 6 decimals), or leave it empty for “any amount”.');
      return;
    }
    if (memo.length > 280) {
      setCreateError('Memo is too long — 280 characters max.');
      return;
    }
    const expiry = expirySeconds === 0 ? 0n : BigInt(Math.floor(Date.now() / 1000) + expirySeconds);
    setCreating(true);
    try {
      const hash = await createLinkTx(wallet.address, parsed, memo.trim(), expiry, maxUses);
      setCreatedHash(hash);
      await load();
      const fresh = await readMerchantLinks(wallet.address);
      setNewLink(fresh[0] ?? null);
      setAmount('');
      setMemo('');
    } catch (err) {
      setCreateError(humanizeError(err));
    } finally {
      setCreating(false);
    }
  }

  async function onCancel(link: LinkData) {
    if (!wallet.address) return;
    setCancelling(link.id);
    try {
      await cancelLinkTx(wallet.address, link.id);
      await load();
    } catch (err) {
      setCreateError(humanizeError(err));
    } finally {
      setCancelling(null);
    }
  }

  if (!wallet.address) {
    return (
      <div className="page-head">
        <h1>Merchant dashboard</h1>
        <Notice kind="info">
          Connect your wallet to create payment links and see what you have received.{' '}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void wallet.connect()}>
            Connect wallet
          </button>
        </Notice>
      </div>
    );
  }

  return (
    <div>
      <div className="page-head">
        <h1>Merchant dashboard</h1>
        <p className="page-sub">
          Payment links settle instantly to {shortAddr(wallet.address)} — the contract never
          holds your money.
        </p>
      </div>

      <section className="card">
        <h2>Create a payment link</h2>
        <form onSubmit={onCreate} className="form">
          <label className="field">
            <span className="field-label">Amount (tUSD8) — leave empty for “any amount”</span>
            <input
              type="text"
              inputMode="decimal"
              placeholder="e.g. 25.50"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={creating || !HUB_DEPLOYED}
            />
          </label>
          <label className="field">
            <span className="field-label">Memo — what is this payment for?</span>
            <input
              type="text"
              placeholder="e.g. Coffee order #42"
              value={memo}
              maxLength={280}
              onChange={(e) => setMemo(e.target.value)}
              disabled={creating || !HUB_DEPLOYED}
            />
          </label>
          <div className="form-row">
            <label className="field">
              <span className="field-label">Expires</span>
              <select
                value={expirySeconds}
                onChange={(e) => setExpirySeconds(Number(e.target.value))}
                disabled={creating || !HUB_DEPLOYED}
              >
                {EXPIRY_OPTIONS.map((o) => (
                  <option key={o.seconds} value={o.seconds}>{o.label}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Uses</span>
              <select
                value={maxUses.toString()}
                onChange={(e) => setMaxUses(BigInt(e.target.value))}
                disabled={creating || !HUB_DEPLOYED}
              >
                {USES_OPTIONS.map((o) => (
                  <option key={o.value.toString()} value={o.value.toString()}>{o.label}</option>
                ))}
              </select>
            </label>
          </div>
          {createError && <Notice kind="error">{createError}</Notice>}
          <button type="submit" className="btn btn-primary" disabled={creating || !HUB_DEPLOYED || !wallet.onAevum}>
            {creating ? 'Creating…' : 'Create link'}
          </button>
          {!wallet.onAevum && <span className="field-hint">Switch to QDay Aevum to create links.</span>}
        </form>
        {createdHash && (
          <Notice kind="ok">
            Link created. Transaction: <TxLink hash={createdHash} />
          </Notice>
        )}
      </section>

      {newLink && (
        <section className="card highlight-card">
          <h2>Your new link is live</h2>
          <div className="link-share">
            <QRCodeCanvas value={checkoutUrl(newLink.id)} />
            <div className="link-share-body">
              <p className="link-memo">{newLink.memo || 'Payment link'}</p>
              <p className="link-amount">
                {newLink.amount === 0n ? 'Any amount' : `${fmtTusd8(newLink.amount)} tUSD8`}
              </p>
              <p className="mono-link break-all">{checkoutUrl(newLink.id)}</p>
              <div className="btn-row">
                <CopyButton text={checkoutUrl(newLink.id)} label="Copy link" />
                <a className="btn btn-secondary btn-sm" href={`#/pay/${newLink.id}`}>Open checkout</a>
              </div>
            </div>
          </div>
        </section>
      )}

      <section>
        <div className="section-head">
          <h2>Your links</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()} disabled={loading}>
            Refresh
          </button>
        </div>
        {loading && <p><Spinner /> Loading links…</p>}
        {loadError && <Notice kind="error">{loadError}</Notice>}
        {!loading && !loadError && links.length === 0 && (
          <EmptyState
            title="No links yet"
            body="Create your first payment link above — it takes one transaction and no approval."
          />
        )}
        <div className="link-list">
          {links.map((link) => {
            const status = linkStatus(link);
            const cancellable =
              !link.cancelled && !(link.maxUses !== 0n && link.uses >= link.maxUses);
            return (
              <article key={link.id.toString()} className="card link-card">
                <div className="link-card-main">
                  <p className="link-memo">{link.memo || 'Payment link'}</p>
                  <p className="link-amount">
                    {link.amount === 0n ? 'Any amount' : `${fmtTusd8(link.amount)} tUSD8`}
                  </p>
                  <p className="link-meta">
                    Uses: {link.uses.toString()}
                    {link.maxUses === 0n ? ' (unlimited)' : ` / ${link.maxUses.toString()}`}
                    {link.expiry !== 0n && (
                      <> · {fmtCountdown(Number(link.expiry))} ({fmtDateTime(Number(link.expiry))})</>
                    )}
                  </p>
                  <div className="btn-row">
                    <Pill tone={status.tone}>{status.label}</Pill>
                    <a className="btn btn-ghost btn-sm" href={`#/pay/${link.id}`}>Checkout</a>
                    <CopyButton text={checkoutUrl(link.id)} label="Copy link" />
                    {cancellable && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={cancelling === link.id}
                        onClick={() => void onCancel(link)}
                      >
                        {cancelling === link.id ? 'Cancelling…' : 'Cancel link'}
                      </button>
                    )}
                  </div>
                </div>
                <QRCodeCanvas value={checkoutUrl(link.id)} size={112} />
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
