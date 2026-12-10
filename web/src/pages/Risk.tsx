import { useEffect, useMemo, useState } from "react";
import { Explain } from "../components/keel/Explain.tsx";
import {
  ErrorState,
  Note,
  PageSkeleton,
  Panel,
  Scenario,
  Stat,
  Sym,
} from "../components/keel/kit.tsx";
import { api } from "../lib/api.ts";
import {
  gridFrom,
  gridQuery,
  modeled,
  symbolOf,
  useAnalysis,
  useAsync,
  useMeta,
} from "../lib/data.ts";
import { alphaLabel, pct, signedPct, signedUsd, usd, usdCompact } from "../lib/format.ts";
import { go, linkTo, paths, useQuery } from "../lib/route.ts";
import type { Analysis, Grid, ScenarioRun, Scenarios } from "../lib/schemas.ts";

export default function Risk({ id }: { id: string }) {
  const { data, error, loading, retry } = useAnalysis(id);
  const query = useQuery();
  if (error && !data) return <ErrorState message={error} retry={retry} />;
  if (loading || !data) return <PageSkeleton />;
  const grid = gridFrom(query, data);
  if (!grid) {
    return (
      <Note tone="warn">
        Nothing in this wallet could be modeled, so there is nothing to stress. The Portfolio step
        lists why for each holding.
      </Note>
    );
  }
  return <RiskView a={data} grid={grid} />;
}

/** Preset choices from the API, plus the current value when a link carries a custom one. */
function withCurrent(presets: number[], current: number) {
  return presets.some((p) => Math.abs(p - current) < 1e-9)
    ? presets
    : [...presets, current].sort((x, y) => x - y);
}

