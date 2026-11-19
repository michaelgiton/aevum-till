import { useState } from 'react';
import { isAddress, type Address } from 'viem';
import { useWallet } from '../App';
import { HUB_DEPLOYED } from '../config';
import { fmtTusd8, parseTusd8 } from '../lib/format';
import { payTx } from '../lib/hub';
import { ensureAllowance, humanizeError } from '../lib/web3';
import { Notice, Spinner, TxLink } from '../components/ui';

export function SendView() {
  const wallet = useWallet();
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sentHash, setSentHash] = useState<string | null>(null);
  const [sentAmount, setSentAmount] = useState<bigint | null>(null);
  const [sentTo, setSentTo] = useState('');

  async function onSend(e: React.FormEvent) {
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
      setError('Enter a valid amount greater than zero (up to 6 decimals).');
      return;
    }
    if (wallet.balances && parsed > wallet.balances.tusd8) {
      setError('Amount exceeds your tUSD8 balance.');
      return;
    }
    if (memo.length > 280) {
      setError('Memo is too long — 280 characters max.');
      return;
    }
    setBusy(true);
    try {
      setStatus('Checking tUSD8 allowance…');
      await ensureAllowance(wallet.address, parsed, (m) => setStatus(m));
      setStatus('Sending payment…');
      const hash = await payTx(wallet.address, to.trim() as Address, parsed, memo.trim());
      setSentHash(hash);
      setSentAmount(parsed);
      setSentTo(to.trim());
      setAmount('');
      setMemo('');
      await wallet.refresh();
    } catch (err) {
      setError(humanizeError(err));
    } finally {
      setBusy(false);
      setStatus('');
    }
  }

  return (
    <div>
      <div className="page-head">
        <h1>Send tUSD8</h1>
        <p className="page-sub">
          Send stablecoin to any address with a memo. The memo is stored in an on-chain
          receipt event — a plain token transfer carries no memo, so Aevum Till routes sends
          through the hub to keep the story attached.
        </p>
      </div>
      <section className="card form-card">
        <form onSubmit={onSend} className="form">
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
              placeholder="e.g. 10.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={busy || !HUB_DEPLOYED}
            />
          </label>
          <label className="field">
            <span className="field-label">Memo (optional)</span>
            <input
              type="text"
              placeholder="e.g. Thanks for lunch"
              value={memo}
              maxLength={280}
              onChange={(e) => setMemo(e.target.value)}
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
              Connect wallet to send
            </button>
          ) : (
            <button type="submit" className="btn btn-primary" disabled={busy || !HUB_DEPLOYED || !wallet.onAevum}>
              {busy ? 'Sending…' : 'Send'}
            </button>
          )}
        </form>
        {sentHash && sentAmount !== null && (
          <Notice kind="ok">
            Sent {fmtTusd8(sentAmount)} tUSD8 to {sentTo}. Transaction: <TxLink hash={sentHash} />
          </Notice>
        )}
      </section>
    </div>
  );
}
