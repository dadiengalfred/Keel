import { Fragment, useMemo, useState } from "react";
import {
  ExposureGraph,
  type GraphSelection,
  linkWalletShare,
} from "../components/keel/ExposureGraph.tsx";
import {
  Address,
  Bar,
  ErrorState,
  Note,
  Observed,
  PageSkeleton,
  Panel,
  Sources,
  Stat,
  Sym,
  tokenColor,
} from "../components/keel/kit.tsx";
import { modeled, symbolOf, useAnalysis, useMeta } from "../lib/data.ts";
import { pct, price, short, time, units, usd, usdCompact } from "../lib/format.ts";
import { linkTo, paths } from "../lib/route.ts";
import type { Analysis, Holding, Link, OwnerKind } from "../lib/schemas.ts";

const PAIR_SYMBOLS: Record<string, string> = {
  So11111111111111111111111111111111111111112: "SOL",
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "USDC",
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT",
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: "JitoSOL",
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: "mSOL",
  bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1: "bSOL",
  jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v: "JupSOL",
};

const KIND_LABEL: Record<OwnerKind, string> = {
  wallet: "Wallets",
  program: "Programs & pools",
  unknown: "Unresolved",
  self: "This wallet",
};
const KIND_COLOR: Record<OwnerKind, string> = {
  wallet: "#f97316",
  program: "#6f747d",
  unknown: "#2a2d33",
  self: "#d4a72c",
};

interface ViewProps {
  /** Portfolio: balances and coverage. Exposure: the connection graph and its evidence. */
  mode: "portfolio" | "exposure";
  reread: (owner: string) => void;
  rereading: boolean;
}

export default function Portfolio({ id, ...rest }: { id: string } & ViewProps) {
  const { data, error, loading, retry } = useAnalysis(id);
  if (error && !data) return <ErrorState message={error} retry={retry} />;
  if (loading || !data) return <PageSkeleton />;
  return <PortfolioView a={data} {...rest} />;
}

/** "SOL, USDC or USDT" and "10%" as the API defines them; empty while meta loads. */
function useLiquidityRule() {
  const m = useMeta().data;
  if (!m) return null;
  const r = m.engine.referenceAssets;
  return {
    pairs: r.length > 1 ? `${r.slice(0, -1).join(", ")} or ${r.at(-1)}` : (r[0] ?? ""),
    band: `${Number((m.engine.maxPoolPriceDeviation * 100).toFixed(1))}%`,
    minUsd: m.engine.minModeledUsd,
  };
}