function RiskView({ a, grid }: { a: Analysis; grid: Grid }) {
  const holdings = modeled(a);
  const meta = useMeta().data;
  const set = (next: Grid) =>
    go(paths.stress(a.id, gridQuery(next)), { replace: true, keepScroll: true });

  const key = `${a.id}?${gridQuery(grid)}`;
  const isDefault =
    a.scenarios !== null &&
    a.params.origin === grid.origin &&
    a.params.shock === grid.shock &&
    a.params.liquidityWithdrawal === grid.liquidityWithdrawal;
  const res = useAsync<Scenarios>(key, () =>
    isDefault && a.scenarios ? Promise.resolve(a.scenarios) : api.scenarios(a.id, grid),
  );
  const s = res.data;
  const shocks = withCurrent(meta?.scenario.shockPresets ?? [], grid.shock);
  const withdrawals = withCurrent(meta?.scenario.withdrawalPresets ?? [], grid.liquidityWithdrawal);
  const runs = s?.results.length;

  return (
    <div className="k-grid" style={{ gap: 16 }}>
      <section className="k-panel k-setup" aria-label="Scenario setup">
        <div className="k-setup-head">
          <div>
            <h3>Scenario setup</h3>
            <p>
              Pick what breaks and how hard. Every change re-runs
              {runs ? ` all ${runs} scenarios` : " the scenarios"} on this snapshot, with no new
              chain reads.
            </p>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {res.loading && (
              <span className="k-updating" role="status">
                <span className="k-spinner" /> Updating
              </span>
            )}
            <a
              className="k-btn primary"
              href={paths.response(a.id, gridQuery(grid))}
              onClick={linkTo(paths.response(a.id, gridQuery(grid)))}
            >
              Compare responses →
            </a>
          </div>
        </div>

        <fieldset className="k-step">
          <legend className="k-step-label">
            <span className="k-step-num">1</span>
            <span>
              <b>Which holding breaks first?</b>
              <small>An outside seller pushes its price down.</small>
            </span>
          </legend>
          <div className="k-options">
            {holdings.map((h) => (
              <button
                type="button"
                key={h.mint}
                className="k-option"
                aria-pressed={grid.origin === h.mint}
                onClick={() => set({ ...grid, origin: h.mint })}
              >
                <Sym mint={h.mint} symbol={h.symbol} />
                <span className="num muted">{usdCompact(h.valueUsd)}</span>
                {a.params.origin === h.mint && <em>Most damaging</em>}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="k-step">
          <legend className="k-step-label">
            <span className="k-step-num">2</span>
            <span>
              <b>How far does its price fall?</b>
              <small>The first push, before any holder reacts.</small>
            </span>
          </legend>
          <div className="k-options">
            {shocks.map((v) => (
              <button
                type="button"
                key={v}
                className="k-option num"
                aria-pressed={Math.abs(grid.shock - v) < 1e-9}
                onClick={() => set({ ...grid, shock: v })}
              >
                −{pct(v)}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="k-step">
          <legend className="k-step-label">
            <span className="k-step-num">3</span>
            <span>
              <b>How much liquidity leaves every pool?</b>
              <small>Each scenario runs with pools intact and with this much withdrawn.</small>
            </span>
          </legend>
          <div className="k-options">
            {withdrawals.map((v) => (
              <button
                type="button"
                key={v}
                className="k-option num"
                aria-pressed={Math.abs(grid.liquidityWithdrawal - v) < 1e-9}
                onClick={() => set({ ...grid, liquidityWithdrawal: v })}
              >
                {v === 0 ? "None" : pct(v)}
              </button>
            ))}
          </div>
        </fieldset>
      </section>

      {res.error && <ErrorState message={res.error} retry={res.retry} />}
      {!s ? <PageSkeleton /> : <ScenarioView a={a} s={s} loading={res.loading} />}
    </div>
  );
}

/**
 * The page in one sentence, built only from the numbers below it: what the shock looks like on
 * its own, and what it becomes once wallets that share these holdings sell too.
 */
function Headline({ a, s }: { a: Analysis; s: Scenarios }) {
  const start = s.startValueUsd;
  const calm = s.results.find(
    (r) => r.alpha === 0 && r.liquidityWithdrawal === s.grid.liquidityWithdrawal,
  );
  if (!calm || start <= 0) return null;
  const alone = calm.endValueUsd / start - 1;
  const worst = s.range.worstValueUsd / start - 1;
  const sharers = new Set(a.exposure.links.flatMap((l) => l.sharedWallets.map((w) => w.owner)))
    .size;
  const origin = symbolOf(a, s.grid.origin);
  // Under 5 points apart, holder reactions are not the story; say so rather than dramatise.
  const contagion = alone - worst >= 0.05;
  return (
    <div className="k-headline">
      <span className="k-eyebrow">In one line</span>
      <p>
        If {origin} falls {pct(s.grid.shock)} and nobody else reacts, this portfolio moves{" "}
        <b>{signedPct(alone)}</b>.{" "}
        {contagion ? (
          <>
            If wallets that also hold your other tokens sell into the drop, it reaches{" "}
            <b className="loss">{signedPct(worst)}</b>
            {sharers > 0 &&
              `: ${sharers} large ${sharers === 1 ? "wallet holds" : "wallets hold"} two or more of your tokens`}
            .
          </>
        ) : (
          <>
            Holder reactions barely change that (worst case <b>{signedPct(worst)}</b>): your
            holdings share few large holders.
          </>
        )}
      </p>
    </div>
  );
}

const gridKey = (g: Grid) => `${g.origin}|${g.shock}|${g.liquidityWithdrawal}`;

function ScenarioView({ a, s, loading }: { a: Analysis; s: Scenarios; loading: boolean }) {
  const withdrawals = [...new Set(s.results.map((r) => r.liquidityWithdrawal))].sort(
    (x, y) => x - y,
  );
  const alphas = [...new Set(s.results.map((r) => r.alpha))].sort((x, y) => x - y);
  const worst = s.results.reduce<ScenarioRun | null>(
    (m, r) => (!m || r.endValueUsd < m.endValueUsd ? r : m),
    null,
  );
  const [pick, setPick] = useState<{ alpha: number; w: number } | null>(null);
  const selected =
    s.results.find((r) => pick && r.alpha === pick.alpha && r.liquidityWithdrawal === pick.w) ??
    worst ??
    null;
  const start = s.startValueUsd;
  const unmodeled = a.exposure.coverage.unmodeledValueUsd;

  return (
    <div
      className="k-grid"
      style={{ gap: 20, opacity: loading ? 0.6 : 1, transition: "opacity .15s" }}
    >
      <Headline a={a} s={s} />

      <div className="k-stats">
        <Stat
          label="Modeled value today"
          value={usdCompact(start)}
          sub={`${modeled(a).length} holdings`}
        />
        <Stat
          label={
            <>
              Worst modeled value <Scenario />
            </>
          }
          value={usdCompact(s.range.worstValueUsd)}
          sub={`${signedUsd(s.range.worstValueUsd - start)} · ${pct((s.range.worstValueUsd - start) / (start || 1), 1)}`}
          tone="loss"
        />
        <Stat
          label={
            <>
              Best modeled value <Scenario />
            </>
          }
          value={usdCompact(s.range.bestValueUsd)}
          sub={`${signedUsd(s.range.bestValueUsd - start)} · ${pct((s.range.bestValueUsd - start) / (start || 1), 1)}`}
        />
        <Stat
          label="Not in this model"
          value={usdCompact(unmodeled)}
          sub="Excluded from every number above"
        />
      </div>

      <Note tone="model">
        <span>
          <b>{s.label}.</b> A range across assumptions, with no probabilities attached. The{" "}
          {symbolOf(a, s.grid.origin)} shock of −{pct(s.grid.shock)} is an input you chose, not a
          prediction.
        </span>
      </Note>

      <Explain key={gridQuery(s.grid)} analysisId={a.id} view="stress" grid={s.grid} />

      <div className="k-grid k-cols-main">
        <Panel
          title="Scenario grid"
          hint="Rows: how hard wallets that share these holdings sell. Columns: liquidity pulled from pools first."
        >
          <div
            className="k-matrix"
            style={{
              display: "grid",
              gridTemplateColumns: `160px repeat(${withdrawals.length}, 1fr)`,
              gap: 8,
              alignItems: "stretch",
            }}
          >
            <span />
            {withdrawals.map((w) => (
              <span key={w} className="k-eyebrow" style={{ alignSelf: "end" }}>
                {w === 0 ? "Liquidity stays" : `${pct(w)} withdrawn`}
              </span>
            ))}
            {alphas.map((alpha) => (
              <RowCells
                key={alpha}
                alpha={alpha}
                withdrawals={withdrawals}
                results={s.results}
                start={start}
                selected={selected}
                onPick={(w) => setPick({ alpha, w })}
              />
            ))}
          </div>
        </Panel>

        {selected && <AssetOutcome a={a} run={selected} />}
      </div>

      {selected && (
        <Playback
          key={`${gridKey(s.grid)}|${selected.alpha}|${selected.liquidityWithdrawal}`}
          a={a}
          run={selected}
          origin={s.grid.origin}
        />
      )}

      <Panel
        title="Model assumptions"
        hint={`Engine ${s.model}. Read these before trusting any number on this page.`}
      >
        <ol style={{ paddingLeft: 18, display: "grid", gap: 6 }} className="muted">
          {s.assumptions.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ol>
      </Panel>
    </div>
  );
}

function RowCells(props: {
  alpha: number;
  withdrawals: number[];
  results: ScenarioRun[];
  start: number;
  selected: ScenarioRun | null;
  onPick: (w: number) => void;
}) {
  return (
    <>
      <div style={{ alignSelf: "center" }}>
        <div style={{ fontSize: 13 }}>{alphaLabel(props.alpha)}</div>
        <div className="num dim" style={{ fontSize: 12 }}>
          α = {props.alpha}
        </div>
      </div>
      {props.withdrawals.map((w) => {
        const r = props.results.find((x) => x.alpha === props.alpha && x.liquidityWithdrawal === w);
        if (!r) return <span key={w} />;
        const change = (r.endValueUsd - props.start) / (props.start || 1);
        const on = props.selected === r;
        return (
          <button type="button" key={w} aria-pressed={on} onClick={() => props.onPick(w)}>
            <div className="num" style={{ fontSize: 14 }}>
              {usdCompact(r.endValueUsd)}
            </div>
            <div className={`num ${change < -0.005 ? "loss" : "dim"}`} style={{ fontSize: 12 }}>
              {pct(change, 1)} · {r.rounds.length - 1} rounds
            </div>
            <div className="k-bar" style={{ marginTop: 8, height: 4 }}>
              <i
                style={{
                  width: `${Math.min(100, Math.abs(change) * 100)}%`,
                  background: "var(--loss)",
                }}
              />
            </div>
          </button>
        );
      })}
    </>
  );
}

function AssetOutcome({ a, run }: { a: Analysis; run: ScenarioRun }) {
  const rows = [...run.byAsset].sort(
    (x, y) => x.endValueUsd - x.startValueUsd - (y.endValueUsd - y.startValueUsd),
  );
  const maxLoss = Math.max(...rows.map((r) => r.startValueUsd - r.endValueUsd), 1);
  return (
    <Panel
      title={
        <>
          Where the loss lands <Scenario>{alphaLabel(run.alpha)}</Scenario>
        </>
      }
      hint={`Liquidity ${run.liquidityWithdrawal === 0 ? "untouched" : `${pct(run.liquidityWithdrawal)} withdrawn`} · ${usd(run.endValueUsd - run.startValueUsd)} total`}
      flush
    >
      <div className="k-table-wrap">
        <table className="k-table">
          <thead>
            <tr>
              <th>Holding</th>
              <th className="right">Price move</th>
              <th className="right">Value change</th>
              <th style={{ width: "30%" }} />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const loss = r.startValueUsd - r.endValueUsd;
              return (
                <tr key={r.mint}>
                  <td>
                    <Sym mint={r.mint} symbol={symbolOf(a, r.mint)} />
                  </td>
                  <td className={`right num ${r.drawdown > 0.001 ? "loss" : "dim"}`}>
                    {r.drawdown > 0.0005 ? `−${pct(r.drawdown, 1)}` : "0%"}
                  </td>
                  <td className={`right num ${loss > 0.5 ? "loss" : "dim"}`}>{signedUsd(-loss)}</td>
                  <td style={{ verticalAlign: "middle" }}>
                    <div className="k-bar">
                      <i
                        style={{
                          width: `${(Math.max(0, loss) / maxLoss) * 100}%`,
                          background: "var(--loss)",
                        }}
                      />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function Playback({ a, run, origin }: { a: Analysis; run: ScenarioRun; origin: string }) {
  const last = run.rounds.length - 1;
  const [round, setRound] = useState(last);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    if (round >= last) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => setRound((r) => r + 1), 700);
    return () => clearTimeout(t);
  }, [playing, round, last]);

  const mints = useMemo(() => {
    const final = run.rounds[last]?.assets ?? [];
    return [...final]
      .sort((x, y) => (x.mint === origin ? -1 : y.mint === origin ? 1 : y.drawdown - x.drawdown))
      .map((x) => x.mint);
  }, [run, last, origin]);
  const at = (r: number, mint: string) => run.rounds[r]?.assets.find((x) => x.mint === mint);
  const soldIn = (r: number) => (run.rounds[r]?.assets ?? []).reduce((s, x) => s + x.soldUsd, 0);

  return (
    <Panel
      title={
        <>
          Round by round <Scenario />
        </>
      }
      hint="Cumulative price fall per holding. Round 0 is the shock and the liquidity pull; later rounds are holders selling into the pools."
      action={
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input
            className="k-range"
            style={{ width: 140 }}
            type="range"
            min={0}
            max={last}
            value={round}
            onChange={(e) => {
              setPlaying(false);
              setRound(Number(e.target.value));
            }}
            aria-label="Round"
          />
          <button
            type="button"
            className="k-btn sm"
            onClick={() => {
              if (round >= last) setRound(0);
              setPlaying(true);
            }}
            disabled={playing || last === 0}
          >
            {playing ? "Playing…" : "▶ Play"}
          </button>
        </div>
      }
      flush
    >
      <div className="k-table-wrap">
        <table className="k-table k-heat">
          <thead>
            <tr>
              <th>Holding</th>
              {run.rounds.map((r) => (
                <th
                  key={r.round}
                  className="right"
                  style={{ opacity: r.round <= round ? 1 : 0.35 }}
                >
                  {r.round === 0 ? "Shock" : `Round ${r.round}`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {mints.map((mint) => (
              <tr key={mint}>
                <td>
                  <Sym
                    mint={mint}
                    symbol={symbolOf(a, mint)}
                    sub={mint === origin ? "origin" : undefined}
                  />
                </td>
                {run.rounds.map((r) => {
                  const x = at(r.round, mint);
                  const d = x?.drawdown ?? 0;
                  const visible = r.round <= round;
                  return (
                    <td
                      key={r.round}
                      className="cell"
                      title={
                        x && x.soldUsd > 0 ? `Holders sold ${usd(x.soldUsd)} this round` : undefined
                      }
                      style={{
                        background:
                          visible && d > 0.0005
                            ? `rgba(240,82,79,${Math.min(0.55, 0.06 + d * 0.9)})`
                            : undefined,
                        color: visible ? (d > 0.0005 ? "#fbe3de" : "var(--dim)") : "var(--line-2)",
                        transition: "background .25s, color .25s",
                      }}
                    >
                      {visible ? (d > 0.0005 ? `−${pct(d, 1)}` : "·") : ""}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr>
              <td className="dim">Sold by holders</td>
              {run.rounds.map((r) => (
                <td key={r.round} className="cell dim">
                  {r.round <= round && soldIn(r.round) > 0 ? usdCompact(soldIn(r.round)) : ""}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      {last >= 5 && (
        <p className="dim" style={{ fontSize: 12, padding: "10px 16px" }}>
          Reached the five-round cap. Where holders were still selling in the last round, a real
          cascade could run longer.
        </p>
      )}
    </Panel>
  );
}
