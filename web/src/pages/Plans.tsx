import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Explain } from "../components/keel/Explain.tsx";
import {
  ErrorState,
  Note,
  Observed,
  PageSkeleton,
  Panel,
  Scenario,
  Stat,
  Sym,
} from "../components/keel/kit.tsx";
import { ApiRequestError, api } from "../lib/api.ts";
import {
  gridFrom,
  gridQuery,
  modeled,
  policyFrom,
  policyQuery,
  symbolOf,
  useAnalysis,
  useAsync,
} from "../lib/data.ts";
import { pct, signedUsd, time, tokens, units, usd, usdCompact } from "../lib/format.ts";
import { go, linkTo, navigate, paths, useQuery } from "../lib/route.ts";
import type { Analysis, Candidate, Grid, PlanReport, Policy, Quote } from "../lib/schemas.ts";
import { useSession } from "../lib/session.ts";

export default function Plans({ id }: { id: string }) {
  const { data, error, loading, retry } = useAnalysis(id);
  const query = useQuery();
  if (error && !data) return <ErrorState message={error} retry={retry} />;
  if (loading || !data) return <PageSkeleton />;
  const grid = gridFrom(query, data);
  if (!grid)
    return (
      <Note tone="warn">
        Nothing in this wallet could be modeled, so there are no responses to compare.
      </Note>
    );
  return <PlansView a={data} grid={grid} applied={policyFrom(query, data)} />;
}

