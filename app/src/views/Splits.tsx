import { useCallback, useEffect, useState } from 'react';
import { isAddress, type Address } from 'viem';
import { useWallet } from '../App';
import { HUB_DEPLOYED } from '../config';
import { fmtCountdown, fmtDateTime, fmtTusd8, parseTusd8, shortAddr } from '../lib/format';
import {
  cancelSplitTx,
  createSplitTx,
  payShareTx,
  readParticipantSplits,
  readShare,
  readSplit,
  readSplitParticipants,
  refundShareTx,
  settleSplitTx,
  type ShareData,
  type SplitData,
} from '../lib/hub';
import { ensureAllowance, humanizeError } from '../lib/web3';
import { AddressLink, EmptyState, Notice, Pill, Spinner, TxLink } from '../components/ui';

const DEADLINE_OPTIONS = [
  { label: '24 hours', seconds: 86400 },
  { label: '48 hours', seconds: 172800 },
  { label: '7 days', seconds: 604800 },
  { label: '30 days', seconds: 2592000 },
];

interface ParticipantRow {
  address: string;
  amount: string;
}

function splitStatus(split: SplitData): { label: string; tone: 'ok' | 'warn' | 'bad' | 'muted' } {
  const now = Math.floor(Date.now() / 1000);
  if (split.cancelled) return { label: 'Cancelled', tone: 'bad' };
  if (split.settled) return { label: 'Settled', tone: 'ok' };
  if (Number(split.deadline) <= now) return { label: 'Deadline passed', tone: 'warn' };
  if (split.funded === split.total) return { label: 'Fully funded — ready to settle', tone: 'ok' };
  return { label: 'Collecting', tone: 'muted' };
}

function SplitCard({
  initial,
  me,
  onChanged,
}: {
  initial: SplitData;
  me: Address;
  onChanged: () => void;
}) {
  const splitId = initial.id;
  const [split, setSplit] = useState<SplitData>(initial);
  const [participants, setParticipants] = useState<Address[]>([]);
  const [shares, setShares] = useState<ShareData[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastHash, setLastHash] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, parts] = await Promise.all([readSplit(splitId), readSplitParticipants(splitId)]);
      const sh = await Promise.all(parts.map((p) => readShare(splitId, p)));
      setSplit(s);
      setParticipants(parts);
      setShares(sh);
    } catch (err) {
      setError(humanizeError(err));
    } finally {
      setLoading(false);
    }
  }, [splitId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(kind: 'pay' | 'settle' | 'refund' | 'cancel') {
    setError(null);
    setLastHash(null);
    setBusy(kind);
    try {
      let hash: string;
      if (kind === 'pay') {
        const myIdx = participants.findIndex((p) => p.toLowerCase() === me.toLowerCase());
        const myShare = myIdx >= 0 ? shares[myIdx] : undefined;
        if (!myShare) throw new Error('You are not a participant in this split.');
        await ensureAllowance(me, myShare.share, () => undefined);
        hash = await payShareTx(me, splitId);
      } else if (kind === 'settle') {
        hash = await settleSplitTx(me, splitId);
      } else if (kind === 'refund') {
        hash = await refundShareTx(me, splitId);
      } else {
        hash = await cancelSplitTx(me, splitId);
      }
      setLastHash(hash);
      await load();
      onChanged();
    } catch (err) {
      setError(humanizeError(err));
    } finally {
      setBusy(null);
    }
  }

  if (loading) {
    return (
      <article className="card">
        <p><Spinner /> Loading split…</p>
      </article>
    );
  }

  const status = splitStatus(split);
  const now = Math.floor(Date.now() / 1000);
  const pastDeadline = Number(split.deadline) <= now;
  const myIndex = participants.findIndex((p) => p.toLowerCase() === me.toLowerCase());
  const myShare = myIndex >= 0 ? shares[myIndex] : null;
  const isOrganizer = split.organizer.toLowerCase() === me.toLowerCase();
  const canPay = myShare !== null && !myShare.paid && !split.settled && !split.cancelled && !pastDeadline;
  const canSettle = !split.settled && !split.cancelled && split.funded === split.total;
  const canRefund = myShare !== null && myShare.paid && !myShare.refunded && !split.settled && (split.cancelled || pastDeadline);
  const canCancel = isOrganizer && !split.settled && !split.cancelled;
  const progress = split.total === 0n ? 0 : Number((split.funded * 100n) / split.total);

  return (
    <article className="card split-card">
      <div className="split-head">
        <div>
          <p className="link-memo">{split.memo || 'Bill split'}</p>
          <p className="link-meta">
            #{split.id.toString()} · organizer <AddressLink address={split.organizer} /> · payee{' '}
            <AddressLink address={split.payee} />
          </p>
        </div>
        <Pill tone={status.tone}>{status.label}</Pill>
      </div>

      <div className="progress">
        <div className="progress-bar" style={{ width: `${progress}%` }} />
      </div>
      <p className="link-meta">
        {fmtTusd8(split.funded)} / {fmtTusd8(split.total)} tUSD8 funded · deadline{' '}
        {fmtCountdown(Number(split.deadline))} ({fmtDateTime(Number(split.deadline))})
      </p>

      <ul className="share-list">
        {participants.map((p, i) => (
          <li key={p} className="share-row">
            <span>{shortAddr(p)}{p.toLowerCase() === me.toLowerCase() ? ' (you)' : ''}</span>
            <span>{fmtTusd8(shares[i]?.share ?? 0n)} tUSD8</span>
            <span className={shares[i]?.paid ? 'paid-mark' : 'unpaid-mark'}>
              {shares[i]?.refunded ? '↩ refunded' : shares[i]?.paid ? '✓ paid' : 'pending'}
            </span>
          </li>
        ))}
      </ul>

      {error && <Notice kind="error">{error}</Notice>}
      {lastHash && (
        <Notice kind="ok">
          Done. Transaction: <TxLink hash={lastHash} />
        </Notice>
      )}

      <div className="btn-row">
        {canPay && myShare && (
          <button type="button" className="btn btn-primary btn-sm" disabled={busy !== null} onClick={() => void act('pay')}>
            {busy === 'pay' ? 'Paying…' : `Pay my share (${fmtTusd8(myShare.share)} tUSD8)`}
          </button>
        )}
        {canSettle && (
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} onClick={() => void act('settle')}>
            {busy === 'settle' ? 'Settling…' : 'Settle to payee'}
          </button>
        )}
        {canRefund && (
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} onClick={() => void act('refund')}>
            {busy === 'refund' ? 'Refunding…' : 'Refund my share'}
          </button>
        )}
        {canCancel && (
          <button type="button" className="btn btn-danger btn-sm" disabled={busy !== null} onClick={() => void act('cancel')}>
            {busy === 'cancel' ? 'Cancelling…' : 'Cancel split'}
          </button>
        )}
      </div>
    </article>
  );
}

