import { useCallback, useEffect, useState } from 'react';
import { useWallet } from '../App';
import { HUB_DEPLOYED } from '../config';
import { fmtCountdown, fmtDateTime, fmtTusd8, parseTusd8 } from '../lib/format';
import { payLinkTx, readLink, type LinkData } from '../lib/hub';
import { ensureAllowance, humanizeError } from '../lib/web3';
import { AddressLink, Notice, Pill, Spinner, TxLink } from '../components/ui';

type Step = 'idle' | 'approving' | 'paying' | 'done';

export function CheckoutView({ linkId }: { linkId: string }) {
  const wallet = useWallet();
  const [link, setLink] = useState<LinkData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [customAmount, setCustomAmount] = useState('');
  const [step, setStep] = useState<Step>('idle');
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [paidHash, setPaidHash] = useState<string | null>(null);
  const [paidAmount, setPaidAmount] = useState<bigint | null>(null);

  const load = useCallback(async () => {
    if (!HUB_DEPLOYED) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      setLink(await readLink(BigInt(linkId)));
    } catch (err) {
      setLoadError(humanizeError(err));
    } finally {
      setLoading(false);
    }
  }, [linkId]);

  useEffect(() => {
    void load();
  }, [load]);

  const now = Math.floor(Date.now() / 1000);
  const expired = link !== null && link.expiry !== 0n && Number(link.expiry) <= now;
  const fullyUsed = link !== null && link.maxUses !== 0n && link.uses >= link.maxUses;
  const payable = link !== null && !link.cancelled && !expired && !fullyUsed;

  const amountToPay: bigint | null =
    link === null ? null : link.amount !== 0n ? link.amount : parseTusd8(customAmount);

  async function onPay() {
    if (!wallet.address || !link || amountToPay === null || amountToPay === 0n) return;
    setError(null);
    try {
      setStep('approving');
      setStatus('Checking tUSD8 allowance…');
      await ensureAllowance(wallet.address, amountToPay, (m) => setStatus(m));
      setStep('paying');
      setStatus('Sending payment…');
      const hash = await payLinkTx(wallet.address, link.id, amountToPay);
      setPaidHash(hash);
      setPaidAmount(amountToPay);
      setStep('done');
      setStatus('');
      await wallet.refresh();
      await load();
    } catch (err) {
      setError(humanizeError(err));
      setStep('idle');
      setStatus('');
    }
  }

  if (loading) {
    return <p><Spinner /> Loading payment link…</p>;
  }

  if (!HUB_DEPLOYED) {
    return (
      <Notice kind="warn">
        The PayHub contract is not deployed yet, so checkout is not live. This page will
        activate automatically once the contract is deployed.
      </Notice>
    );
  }

  if (loadError || !link) {
    return (
      <Notice kind="error">
        Could not load this payment link. It may not exist, or the network may be unreachable.
        {loadError ? ` (${loadError})` : ''}
      </Notice>
    );
  }

  if (step === 'done' && paidHash && paidAmount !== null) {
    return (
      <div className="card checkout-card">
        <div className="receipt-badge">✓ Paid</div>
        <h1>{fmtTusd8(paidAmount)} tUSD8 sent</h1>
        <p className="page-sub">
          To <AddressLink address={link.merchant} />
          {link.memo && <> · “{link.memo}”</>}
        </p>
        <p>
          Transaction: <TxLink hash={paidHash} />
        </p>
        <p className="fine-print">
          Settlement was instant — the tUSD8 moved directly to the merchant in this
          transaction. The receipt event is on-chain forever.
        </p>
        <a className="btn btn-secondary" href="#/activity">See your activity</a>
      </div>
    );
  }

  return (
    <div className="card checkout-card">
      <p className="eyebrow">Payment link #{link.id.toString()}</p>
      <h1>{link.memo || 'Payment request'}</h1>
      <p className="page-sub">
        Paying <AddressLink address={link.merchant} />
      </p>

      <div className="amount-display">
        {link.amount !== 0n ? (
          <>
            <span className="amount-big">{fmtTusd8(link.amount)}</span>
            <span className="amount-unit">tUSD8</span>
          </>
        ) : (
          <>
            <label className="field">
              <span className="field-label">Amount (tUSD8) — you choose</span>
              <input
                type="text"
                inputMode="decimal"
                placeholder="e.g. 10.00"
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                disabled={step !== 'idle'}
              />
            </label>
          </>
        )}
      </div>

      <dl className="kv">
        <div>
          <dt>Status</dt>
          <dd>
            {link.cancelled ? (
              <Pill tone="bad">Cancelled</Pill>
            ) : expired ? (
              <Pill tone="warn">Expired</Pill>
            ) : fullyUsed ? (
              <Pill tone="muted">Fully used</Pill>
            ) : (
              <Pill tone="ok">Open</Pill>
            )}
          </dd>
        </div>
        <div>
          <dt>Uses</dt>
          <dd>
            {link.uses.toString()}
            {link.maxUses === 0n ? ' (unlimited)' : ` / ${link.maxUses.toString()}`}
          </dd>
        </div>
        {link.expiry !== 0n && (
          <div>
            <dt>Expires</dt>
            <dd>
              {fmtCountdown(Number(link.expiry))} ({fmtDateTime(Number(link.expiry))})
            </dd>
          </div>
        )}
        {wallet.balances && (
          <div>
            <dt>Your balance</dt>
            <dd>{fmtTusd8(wallet.balances.tusd8)} tUSD8</dd>
          </div>
        )}
      </dl>

      {error && <Notice kind="error">{error}</Notice>}
      {status && (
        <p className="status-line">
          <Spinner /> {status}
        </p>
      )}

      {!wallet.address ? (
        <button type="button" className="btn btn-primary btn-lg" onClick={() => void wallet.connect()}>
          Connect wallet to pay
        </button>
      ) : (
        <button
          type="button"
          className="btn btn-primary btn-lg"
          disabled={!payable || step !== 'idle' || amountToPay === null || amountToPay === 0n || !wallet.onAevum}
          onClick={() => void onPay()}
        >
          {step === 'approving'
            ? 'Approving…'
            : step === 'paying'
              ? 'Paying…'
              : `Pay ${amountToPay !== null && amountToPay > 0n ? `${fmtTusd8(amountToPay)} tUSD8` : ''}`}
        </button>
      )}
      {!payable && (
        <p className="field-hint">
          This link can no longer be paid
          {link.cancelled ? ' — the merchant cancelled it.' : expired ? ' — it expired.' : ' — it reached its use limit.'}
        </p>
      )}
      <p className="fine-print">
        You will be asked to approve exactly this amount of tUSD8 first (least-privilege
        approval), then to confirm the payment. No fees are charged.
      </p>
    </div>
  );
}