function PlansView({ a, grid, applied }: { a: Analysis; grid: Grid; applied: Policy }) {
  const holdings = modeled(a);
  const [policy, setPolicy] = useState<Policy>(applied);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Limits live in the URL with the grid, so sign-in round trips, refreshes and shared links keep them.
  const update = (next: Policy) => {
    setPolicy(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(
      () =>
        go(paths.response(a.id, `${gridQuery(grid)}&${policyQuery(next)}`), {
          replace: true,
          keepScroll: true,
        }),
      350,
    );
  };

  const key = `${a.id}|${gridQuery(grid)}|${JSON.stringify(applied)}`;
  const res = useAsync<PlanReport>(key, () => api.plans(a.id, grid, applied));
  const report = res.data;

  const ordered = useMemo(() => {
    if (!report) return [];
    const accepted = report.candidates
      .filter((c) => c.rank !== null)
      .sort((x, y) => (x.rank ?? 0) - (y.rank ?? 0));
    const rejected = report.candidates
      .filter((c) => c.rank === null)
      .sort((x, y) => y.vsHoldWorstUsd - x.vsHoldWorstUsd);
    return [...accepted, ...rejected];
  }, [report]);
  const selected =
    ordered.find((c) => c.id === selectedId) ?? ordered.find((c) => c.rank === 1) ?? null;
  const hold = report?.candidates.find((c) => c.kind === "hold") ?? null;
  const best = ordered.find((c) => c.rank === 1) ?? null;
  const acceptedCount = ordered.filter((c) => c.rank !== null).length;

  const toggleMint = (mint: string) => {
    const all = holdings.map((h) => h.mint);
    const current = policy.allowedMints ?? all;
    const next = current.includes(mint) ? current.filter((m) => m !== mint) : [...current, mint];
    update({ ...policy, allowedMints: next.length === all.length ? undefined : next });
  };

  return (
    <div className="k-grid" style={{ gap: 20 }}>
      <div className="k-page-head">
        <div>
          <p>
            Every plan is run through the same{report ? ` ${report.scenarios}` : ""} stress
            scenarios ({symbolOf(a, grid.origin)} −{pct(grid.shock)},{" "}
            {pct(grid.liquidityWithdrawal)} liquidity withdrawn) and checked against your limits.
            Selling costs fees and price impact today; the question is whether it buys a better
            worst case.
          </p>
        </div>
        <a
          className="k-btn"
          href={paths.stress(a.id, gridQuery(grid))}
          onClick={linkTo(paths.stress(a.id, gridQuery(grid)))}
        >
          ← Change scenario
        </a>
      </div>

      <section className="k-panel" style={{ padding: 16 }}>
        <div
          className="k-grid"
          style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 16 }}
        >
          <NumberField
            label="Max sale per token"
            prefix="$"
            value={policy.maxNotionalUsd}
            onChange={(v) => update({ ...policy, maxNotionalUsd: v })}
          />
          <NumberField
            label="Max total turnover"
            prefix="$"
            value={policy.maxTurnoverUsd}
            onChange={(v) => update({ ...policy, maxTurnoverUsd: v })}
          />
          <NumberField
            label="Max execution cost"
            suffix="bps"
            value={policy.maxSlippageBps}
            max={5000}
            onChange={(v) => update({ ...policy, maxSlippageBps: Math.round(v) })}
          />
        </div>
        <fieldset className="k-field" style={{ marginTop: 14, border: "none" }}>
          <legend className="k-field-label" style={{ marginBottom: 6 }}>
            Tokens you allow selling
          </legend>
          <div className="k-chips">
            {holdings.map((h) => (
              <button
                type="button"
                key={h.mint}
                className="k-chip"
                aria-pressed={(policy.allowedMints ?? [h.mint]).includes(h.mint)}
                onClick={() => toggleMint(h.mint)}
              >
                {h.symbol}
              </button>
            ))}
          </div>
        </fieldset>
      </section>

      {res.error && <ErrorState message={res.error} retry={res.retry} />}
      {!report ? (
        <PageSkeleton />
      ) : (
        <div
          className="k-grid"
          style={{ gap: 20, opacity: res.loading ? 0.6 : 1, transition: "opacity .15s" }}
        >
          <div className="k-stats">
            <Stat label="Modeled value today" value={usdCompact(report.startMarkUsd)} />
            <Stat
              label={
                <>
                  Worst case if you hold <Scenario />
                </>
              }
              value={usdCompact(hold?.worstValueUsd)}
              tone="loss"
              sub={hold ? signedUsd(hold.worstValueUsd - report.startMarkUsd) : undefined}
            />
            <Stat
              label={
                <>
                  Top-ranked plan <Scenario />
                </>
              }
              value={best?.kind === "hold" ? "Hold" : best ? usdCompact(best.worstValueUsd) : "—"}
              sub={
                best && best.kind !== "hold"
                  ? `${best.label} · ${signedUsd(best.vsHoldWorstUsd)} vs hold`
                  : "No exit beats holding within your limits"
              }
              tone={best && best.kind !== "hold" ? "gain" : undefined}
            />
            <Stat
              label="Plans within limits"
              value={`${acceptedCount} of ${report.candidates.length}`}
              sub="Rejected plans stay listed with the reason"
            />
          </div>

          {best?.kind === "hold" && <WhyHold candidates={ordered} />}

          <Explain
            key={`${gridQuery(grid)}&${policyQuery(applied)}`}
            analysisId={a.id}
            view="response"
            grid={grid}
            policy={applied}
          />

          <div className="k-grid k-cols-main">
            <Panel
              title="Candidate plans"
              hint={`${report.label}. Ranked by worst-case value, then lower cost.`}
              flush
            >
              <CandidateTable c={ordered} selected={selected} onSelect={setSelectedId} />
            </Panel>
            {selected && (
              <CandidateDetail key={selected.id} a={a} c={selected} grid={grid} policy={applied} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * When holding ranks first, say whether that is because no exit helps or because the exits that
 * help break the user's limits, so "Hold" reads as a finding rather than a blank result.
 */
function WhyHold({ candidates }: { candidates: Candidate[] }) {
  const strongest = candidates
    .filter((c) => c.kind === "exit" && c.rejected.length > 0 && c.vsHoldWorstUsd > 0.5)
    .sort((x, y) => y.vsHoldWorstUsd - x.vsHoldWorstUsd)[0];
  return (
    <Note tone="model">
      {strongest ? (
        <span>
          <b>Holding ranks first because every exit that would help breaks one of your limits.</b>{" "}
          The strongest, {strongest.label}, would improve the worst case by{" "}
          {signedUsd(strongest.vsHoldWorstUsd)}, but: {strongest.rejected[0]}. Loosen that limit
          above to see it ranked.
        </span>
      ) : (
        <span>
          <b>Holding ranks first because no exit improves the worst case here:</b> in these
          scenarios, selling costs more in fees and price impact than it saves.
        </span>
      )}
    </Note>
  );
}

function NumberField(props: {
  label: string;
  value: number;
  prefix?: string;
  suffix?: string;
  max?: number;
  onChange: (v: number) => void;
}) {
  const id = useId();
  const [text, setText] = useState(props.value.toLocaleString("en-US"));
  useEffect(() => setText(props.value.toLocaleString("en-US")), [props.value]);
  return (
    <div className="k-field">
      <label htmlFor={id}>
        {props.label}
        {props.suffix && <span className="dim">{props.suffix}</span>}
      </label>
      <div style={{ position: "relative" }}>
        {props.prefix && (
          <span className="dim" style={{ position: "absolute", left: 11, top: 9 }}>
            {props.prefix}
          </span>
        )}
        <input
          id={id}
          className="k-input mono"
          style={{ height: 36, paddingLeft: props.prefix ? 22 : 12 }}
          inputMode="numeric"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const n = Number(e.target.value.replace(/[^0-9.]/g, ""));
            if (Number.isFinite(n) && n > 0 && n <= (props.max ?? 1e12)) props.onChange(n);
          }}
        />
      </div>
    </div>
  );
}

function CandidateTable({
  c,
  selected,
  onSelect,
}: {
  c: Candidate[];
  selected: Candidate | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="k-table-wrap" style={{ maxHeight: 620 }}>
      <table className="k-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Plan</th>
            <th className="right">Sells</th>
            <th className="right">Cost</th>
            <th className="right">Worst case</th>
            <th className="right">vs hold</th>
          </tr>
        </thead>
        <tbody>
          {c.map((x) => (
            <tr
              key={x.id}
              className={`clickable ${selected?.id === x.id ? "selected" : ""} ${x.kind === "hold" ? "baseline" : ""}`}
              onClick={() => onSelect(x.id)}
              style={{ opacity: x.rejected.length > 0 ? 0.62 : 1 }}
            >
              <td className="num dim">{x.rank ?? "—"}</td>
              <td>
                <div>{x.label}</div>
                {x.rejected.length > 0 ? (
                  <div className="loss" style={{ fontSize: 11.5 }}>
                    {x.rejected[0]}
                    {x.rejected.length > 1 ? ` (+${x.rejected.length - 1})` : ""}
                  </div>
                ) : x.kind === "hold" ? (
                  <div className="dim" style={{ fontSize: 11.5 }}>
                    Baseline: no action
                  </div>
                ) : null}
              </td>
              <td className="right num">{x.turnoverUsd > 0 ? usdCompact(x.turnoverUsd) : "—"}</td>
              <td className="right num">
                {x.costUsd > 0 ? usdCompact(x.costUsd) : "—"}
                {x.turnoverUsd > 0 && (
                  <div className="dim" style={{ fontSize: 11 }}>
                    {Math.round((x.costUsd / x.turnoverUsd) * 10_000)} bps
                  </div>
                )}
              </td>
              <td className="right num">{usdCompact(x.worstValueUsd)}</td>
              <td
                className={`right num ${x.vsHoldWorstUsd > 0.5 ? "gain" : x.vsHoldWorstUsd < -0.5 ? "loss" : "dim"}`}
              >
                {x.kind === "hold" ? "—" : signedUsd(x.vsHoldWorstUsd)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Exact raw amount a leg sells, from the snapshot balance: never derived from a float. */
function legRaw(a: Analysis, mint: string, fraction: number): string | null {
  const h = a.exposure.holdings.find((x) => x.mint === mint);
  if (!h) return null;
  return ((BigInt(h.amountRaw) * BigInt(Math.round(fraction * 10_000))) / 10_000n).toString();
}

function CandidateDetail({
  a,
  c,
  grid,
  policy,
}: {
  a: Analysis;
  c: Candidate;
  grid: Grid;
  policy: Policy;
}) {
  const session = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One idempotency key and one paper account per chosen plan, so a retry never double-fills.
  const attempt = useRef<{ candidateId: string; key: string; accountId: string | null } | null>(
    null,
  );

  const execute = async () => {
    if (!session) {
      navigate("login");
      return;
    }
    if (attempt.current?.candidateId !== c.id) {
      attempt.current = { candidateId: c.id, key: crypto.randomUUID(), accountId: null };
    }
    const run = attempt.current;
    setBusy(true);
    setError(null);
    try {
      run.accountId ??= (await api.createPaperAccount(a.id)).id;
      await api.execute(run.accountId, {
        candidateId: c.id,
        grid,
        policy,
        idempotencyKey: run.key,
      });
      go(paths.paperAccount(run.accountId));
    } catch (e) {
      setError(
        e instanceof ApiRequestError || e instanceof Error ? e.message : "Paper execution failed",
      );
      setBusy(false);
    }
  };

  return (
    <Panel
      title={c.label}
      hint={
        c.rank
          ? `Rank ${c.rank} · model output, not advice`
          : c.kind === "hold"
            ? "Baseline"
            : "Rejected by your limits"
      }
    >
      <dl className="k-kv">
        <dt>Worst modeled value</dt>
        <dd>{usd(c.worstValueUsd)}</dd>
        <dt>Best modeled value</dt>
        <dd>{usd(c.bestValueUsd)}</dd>
        <dt>Worst case vs holding</dt>
        <dd
          className={c.vsHoldWorstUsd > 0.5 ? "gain" : c.vsHoldWorstUsd < -0.5 ? "loss" : undefined}
        >
          {c.kind === "hold" ? "—" : signedUsd(c.vsHoldWorstUsd)}
        </dd>
        {c.kind === "exit" && (
          <>
            <dt>Modeled proceeds today</dt>
            <dd>{usd(c.proceedsUsd)}</dd>
            <dt>Fees + price impact</dt>
            <dd className="loss">{usd(c.costUsd)}</dd>
          </>
        )}
      </dl>

      {c.rejected.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <Note tone="error">
            <ul style={{ paddingLeft: 16 }}>
              {c.rejected.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </Note>
        </div>
      )}

      {c.legs.map((leg) => (
        <LegQuote key={leg.mint} a={a} leg={leg} slippageBps={policy.maxSlippageBps} />
      ))}

      {c.kind === "exit" && (
        <div style={{ marginTop: 16, display: "grid", gap: 10 }}>
          {error && <ErrorState message={error} />}
          <button
            type="button"
            className="k-btn primary"
            onClick={execute}
            disabled={busy || c.rejected.length > 0}
          >
            {busy && <span className="k-spinner" />}
            {session ? "Paper-execute this plan" : "Sign in to paper-execute"}
          </button>
          <p className="dim" style={{ fontSize: 12 }}>
            Opens a simulated account from this snapshot and fills the plan at the modeled proceeds.
            No transaction is built or sent, and paper results are not returns.
          </p>
        </div>
      )}
    </Panel>
  );
}

function LegQuote({
  a,
  leg,
  slippageBps,
}: {
  a: Analysis;
  leg: Candidate["legs"][number];
  slippageBps: number;
}) {
  const raw = legRaw(a, leg.mint, leg.fraction);
  const h = a.exposure.holdings.find((x) => x.mint === leg.mint);
  const q = useAsync<Quote>(raw && raw !== "0" ? `${leg.mint}:${raw}:${slippageBps}` : null, () =>
    api.quote(leg.mint, raw ?? "0", slippageBps),
  );
  const quote = q.data;
  const outUsd = quote?.available ? Number(quote.outAmountRaw) / 1e6 : null;
  const deviation = outUsd !== null && leg.proceedsUsd > 0 ? outUsd / leg.proceedsUsd - 1 : null;

  return (
    <div style={{ marginTop: 16, borderTop: "1px solid var(--line)", paddingTop: 14 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 10,
        }}
      >
        <Sym
          mint={leg.mint}
          symbol={leg.symbol}
          label={`Sell ${pct(leg.fraction)} of ${leg.symbol}`}
          sub={
            raw && h
              ? `${units(raw, h.decimals, 2)} ${leg.symbol}`
              : `${tokens(leg.tokens)} ${leg.symbol}`
          }
        />
        <span className="num muted">mark {usdCompact(leg.markUsd)}</span>
      </div>
      <table className="k-table">
        <thead>
          <tr>
            <th />
            <th className="right">USDC out</th>
            <th className="right">Cost</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              Keel model <Scenario>DEX pools</Scenario>
            </td>
            <td className="right num">{usd(leg.proceedsUsd)}</td>
            <td className="right num">{Math.round(leg.slippageBps)} bps</td>
          </tr>
          <tr>
            <td>
              Jupiter live quote <Observed />
            </td>
            {q.loading && !quote ? (
              <td colSpan={2} className="right dim">
                <span className="k-spinner" style={{ width: 10, height: 10 }} /> quoting…
              </td>
            ) : quote?.available ? (
              <>
                <td className="right num">{usd(outUsd)}</td>
                <td className="right num">
                  {Math.round(Math.max(0, 1 - (outUsd ?? 0) / (leg.markUsd || 1)) * 10_000)} bps
                </td>
              </>
            ) : (
              <td colSpan={2} className="right warn">
                {quote?.reason ?? q.error ?? "Unavailable"}
              </td>
            )}
          </tr>
        </tbody>
      </table>
      {quote?.available && (
        <div className="dim" style={{ fontSize: 12, marginTop: 8, display: "grid", gap: 2 }}>
          <span>
            Live quote is{" "}
            <b className={deviation !== null && deviation >= 0 ? "gain" : "loss"}>
              {deviation === null ? "—" : `${deviation >= 0 ? "+" : ""}${pct(deviation, 1)}`}
            </b>{" "}
            vs the model. Jupiter routes across more venues than the trusted pools Keel models, so
            the two can differ in either direction.
          </span>
          <span>
            Min out {usd(Number(quote.minOutRaw) / 1e6)} at {quote.slippageBps} bps slippage ·
            impact {quote.priceImpactPct.toFixed(2)}% · via{" "}
            {[...new Set(quote.route.map((r) => r.label))].slice(0, 4).join(" → ")}
          </span>
          <a
            className="k-btn"
            href={jupiterSwapUrl(leg.mint)}
            target="_blank"
            rel="noreferrer"
            style={{ justifySelf: "start", margin: "6px 0" }}
          >
            Review this sale in Jupiter ↗
          </a>
          <span>
            Opens Jupiter with {leg.symbol} → USDC selected. You enter the amount and sign in your
            own wallet; Keel never sees your keys.
          </span>
          <span>
            Quoted {time(quote.fetchedAt)}
            {quote.contextSlot ? ` · slot ${quote.contextSlot.toLocaleString()}` : ""} · preview
            only, nothing is sent
          </span>
        </div>
      )}
    </div>
  );
}

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const WSOL_MINT = "So11111111111111111111111111111111111111112";

/** Jupiter's swap page with the pair preselected; Jupiter swaps native SOL through its wrapped mint. */
function jupiterSwapUrl(mint: string): string {
  const sell = mint === "native-sol" ? WSOL_MINT : mint;
  return `https://jup.ag/swap?${new URLSearchParams({ sell, buy: USDC_MINT })}`;
}
