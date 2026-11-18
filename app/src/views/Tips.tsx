import { useState } from 'react';
import { isAddress, type Address } from 'viem';
import { useWallet } from '../App';
import { HUB_DEPLOYED } from '../config';
import { fmtTusd8, parseTusd8 } from '../lib/format';
import { createLinkTx, payTx, readMerchantLinks } from '../lib/hub';
import { ensureAllowance, humanizeError } from '../lib/web3';
import { QRCodeCanvas } from '../components/QRCode';
import { CopyButton, Notice, Spinner, TxLink } from '../components/ui';

function tipUrl(linkId: bigint): string {
  return `${window.location.origin}${window.location.pathname}#/pay/${linkId}`;
}

export function TipsView() {
  const wallet = useWallet();

  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sentHash, setSentHash] = useState<string | null>(null);

  const [tipLinkId, setTipLinkId] = useState<bigint | null>(null);
  const [tipLinkBusy, setTipLinkBusy] = useState(false);
  const [tipLinkError, setTipLinkError] = useState<string | null>(null);
  const [tipLinkHash, setTipLinkHash] = useState<string | null>(null);

  async function onTip(e: React.FormEvent) {
    e.preventDefault();
    if (!wallet.address) return;
    setError(null);
    setSentHash(null);
    if (!isAddress(to.trim())) {
      setError('Enter a valid wallet address.');
      return;
    }
    const parsed = parseTusd8(amount);
    if (parsed === null || parsed === 0n) {
      setError('Enter a valid tip amount greater than zero.');
      return;
    }
    if (message.length > 280) {
      setError('Message is too long — 280 characters max.');
      return;
    }
    setBusy(true);
    try {
      setStatus('Checking tUSD8 allowance…');
      await ensureAllowance(wallet.address, parsed, (m) => setStatus(m));
      setStatus('Sending tip…');
      const hash = await payTx(wallet.address, to.trim() as Address, parsed, message.trim());
      setSentHash(hash);
      setAmount('');
      setMessage('');
      await wallet.refresh();
    } catch (err) {
      setError(humanizeError(err));
    } finally {
      setBusy(false);
      setStatus('');
    }
  }

  async function onCreateTipLink() {
    if (!wallet.address) return;
    setTipLinkError(null);
    setTipLinkHash(null);
    setTipLinkId(null);
    setTipLinkBusy(true);
    try {
      // Any-amount link, no expiry, unlimited uses — a standing tip jar.
      const hash = await createLinkTx(wallet.address, 0n, 'Tip', 0n, 0n);
      setTipLinkHash(hash);
      // The new link is the merchant's most recent one.
      const links = await readMerchantLinks(wallet.address);
      setTipLinkId(links[0]?.id ?? null);
    } catch (err) {
      setTipLinkError(humanizeError(err));
    } finally {
      setTipLinkBusy(false);
    }
  }

  return (
    <div>
      <div className="page-head">
        <h1>Tips</h1>
        <p className="page-sub">
          Tip anyone for their work — or share a tip link so anyone can tip you, any amount,
          any time.
        </p>
      </div>

      <div className="two-col">
        <section className="card">
          <h2>Send a tip</h2>
          <form onSubmit={onTip} className="form">
            <label className="field">
              <span className="field-label">Recipient address</span>
              <input
                type="text"
                placeholder="0x…"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                disabled={busy || !HUB_DEPLOYED}
              />
            </label>
            <label className="field">
              <span className="field-label">
                Amount (tUSD8)
                {wallet.balances && (
                  <span className="field-hint-inline"> · balance {fmtTusd8(wallet.balances.tusd8)}</span>
                )}
              </span>
              <input
                type="text"
                inputMode="decimal"
                placeholder="e.g. 2.50"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                disabled={busy || !HUB_DEPLOYED}
              />
            </label>
            <label className="field">
              <span className="field-label">Message (optional)</span>
              <input
                type="text"
                placeholder="e.g. Loved the tutorial!"
                value={message}
                maxLength={280}
                onChange={(e) => setMessage(e.target.value)}
                disabled={busy || !HUB_DEPLOYED}
              />
            </label>
            {error && <Notice kind="error">{error}</Notice>}
            {status && (
              <p className="status-line">
                <Spinner /> {status}
              </p>
            )}
            {!wallet.address ? (
              <button type="button" className="btn btn-primary" onClick={() => void wallet.connect()}>
                Connect wallet to tip
              </button>
            ) : (
              <button type="submit" className="btn btn-primary" disabled={busy || !HUB_DEPLOYED || !wallet.onAevum}>
                {busy ? 'Sending…' : 'Send tip'}
              </button>
            )}
          </form>
          {sentHash && (
            <Notice kind="ok">
              Tip sent. Transaction: <TxLink hash={sentHash} />
            </Notice>
          )}
        </section>

        <section className="card">
          <h2>Your tip link</h2>
          <p>
            A standing tip jar: anyone who opens your link can pay any amount, with no
            expiry and no use limit. Put it in your bio, your stream overlay, or your
            README.
          </p>
          {tipLinkError && <Notice kind="error">{tipLinkError}</Notice>}
          {tipLinkId !== null && (
            <div className="tip-link-box">
              <QRCodeCanvas value={tipUrl(tipLinkId)} />
              <p className="mono-link break-all">{tipUrl(tipLinkId)}</p>
              <div className="btn-row">
                <CopyButton text={tipUrl(tipLinkId)} label="Copy tip link" />
                <a className="btn btn-secondary btn-sm" href={`#/pay/${tipLinkId}`}>Open checkout</a>
              </div>
              {tipLinkHash && (
                <p className="fine-print">
                  Created in <TxLink hash={tipLinkHash} />
                </p>
              )}
            </div>
          )}
          {!wallet.address ? (
            <button type="button" className="btn btn-secondary" onClick={() => void wallet.connect()}>
              Connect wallet
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={tipLinkBusy || !HUB_DEPLOYED || !wallet.onAevum}
              onClick={() => void onCreateTipLink()}
            >
              {tipLinkBusy ? 'Creating…' : tipLinkId !== null ? 'Create another tip link' : 'Create my tip link'}
            </button>
          )}
          <p className="fine-print">
            Tip links are payment links with any amount and no limits — manage them from
            the <a href="#/dashboard">dashboard</a>.
          </p>
        </section>
      </div>
    </div>
  );
}
