import {
  Address,
  Copy,
  ErrorState,
  Note,
  PageSkeleton,
  Panel,
  Stat,
  Sym,
} from "../components/keel/kit.tsx";
import { api } from "../lib/api.ts";
import { useAsync } from "../lib/data.ts";
import { ago, short, signedUsd, time, units, usd } from "../lib/format.ts";
import { linkTo, navigate, paths } from "../lib/route.ts";
import type { PaperDetail } from "../lib/schemas.ts";
import { useSession } from "../lib/session.ts";

function SignInFirst() {
  return (
    <div style={{ maxWidth: 520, margin: "48px auto", textAlign: "center" }} className="k-grid">
      <h1 style={{ fontSize: 22, fontWeight: 600 }}>Paper accounts are per user</h1>
      <p className="muted">
        Sign in to keep simulated accounts and their ledgers. Analysing a wallet and comparing plans
        works without an account.
      </p>
      <div>
        <button type="button" className="k-btn primary" onClick={() => navigate("login")}>
          Sign in
        </button>
      </div>
    </div>
  );
}

export function PaperList() {
  const session = useSession();
  const res = useAsync(session ? `paper:${session.user.id}` : null, () => api.paperAccounts());
  if (!session) return <SignInFirst />;
  if (res.error) return <ErrorState message={res.error} retry={res.retry} />;
  if (!res.data) return <PageSkeleton />;
  const accounts = res.data;

  return (
    <div className="k-grid" style={{ gap: 20 }}>
      <div className="k-page-head">
        <div>
          <p>
            Each account copies one analysed wallet's modeled holdings and can execute one plan. To
            try another plan, open a new account: ledger history is never edited.
          </p>
        </div>
      </div>
      {accounts.length === 0 ? (
        <Note>
          No paper accounts yet. Analyse a wallet, compare responses, then choose “Paper-execute
          this plan”.
        </Note>
      ) : (
        <section className="k-panel">
          <table className="k-table">
            <thead>
              <tr>
                <th>Account</th>
                <th>Wallet copied</th>
                <th>State</th>
                <th className="right">Opened</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((acc) => (
                <tr key={acc.id} className="clickable" onClick={linkTo(paths.paperAccount(acc.id))}>
                  <td>{acc.label}</td>
                  <td className="num">{short(acc.owner, 6)}</td>
                  <td>
                    {acc.fill_state ? (
                      <span className="k-tag good">{acc.fill_state.toLowerCase()}</span>
                    ) : (
                      <span className="k-tag">no plan yet</span>
                    )}
                  </td>
                  <td className="right dim">{ago(acc.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

export function PaperAccountPage({ id }: { id: string }) {
  const session = useSession();
  const res = useAsync(session ? `paper:${id}` : null, () => api.paperAccount(id));
  if (!session) return <SignInFirst />;
  if (res.error) return <ErrorState message={res.error} retry={res.retry} />;
  if (!res.data) return <PageSkeleton />;
  return <AccountView d={res.data} />;
}

/** Recomputes every balance from the ledger in the browser: the reconciliation is checkable, not claimed. */
function reconcile(d: PaperDetail) {
  const sums = new Map<string, bigint>();
  for (const row of d.ledger)
    sums.set(row.mint, (sums.get(row.mint) ?? 0n) + BigInt(row.delta_raw));
  const mismatches = d.balances.filter((b) => (sums.get(b.mint) ?? 0n) !== BigInt(b.raw));
  const negative = d.balances.filter((b) => BigInt(b.raw) < 0n);
  return {
    ok: mismatches.length === 0 && negative.length === 0 && sums.size === d.balances.length,
  };
}

function AccountView({ d }: { d: PaperDetail }) {
  const opening = new Map<string, bigint>();
  for (const row of d.ledger) {
    if (row.kind === "opening")
      opening.set(row.mint, (opening.get(row.mint) ?? 0n) + BigInt(row.delta_raw));
  }
  const check = reconcile(d);
  const fill = d.fill;
  const fees = fill ? fill.result.legs.reduce((s, l) => s + l.feeUsd, 0) : 0;

  return (
    <div className="k-grid" style={{ gap: 20 }}>
      <div className="k-page-head">
        <div>
          <h1>{d.account.label}</h1>
          <p>
            Copied from <Address value={d.account.owner} /> · opened {time(d.account.created_at)} ·{" "}
            <a
              href={paths.portfolio(d.account.analysis_id)}
              onClick={linkTo(paths.portfolio(d.account.analysis_id))}
            >
              source analysis
            </a>
          </p>
        </div>
        <a className="k-btn" href={paths.paper()} onClick={linkTo(paths.paper())}>
          All accounts
        </a>
      </div>

      <Note tone="warn">
        <span>
          <b>Simulated.</b> No transaction was built, signed or sent. Fills use Keel's modeled
          proceeds; paper results are not actual returns.
        </span>
      </Note>

      {fill ? (
        <div className="k-stats">
          <Stat label="Plan executed" value={fill.result.label} sub={time(fill.created_at)} />
          <Stat label="Simulated USDC received" value={usd(fill.result.proceedsUsd)} tone="gain" />
          <Stat
            label="Fees + price impact"
            value={usd(fill.result.costUsd)}
            sub={`of which swap fees ${usd(fees)}`}
            tone="loss"
          />
          <Stat
            label="Worst case vs holding"
            value={signedUsd(fill.result.vsHoldWorstUsd)}
            sub="Under the same scenario grid"
          />
        </div>
      ) : (
        <Note>
          This account has not executed a plan yet. Choose one in the Response step for{" "}
          <a
            href={paths.response(d.account.analysis_id)}
            onClick={linkTo(paths.response(d.account.analysis_id))}
          >
            its analysis
          </a>
          .
        </Note>
      )}

      <div className="k-grid k-cols-main">
        <Panel
          title="Balances"
          hint="Raw on-chain units, exact. Recomputed here from the ledger."
          action={
            check.ok ? (
              <span className="k-tag good">✓ Ledger reconciles</span>
            ) : (
              <span className="k-tag bad">Ledger mismatch</span>
            )
          }
          flush
        >
          <div className="k-table-wrap">
            <table className="k-table">
              <thead>
                <tr>
                  <th>Token</th>
                  <th className="right">Opening</th>
                  <th className="right">Now</th>
                  <th className="right">Change</th>
                </tr>
              </thead>
              <tbody>
                {d.balances.map((b) => {
                  const open = opening.get(b.mint) ?? 0n;
                  const delta = BigInt(b.raw) - open;
                  return (
                    <tr key={b.mint}>
                      <td>
                        <Sym mint={b.mint} symbol={b.symbol} />
                      </td>
                      <td className="right num">{units(open, b.decimals, 2)}</td>
                      <td className="right num">{units(b.raw, b.decimals, 2)}</td>
                      <td
                        className={`right num ${delta > 0n ? "gain" : delta < 0n ? "loss" : "dim"}`}
                      >
                        {delta === 0n
                          ? "—"
                          : `${delta > 0n ? "+" : ""}${units(delta, b.decimals, 2)}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel
          title="Fill record"
          hint="Hashes tie the fill to the exact analysis snapshot it used."
        >
          {fill ? (
            <div className="k-grid" style={{ gap: 12 }}>
              <dl className="k-kv">
                <dt>State</dt>
                <dd className="gain">{fill.state}</dd>
                <dt>Scenario</dt>
                <dd>
                  −{Math.round(fill.result.grid.shock * 100)}% shock ·{" "}
                  {Math.round(fill.result.grid.liquidityWithdrawal * 100)}% liquidity out
                </dd>
                <dt>Limits</dt>
                <dd>
                  {usd(fill.result.policy.maxNotionalUsd)} /{" "}
                  {usd(fill.result.policy.maxTurnoverUsd)} / {fill.result.policy.maxSlippageBps} bps
                </dd>
                <dt>Model</dt>
                <dd>{fill.result.model}</dd>
              </dl>
              {fill.result.legs.map((l) => (
                <div key={l.mint} style={{ fontSize: 13 }} className="muted">
                  Sold <span className="num">{l.soldAmount}</span> {l.symbol} for{" "}
                  <span className="num">{units(l.proceedsRaw, 6, 2)}</span> USDC (
                  {Math.round(l.slippageBps)} bps)
                </div>
              ))}
              <div>
                <div className="k-eyebrow">Fill hash</div>
                <div className="k-hash">
                  {fill.hash} <Copy text={fill.hash} />
                </div>
              </div>
              <div>
                <div className="k-eyebrow">Analysis hash</div>
                <div className="k-hash">
                  {fill.result.analysisHash} <Copy text={fill.result.analysisHash} />
                </div>
              </div>
              <div>
                <div className="k-eyebrow">Idempotency key</div>
                <div className="k-hash">{fill.idempotency_key}</div>
              </div>
            </div>
          ) : (
            <p className="muted">No fill yet.</p>
          )}
        </Panel>
      </div>

      <Panel title="Ledger" hint="Append-only. Every balance above is the sum of these rows." flush>
        <div className="k-table-wrap">
          <table className="k-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Entry</th>
                <th>Token</th>
                <th className="right">Amount (raw units)</th>
                <th className="right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {d.ledger.map((row) => (
                <tr key={row.id}>
                  <td className="num dim">{row.id}</td>
                  <td>
                    <span
                      className={`k-tag ${row.kind === "credit" ? "good" : row.kind === "debit" ? "bad" : ""}`}
                    >
                      {row.kind}
                    </span>
                  </td>
                  <td>{row.symbol}</td>
                  <td className="right num dim">{row.delta_raw}</td>
                  <td className="right num">{units(row.delta_raw, row.decimals, 4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