function PortfolioView({ a, mode, reread, rereading }: { a: Analysis } & ViewProps) {
  const rule = useLiquidityRule();
  const [selected, setSelected] = useState<GraphSelection>(null);
  // Most tokens trade against SOL or USDC, so pair-only links are on by request: they bury the signal.
  const [showPairs, setShowPairs] = useState(false);
  const holdings = modeled(a);
  const cov = a.exposure.coverage;
  const known = a.portfolio.knownValueUsd;
  const otherPositions = a.exposure.holdings.filter((h) => h.status === "unmodeled");
  const unpriced = a.portfolio.positions.filter((p) => p.valueUsd === null);
  const links = useMemo(
    () =>
      a.exposure.links
        .filter((l) => showPairs || l.sharedWallets.length > 0 || l.sharedPools.length > 0)
        .sort((x, y) => linkWalletShare(y) - linkWalletShare(x)),
    [a.exposure.links, showPairs],
  );
  const provenance = [...a.portfolio.provenance, ...a.exposure.evidence.map((e) => e.provenance)];

  return (
    <div className="k-grid" style={{ gap: 20 }}>
      <div className="k-page-head">
        <div>
          <h1 style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Address value={a.owner} n={6} />
          </h1>
          <p style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", alignItems: "center" }}>
            <span className="dim">
              Slot <span className="num">{a.portfolio.slot.toLocaleString()}</span> ·{" "}
              {time(a.portfolio.observedAt)}
            </span>
            <Sources items={provenance} />
          </p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            className="k-btn"
            onClick={() => reread(a.owner)}
            disabled={rereading}
          >
            {rereading && <span className="k-spinner" />}
            Re-read chain
          </button>
          {mode === "portfolio" ? (
            <a
              className="k-btn primary"
              href={paths.exposure(a.id)}
              onClick={linkTo(paths.exposure(a.id))}
            >
              See hidden connections →
            </a>
          ) : (
            <a
              className="k-btn primary"
              href={paths.stress(a.id)}
              onClick={linkTo(paths.stress(a.id))}
            >
              Stress this portfolio →
            </a>
          )}
        </div>
      </div>

      {mode === "portfolio" && (
        <div className="k-stats">
          <Stat
            label="Known marked value"
            value={usdCompact(known)}
            sub={`${a.portfolio.pricedCount} priced tokens`}
          />
          <Stat
            label="Modeled"
            value={usdCompact(cov.modeledValueUsd)}
            sub={`${cov.modeledCount} holdings · ${known > 0 ? pct(cov.modeledValueUsd / known, 1) : "0%"} of known value`}
            tone="gain"
          />
          <Stat
            label="Not modeled"
            value={usdCompact(cov.unmodeledValueUsd)}
            sub="Reported separately, never in losses"
          />
          <Stat
            label="Unpriced tokens"
            value={a.portfolio.unpricedCount.toLocaleString()}
            sub="No market price: value unknown, not $0"
            tone={a.portfolio.unpricedCount > 0 ? "warn" : undefined}
          />
          <Stat
            label="Connections found"
            value={a.exposure.links.length}
            sub="Between modeled holdings"
          />
        </div>
      )}

      {holdings.length === 0 && (
        <Note tone="warn">
          None of this wallet's holdings could be modeled: each needs a market price,
          {rule ? ` at least ${usd(rule.minUsd)} of value,` : ""} and trusted DEX liquidity. The
          positions are listed below with the reason for each.
        </Note>
      )}

      {mode === "exposure" && holdings.length > 0 && (
        <div className="k-grid k-cols-main">
          <Panel
            title="Hidden connections"
            hint="Holdings linked by the same wallets, the same pools or a common pair asset. Click a token or a line."
            flush
          >
            <div style={{ padding: "8px 8px 0" }}>
              <ExposureGraph
                holdings={holdings}
                links={links}
                selected={selected}
                onSelect={setSelected}
              />
            </div>
            <div className="k-legend" style={{ padding: "4px 16px 14px" }}>
              <span>
                <i style={{ background: "#f97316", height: 3, width: 16 }} />
                Shared wallets (thicker = larger share)
              </span>
              <span>
                <i style={{ background: "#58a6ff", height: 3, width: 16 }} />
                Trade against each other
              </span>
              <button
                type="button"
                className="k-chip"
                aria-pressed={showPairs}
                onClick={() => setShowPairs(!showPairs)}
                style={{ height: 24 }}
              >
                <i
                  style={{
                    borderTop: "2px dashed #6f747d",
                    height: 0,
                    width: 16,
                    background: "none",
                  }}
                />
                Same pair asset (
                {
                  a.exposure.links.filter(
                    (l) => l.sharedWallets.length === 0 && l.sharedPools.length === 0,
                  ).length
                }
                )
              </button>
              <span>Circle size = value held</span>
            </div>
          </Panel>
          <SelectionPanel a={a} links={links} selected={selected} onSelect={setSelected} />
        </div>
      )}

      {mode === "portfolio" && holdings.length > 0 && (
        <Panel
          title="Modeled holdings"
          hint="What the stress engine sees for each holding. Observed on-chain and market data."
          flush
        >
          <HoldingsTable
            a={a}
            holdings={holdings}
            onPick={(mint) => setSelected({ kind: "node", mint })}
          />
        </Panel>
      )}

      {mode === "portfolio" && (
        <Panel
          title={`Not modeled (${otherPositions.length})`}
          hint="Visible, never given model results. Unpriced tokens are counted, not valued."
          flush
        >
          <details className="k-details" style={{ padding: "12px 16px" }}>
            <summary>
              {otherPositions.length} positions, {usd(cov.unmodeledValueUsd)} priced value ·{" "}
              {unpriced.length} without a price
            </summary>
            <div className="k-table-wrap" style={{ maxHeight: 420, marginTop: 10 }}>
              <table className="k-table">
                <thead>
                  <tr>
                    <th>Token</th>
                    <th className="right">Amount</th>
                    <th className="right">Value</th>
                    <th>Why not modeled</th>
                  </tr>
                </thead>
                <tbody>
                  {otherPositions.map((h) => (
                    <tr key={h.mint}>
                      <td>
                        <Sym mint={h.mint} symbol={h.symbol} sub={short(h.mint)} />
                      </td>
                      <td className="right num">{units(h.amountRaw, h.decimals)}</td>
                      <td className="right num">
                        {h.valueUsd === null ? (
                          <span className="warn">unknown</span>
                        ) : (
                          usd(h.valueUsd)
                        )}
                      </td>
                      <td className="muted">{h.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </Panel>
      )}
    </div>
  );
}

function holderMix(h: Holding) {
  const mix: Record<OwnerKind, number> = { wallet: 0, program: 0, unknown: 0, self: 0 };
  for (const x of h.holders) mix[x.kind] += x.sharePct;
  return mix;
}

function HoldingsTable({
  a,
  holdings,
  onPick,
}: {
  a: Analysis;
  holdings: Holding[];
  onPick: (mint: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const rule = useLiquidityRule();
  return (
    <div className="k-table-wrap">
      <table className="k-table">
        <thead>
          <tr>
            <th>Token</th>
            <th className="right">Amount</th>
            <th className="right">Price</th>
            <th className="right">Value</th>
            <th
              className="right"
              title={
                rule
                  ? `Liquidity in pools paired with ${rule.pairs} and priced within ${rule.band} of market`
                  : undefined
              }
            >
              DEX liquidity
            </th>
            <th
              className="right"
              title="Bids within 2% of the price on exchanges CoinGecko rates 9/10 or higher"
            >
              Exchange depth ±2%
            </th>
            <th
              className="right"
              title="Your value divided by the DEX liquidity an on-chain sale would fill against"
            >
              Size vs DEX liquidity
            </th>
            <th style={{ width: 180 }}>Top holders</th>
          </tr>
        </thead>
        <tbody>
          {holdings.map((h) => {
            const mix = holderMix(h);
            const ratio = h.liquidityUsd > 0 ? (h.valueUsd ?? 0) / h.liquidityUsd : null;
            const isOpen = open === h.mint;
            return (
              <Fragment key={h.mint}>
                <tr
                  className={`clickable ${isOpen ? "selected" : ""}`}
                  onClick={() => {
                    setOpen(isOpen ? null : h.mint);
                    onPick(h.mint);
                  }}
                >
                  <td>
                    <Sym mint={h.mint} symbol={h.symbol} sub={short(h.mint)} />
                  </td>
                  <td className="right num">{units(h.amountRaw, h.decimals, 2)}</td>
                  <td className="right num">{price(h.priceUsd)}</td>
                  <td className="right num">{usdCompact(h.valueUsd)}</td>
                  <td className="right num">{usdCompact(h.liquidityUsd)}</td>
                  <td
                    className="right num"
                    title={h.exchangeVenues.length > 0 ? h.exchangeVenues.join(", ") : undefined}
                  >
                    {h.exchangeDepthUsd > 0 ? usdCompact(h.exchangeDepthUsd) : "—"}
                  </td>
                  <td
                    className={`right num ${ratio !== null && ratio > 0.5 ? "loss" : ratio !== null && ratio > 0.1 ? "warn" : ""}`}
                  >
                    {ratio === null
                      ? "—"
                      : ratio >= 10
                        ? `${ratio.toFixed(0)}×`
                        : `${ratio.toFixed(2)}×`}
                  </td>
                  <td>
                    {h.holdersUnavailable ? (
                      <span className="dim">{h.holdersNote ?? "Not available"}</span>
                    ) : (
                      <>
                        <div className="k-stack">
                          {(Object.keys(mix) as OwnerKind[]).map((k) =>
                            mix[k] > 0 ? (
                              <i
                                key={k}
                                style={{ width: `${mix[k]}%`, background: KIND_COLOR[k] }}
                              />
                            ) : null,
                          )}
                        </div>
                        <div className="dim" style={{ fontSize: 11, marginTop: 4 }}>
                          {pct(mix.wallet / 100, 1)} in wallets · {h.holders.length} accounts
                        </div>
                      </>
                    )}
                  </td>
                </tr>
                {isOpen && (
                  <tr>
                    <td colSpan={8} style={{ background: "var(--panel-2)" }}>
                      <HoldingDetail a={a} h={h} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function HoldingDetail({ a, h }: { a: Analysis; h: Holding }) {
  const rule = useLiquidityRule();
  const mix = holderMix(h);
  const evidence = a.exposure.evidence.filter((e) => h.evidenceIds.includes(e.id));
  return (
    <div className="k-grid k-cols-2" style={{ padding: "6px 0" }}>
      <div className="k-grid" style={{ gap: 10 }}>
        <div className="k-eyebrow">Largest holders by type</div>
        <div className="k-legend">
          {(Object.keys(mix) as OwnerKind[]).map((k) => (
            <span key={k}>
              <i style={{ background: KIND_COLOR[k] }} />
              {KIND_LABEL[k]} <b className="num">{mix[k].toFixed(1)}%</b>
            </span>
          ))}
        </div>
        <p className="dim" style={{ fontSize: 12 }}>
          Only wallets are assumed to sell under stress. Programs (pools, vaults, exchanges' program
          accounts) and this wallet itself never do.
        </p>
        <div className="k-eyebrow" style={{ marginTop: 6 }}>
          Liquidity counted ({h.pools.length} pools)
        </div>
        <table className="k-table">
          <tbody>
            {h.pools.slice(0, 5).map((p) => (
              <tr key={p.address}>
                <td>{p.name}</td>
                <td className="muted">{p.dex ?? ""}</td>
                <td className="right num">{usdCompact(p.reserveUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {h.otherPools.length > 0 && (
          <p className="dim" style={{ fontSize: 12 }}>
            {h.otherPools.length} other pools (
            {usdCompact(h.otherPools.reduce((s, p) => s + p.reserveUsd, 0))} reported) not counted:
            paired with untrusted assets or priced more than {rule?.band ?? "too far"} from market.
          </p>
        )}
      </div>
      <div className="k-grid" style={{ gap: 8, alignContent: "start" }}>
        <div className="k-eyebrow">Evidence</div>
        {evidence.map((e) => (
          <div key={e.id} style={{ fontSize: 13 }}>
            <span className="k-hash">{e.id}</span> <span className="muted">{e.text}</span>
          </div>
        ))}
        {h.pairedWith.length > 0 && (
          <div className="dim" style={{ fontSize: 12 }}>
            Paired against:{" "}
            {h.pairedWith
              .slice(0, 4)
              .map(
                (p) => `${PAIR_SYMBOLS[p.mint] ?? symbolOf(a, p.mint)} ${p.sharePct.toFixed(0)}%`,
              )
              .join(" · ")}
          </div>
        )}
      </div>
    </div>
  );
}

function SelectionPanel(props: {
  a: Analysis;
  links: Link[];
  selected: GraphSelection;
  onSelect: (s: GraphSelection) => void;
}) {
  const { a, links, selected } = props;

  if (selected?.kind === "link") {
    const l = links.find((x) => x.a === selected.a && x.b === selected.b);
    if (l) return <LinkDetail a={a} l={l} onBack={() => props.onSelect(null)} />;
  }
  if (selected?.kind === "node") {
    const h = a.exposure.holdings.find((x) => x.mint === selected.mint);
    if (h) {
      const own = links.filter((l) => l.a === h.mint || l.b === h.mint);
      const ratio = h.liquidityUsd > 0 ? (h.valueUsd ?? 0) / h.liquidityUsd : null;
      return (
        <Panel
          title={<Sym mint={h.mint} symbol={h.symbol} sub={short(h.mint)} />}
          action={
            <button type="button" className="k-btn ghost sm" onClick={() => props.onSelect(null)}>
              All connections
            </button>
          }
        >
          <dl className="k-kv">
            <dt>Value held</dt>
            <dd>{usd(h.valueUsd)}</dd>
            <dt>DEX liquidity</dt>
            <dd>{usd(h.liquidityUsd)}</dd>
            <dt>Exchange bids within 2%</dt>
            <dd>
              {h.exchangeDepthUsd > 0
                ? `${usd(h.exchangeDepthUsd)} on ${h.exchangeVenues.length} exchange${h.exchangeVenues.length === 1 ? "" : "s"}`
                : "None counted"}
            </dd>
            <dt>Your size vs DEX liquidity</dt>
            <dd className={ratio !== null && ratio > 0.5 ? "loss" : undefined}>
              {ratio === null ? "—" : `${ratio.toFixed(2)}×`}
            </dd>
          </dl>
          {ratio !== null && ratio > 0.5 && (
            <div style={{ marginTop: 12 }}>
              <Note tone="warn">
                This position is larger than half the liquidity it would sell into. Marked value
                overstates what an exit would return.
              </Note>
            </div>
          )}
          <div className="k-eyebrow" style={{ margin: "16px 0 8px" }}>
            Connected to
          </div>
          {own.length === 0 ? (
            <p className="muted">
              No shared wallets, pools or pair asset with other modeled holdings.
            </p>
          ) : (
            <ConnectionList a={a} links={own} onSelect={props.onSelect} />
          )}
        </Panel>
      );
    }
  }
  return (
    <Panel
      title="Strongest connections"
      hint="Ranked by the share of both tokens held by the same wallets."
    >
      {links.length === 0 ? (
        <p className="muted">
          No observable links between the modeled holdings: no shared top wallets, no direct pools,
          no common pair carrying a quarter of both. That is a real result, not missing data.
        </p>
      ) : (
        <ConnectionList a={a} links={links.slice(0, 8)} onSelect={props.onSelect} />
      )}
      {links.length > 8 && (
        <p className="dim" style={{ fontSize: 12, marginTop: 10 }}>
          {links.length - 8} more in the graph. Shared ownership is a channel, not a prediction: it
          does not mean these holders will sell together.
        </p>
      )}
      {links.length > 0 && links.length <= 8 && (
        <p className="dim" style={{ fontSize: 12, marginTop: 10 }}>
          Shared ownership is a channel, not a prediction: it does not mean these holders will sell
          together.
        </p>
      )}
    </Panel>
  );
}

function linkSummary(a: Analysis, l: Link): string {
  const parts: string[] = [];
  if (l.sharedWallets.length > 0) {
    parts.push(`${l.sharedWallets.length} shared wallet${l.sharedWallets.length > 1 ? "s" : ""}`);
  }
  if (l.sharedPools.length > 0)
    parts.push(`${l.sharedPools.length} direct pool${l.sharedPools.length > 1 ? "s" : ""}`);
  if (l.commonPair)
    parts.push(
      `both trade mostly vs ${PAIR_SYMBOLS[l.commonPair.mint] ?? symbolOf(a, l.commonPair.mint)}`,
    );
  return parts.join(" · ");
}

function ConnectionList({
  a,
  links,
  onSelect,
}: {
  a: Analysis;
  links: Link[];
  onSelect: (s: GraphSelection) => void;
}) {
  const max = Math.max(...links.map(linkWalletShare), 1);
  return (
    <div className="k-grid" style={{ gap: 4 }}>
      {links.map((l) => {
        const share = linkWalletShare(l);
        return (
          <button
            type="button"
            key={`${l.a}-${l.b}`}
            onClick={() => onSelect({ kind: "link", a: l.a, b: l.b })}
            className="k-link-row"
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span>
                <b style={{ color: tokenColor(l.a) }}>{symbolOf(a, l.a)}</b>
                <span className="dim"> ↔ </span>
                <b style={{ color: tokenColor(l.b) }}>{symbolOf(a, l.b)}</b>
              </span>
              {share > 0 && <span className="num muted">{share.toFixed(1)}% overlap</span>}
            </div>
            {share > 0 && <Bar value={share} max={max} />}
            <span className="dim" style={{ fontSize: 12 }}>
              {linkSummary(a, l)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function LinkDetail({ a, l, onBack }: { a: Analysis; l: Link; onBack: () => void }) {
  const A = symbolOf(a, l.a);
  const B = symbolOf(a, l.b);
  const evidence = a.exposure.evidence.filter((e) => l.evidenceIds.includes(e.id));
  return (
    <Panel
      title={
        <span>
          <b style={{ color: tokenColor(l.a) }}>{A}</b> <span className="dim">↔</span>{" "}
          <b style={{ color: tokenColor(l.b) }}>{B}</b>
        </span>
      }
      hint={linkSummary(a, l)}
      action={
        <button type="button" className="k-btn ghost sm" onClick={onBack}>
          All connections
        </button>
      }
    >
      {l.sharedWallets.length > 0 && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
            <span className="k-eyebrow">Wallets holding both</span>
            <Observed />
          </div>
          <table className="k-table">
            <thead>
              <tr>
                <th>Wallet</th>
                <th className="right">% of {A} supply</th>
                <th className="right">% of {B} supply</th>
              </tr>
            </thead>
            <tbody>
              {l.sharedWallets.slice(0, 8).map((w) => (
                <tr key={w.owner}>
                  <td>
                    <Address value={w.owner} />
                  </td>
                  <td className="right num">{w.shareOfAPct.toFixed(2)}%</td>
                  <td className="right num">{w.shareOfBPct.toFixed(2)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="dim" style={{ fontSize: 12, margin: "8px 0 14px" }}>
            If {A} drops, these wallets take a loss on it too, and in the model they sell {B} in
            proportion to that loss. That is the contagion channel.
          </p>
        </>
      )}
      {l.sharedPools.length > 0 && (
        <p className="muted" style={{ marginBottom: 10 }}>
          Trade directly against each other in{" "}
          {l.sharedPools.map((p) => `${p.name} (${usdCompact(p.reserveUsd)})`).join(", ")}.
        </p>
      )}
      {l.commonPair && (
        <p className="muted" style={{ marginBottom: 10 }}>
          {pct(l.commonPair.shareOfAPct / 100)} of {A}'s and {pct(l.commonPair.shareOfBPct / 100)}{" "}
          of {B}'s trusted liquidity is against{" "}
          {PAIR_SYMBOLS[l.commonPair.mint] ?? symbolOf(a, l.commonPair.mint)}.
        </p>
      )}
      <div className="k-eyebrow" style={{ margin: "8px 0 6px" }}>
        Evidence
      </div>
      {evidence.map((e) => (
        <div key={e.id} style={{ fontSize: 12.5, marginBottom: 4 }}>
          <span className="k-hash">{e.id}</span> <span className="muted">{e.text}</span>
        </div>
      ))}
    </Panel>
  );
}
