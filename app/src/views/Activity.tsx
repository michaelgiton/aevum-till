import { useCallback, useEffect, useState } from 'react';
import { useWallet } from '../App';
import { HUB_ADDRESS, HUB_DEPLOYED } from '../config';
import { fmtTusd8, shortAddr } from '../lib/format';
import { readActivity, type ActivityItem } from '../lib/hub';
import { humanizeError } from '../lib/web3';
import { AddressLink, EmptyState, Notice, Spinner, TxLink } from '../components/ui';

type Direction = 'in' | 'out' | 'self';

function directionOf(entry: ActivityItem, me: string): Direction {
  const fromMe = entry.from.toLowerCase() === me;
  const toMe = entry.to.toLowerCase() === me;
  if (fromMe && toMe) return 'self';
  if (fromMe) return 'out';
  return 'in';
}

function kindLabel(entry: ActivityItem, direction: Direction): string {
  switch (entry.kind) {
    case 'LinkPaid':
      return direction === 'out' ? 'Link payment sent' : 'Payment received (link)';
    case 'PaymentSent':
      return direction === 'out' ? 'Payment sent' : direction === 'in' ? 'Payment received' : 'Payment to self';
    case 'SharePaid':
      return 'Split share paid';
    case 'SplitSettled':
      return 'Split settled to you';
    default:
      return entry.kind;
  }
}

export function ActivityView() {
  const wallet = useWallet();
  const [entries, setEntries] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!wallet.address || !HUB_DEPLOYED) return;
    setLoading(true);
    setLoadError(null);
    try {
      setEntries(await readActivity(wallet.address));
    } catch (err) {
      setLoadError(humanizeError(err));
    } finally {
      setLoading(false);
    }
  }, [wallet.address]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!wallet.address) {
    return (
      <div className="page-head">
        <h1>Activity</h1>
        <Notice kind="info">
          Connect your wallet to see your payment history, read straight from the chain.{' '}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void wallet.connect()}>
            Connect wallet
          </button>
        </Notice>
      </div>
    );
  }

  const me = wallet.address.toLowerCase();
  const hub = HUB_ADDRESS.toLowerCase();

  return (
    <div>
      <div className="page-head">
        <h1>Activity</h1>
        <p className="page-sub">
          Your payments, shares, and settlements — read from PayHub events on-chain. No
          account, no database.
        </p>
      </div>

      <div className="section-head">
        <h2>Recent events</h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()} disabled={loading}>
          Refresh
        </button>
      </div>

      {loading && <p><Spinner /> Reading events…</p>}
      {loadError && <Notice kind="error">{loadError}</Notice>}
      {!loading && !loadError && entries.length === 0 && (
        <EmptyState
          title="No activity yet"
          body="Payments you send or receive through Aevum Till will appear here, with their memos and receipts."
        />
      )}

      <ul className="activity-list">
        {entries.map((entry, i) => {
          const direction = directionOf(entry, me);
          const counterparty = direction === 'out' ? entry.to : entry.from;
          const isHub = counterparty.toLowerCase() === hub;
          const splitRef = entry.splitId !== undefined ? `split #${entry.splitId.toString()}` : null;
          const linkRef = entry.linkId !== undefined ? `link #${entry.linkId.toString()}` : null;
          return (
            <li key={`${entry.txHash}-${i}`} className="card activity-row">
              <div className="activity-main">
                <p className="activity-kind">
                  {direction === 'in' ? '↓ ' : direction === 'out' ? '↑ ' : '• '}
                  {kindLabel(entry, direction)}
                </p>
                {entry.memo && <p className="activity-memo">“{entry.memo}”</p>}
                <p className="activity-meta">
                  {direction !== 'self' && !isHub && (
                    <>
                      {direction === 'in' ? 'From ' : 'To '}
                      <AddressLink address={counterparty} /> ·{' '}
                    </>
                  )}
                  {isHub && splitRef && <>{splitRef} · </>}
                  {linkRef && <>{linkRef} · </>}
                  <TxLink hash={entry.txHash} label={shortAddr(entry.txHash)} />
                  {' · '}block {entry.blockNumber.toString()}
                </p>
              </div>
              <p className={`activity-amount ${direction === 'in' ? 'in' : direction === 'out' ? 'out' : ''}`}>
                {direction === 'in' ? '+' : direction === 'out' ? '−' : ''}
                {fmtTusd8(entry.amount)} tUSD8
              </p>
            </li>
          );
        })}
      </ul>

      <p className="fine-print">
        Activity scans the last ~60,000 blocks in chunks. Very old events may fall outside
        the window; the full history is always available on the explorer.
      </p>
    </div>
  );
}