export function SplitsView() {
  const wallet = useWallet();
  const [splits, setSplits] = useState<SplitData[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [payee, setPayee] = useState('');
  const [memo, setMemo] = useState('');
  const [deadlineSeconds, setDeadlineSeconds] = useState(86400);
  const [rows, setRows] = useState<ParticipantRow[]>([
    { address: '', amount: '' },
    { address: '', amount: '' },
  ]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdHash, setCreatedHash] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!wallet.address || !HUB_DEPLOYED) return;
    setLoading(true);
    setLoadError(null);
    try {
      setSplits(await readParticipantSplits(wallet.address));
    } catch (err) {
      setLoadError(humanizeError(err));
    } finally {
      setLoading(false);
    }
  }, [wallet.address]);

  useEffect(() => {
    void load();
  }, [load]);

  const total = rows.reduce((sum, r) => {
    const p = parseTusd8(r.amount);
    return p === null ? sum : sum + p;
  }, 0n);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!wallet.address) return;
    setCreateError(null);
    setCreatedHash(null);
    if (!isAddress(payee.trim())) {
      setCreateError('Enter a valid payee address.');
      return;
    }
    if (rows.length === 0 || rows.length > 50) {
      setCreateError('A split needs between 1 and 50 participants.');
      return;
    }
    const addrs: Address[] = [];
    const amounts: bigint[] = [];
    const seen = new Set<string>();
    for (const r of rows) {
      if (!isAddress(r.address.trim())) {
        setCreateError(`“${r.address.trim() || '(empty)'}” is not a valid address.`);
        return;
      }
      const key = r.address.trim().toLowerCase();
      if (seen.has(key)) {
        setCreateError('Each participant can appear only once.');
        return;
      }
      seen.add(key);
      const p = parseTusd8(r.amount);
      if (p === null || p === 0n) {
        setCreateError('Every share must be greater than zero.');
        return;
      }
      addrs.push(r.address.trim() as Address);
      amounts.push(p);
    }
    if (memo.length > 280) {
      setCreateError('Memo is too long — 280 characters max.');
      return;
    }
    const deadline = BigInt(Math.floor(Date.now() / 1000) + deadlineSeconds);
    setCreating(true);
    try {
      const hash = await createSplitTx(
        wallet.address,
        payee.trim() as Address,
        addrs,
        amounts,
        memo.trim(),
        deadline,
      );
      setCreatedHash(hash);
      setPayee('');
      setMemo('');
      setRows([
        { address: '', amount: '' },
        { address: '', amount: '' },
      ]);
      await load();
    } catch (err) {
      setCreateError(humanizeError(err));
    } finally {
      setCreating(false);
    }
  }

  if (!wallet.address) {
    return (
      <div className="page-head">
        <h1>Bill splits</h1>
        <Notice kind="info">
          Connect your wallet to create and join bill splits.{' '}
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
        <h1>Bill splits</h1>
        <p className="page-sub">
          Collect exact shares from a group. When everyone has paid, anyone can settle and
          the full total goes to the payee. If the deadline passes unfunded, everyone who
          paid can refund their share.
        </p>
      </div>

      <section className="card">
        <h2>Create a split</h2>
        <form onSubmit={onCreate} className="form">
          <label className="field">
            <span className="field-label">Payee — who receives the total?</span>
            <input
              type="text"
              placeholder="0x…"
              value={payee}
              onChange={(e) => setPayee(e.target.value)}
              disabled={creating || !HUB_DEPLOYED}
            />
          </label>
          <label className="field">
            <span className="field-label">Memo — what is this split for?</span>
            <input
              type="text"
              placeholder="e.g. Dinner at Mario's"
              value={memo}
              maxLength={280}
              onChange={(e) => setMemo(e.target.value)}
              disabled={creating || !HUB_DEPLOYED}
            />
          </label>
          <label className="field">
            <span className="field-label">Deadline</span>
            <select
              value={deadlineSeconds}
              onChange={(e) => setDeadlineSeconds(Number(e.target.value))}
              disabled={creating || !HUB_DEPLOYED}
            >
              {DEADLINE_OPTIONS.map((o) => (
                <option key={o.seconds} value={o.seconds}>{o.label}</option>
              ))}
            </select>
          </label>

          <div className="field">
            <span className="field-label">Participants &amp; shares</span>
            {rows.map((row, i) => (
              <div key={i} className="split-row">
                <input
                  type="text"
                  placeholder="0x… address"
                  value={row.address}
                  onChange={(e) =>
                    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, address: e.target.value } : r)))
                  }
                  disabled={creating || !HUB_DEPLOYED}
                />
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="tUSD8"
                  value={row.amount}
                  onChange={(e) =>
                    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, amount: e.target.value } : r)))
                  }
                  disabled={creating || !HUB_DEPLOYED}
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={rows.length <= 1 || creating}
                  onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={rows.length >= 50 || creating}
              onClick={() => setRows((rs) => [...rs, { address: '', amount: '' }])}
            >
              + Add participant
            </button>
          </div>

          <p className="total-line">Total: {fmtTusd8(total)} tUSD8</p>
          {createError && <Notice kind="error">{createError}</Notice>}
          <button type="submit" className="btn btn-primary" disabled={creating || !HUB_DEPLOYED || !wallet.onAevum}>
            {creating ? 'Creating…' : 'Create split'}
          </button>
        </form>
        {createdHash && (
          <Notice kind="ok">
            Split created. Transaction: <TxLink hash={createdHash} />
          </Notice>
        )}
      </section>

      <section>
        <div className="section-head">
          <h2>My splits</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()} disabled={loading}>
            Refresh
          </button>
        </div>
        {loading && <p><Spinner /> Loading splits…</p>}
        {loadError && <Notice kind="error">{loadError}</Notice>}
        {!loading && !loadError && splits.length === 0 && (
          <EmptyState
            title="No splits yet"
            body="Create a split above, or ask a friend to add your address to theirs — it will show up here."
          />
        )}
        <div className="split-list">
          {splits.map((s) => (
            <SplitCard key={s.id.toString()} initial={s} me={wallet.address!} onChanged={() => void load()} />
          ))}
        </div>
      </section>
    </div>
  );
}
