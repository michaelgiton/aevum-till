import { FAUCET_URL, HUB_ADDRESS, HUB_DEPLOYED, TUSD8_ADDRESS } from '../config';
import { useWallet } from '../App';
import { AddressLink } from '../components/ui';

export function HomeView() {
  const wallet = useWallet();
  return (
    <div>
      <section className="hero">
        <h1>Take stablecoin payments anywhere.</h1>
        <p className="hero-sub">
          Aevum Till turns tUSD8 on QDay Aevum into payment links, QR checkout, P2P sends,
          bill splits, and tips — one contract, instant settlement, receipts anyone can
          verify on-chain.
        </p>
        <div className="hero-actions">
          {wallet.address ? (
            <>
              <a className="btn btn-primary btn-lg" href="#/dashboard">Create a payment link</a>
              <a className="btn btn-secondary btn-lg" href="#/send">Send tUSD8</a>
            </>
          ) : (
            <button type="button" className="btn btn-primary btn-lg" onClick={() => void wallet.connect()} disabled={wallet.connecting}>
              {wallet.connecting ? 'Connecting…' : 'Connect wallet to start'}
            </button>
          )}
        </div>
        <p className="hero-note">
          Testnet only. Get free tQDAY for gas and tUSD8 for testing from the{' '}
          <a href={FAUCET_URL} target="_blank" rel="noreferrer">faucet</a>.
        </p>
      </section>

      <section className="card-grid">
        <article className="card">
          <h2>🧾 Merchant links</h2>
          <p>
            Create a payment link with an amount and a memo. Share the link or QR code;
            customers pay from any wallet and the tUSD8 settles to you instantly — the
            contract never holds your money.
          </p>
          <a href="#/dashboard" className="card-link">Open dashboard →</a>
        </article>
        <article className="card">
          <h2>💸 Send &amp; tip</h2>
          <p>
            Send tUSD8 to any address with a memo, or tip someone for their work. Every
            payment carries an on-chain receipt event, so the story of the payment is
            never lost.
          </p>
          <a href="#/send" className="card-link">Send money →</a>
        </article>
        <article className="card">
          <h2>🍽️ Bill splits</h2>
          <p>
            Split dinner, rent, or a group gift. Each person pays their exact share into
            the split; when everyone has paid, the total releases to the payee. Unfunded
            splits refund automatically after the deadline.
          </p>
          <a href="#/splits" className="card-link">Split a bill →</a>
        </article>
        <article className="card">
          <h2>🧾 Verifiable receipts</h2>
          <p>
            Every payment, share, and settlement emits an event with the payer, amount,
            and memo. Activity is readable straight from the chain — no account, no
            database, no trust required.
          </p>
          <a href="#/activity" className="card-link">See activity →</a>
        </article>
      </section>

      <section className="card how-it-works">
        <h2>How it works</h2>
        <ol className="steps">
          <li>
            <strong>Connect.</strong> Use any injected wallet on QDay Aevum (chain 44005).
            The app adds the network for you in one click.
          </li>
          <li>
            <strong>Create or pay.</strong> Merchants make links; payers open a checkout
            link, approve tUSD8 once, and pay. Splits collect shares until fully funded.
          </li>
          <li>
            <strong>Settle instantly.</strong> Link payments move payer → merchant in the
            same transaction. Split funds release to the payee the moment the split is
            fully funded and settled.
          </li>
          <li>
            <strong>Prove it.</strong> Every flow ends with a receipt: transaction hash,
            explorer link, and the memo on-chain.
          </li>
        </ol>
      </section>

      <section className="card network-card">
        <h2>Network</h2>
        <dl className="kv">
          <div>
            <dt>Network</dt>
            <dd>QDay Aevum testnet · Chain ID 44005</dd>
          </div>
          <div>
            <dt>RPC</dt>
            <dd className="mono">https://rpc-test.qday.info</dd>
          </div>
          <div>
            <dt>Stablecoin</dt>
            <dd>
              tUSD8 · <AddressLink address={TUSD8_ADDRESS} /> · 6 decimals
            </dd>
          </div>
          <div>
            <dt>PayHub contract</dt>
            <dd>
              {HUB_DEPLOYED ? <AddressLink address={HUB_ADDRESS} /> : 'Not deployed yet — address lands here after deployment.'}
            </dd>
          </div>
          <div>
            <dt>Gas token</dt>
            <dd>tQDAY · claim from the faucet</dd>
          </div>
        </dl>
        <p className="fine-print">
          Built for Aevum Builder Challenge #1. Open source, no fees, no accounts, no
          tracking. Contract: one audited-pattern hub (reentrancy guards, exact-amount
          approvals, refundable splits) — read it in the repo.
        </p>
      </section>

    </div>
  );
}
