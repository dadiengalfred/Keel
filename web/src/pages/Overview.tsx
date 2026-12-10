import { useState } from "react";
import { ErrorState, Panel, Stat } from "../components/keel/kit.tsx";
import { loadRecent, useMeta } from "../lib/data.ts";
import { ago, pct, short, usdCompact } from "../lib/format.ts";
import { go, linkTo, paths } from "../lib/route.ts";
import type { Analysis } from "../lib/schemas.ts";

const STEPS = [
  [
    "Portfolio",
    "Every SPL, Token-2022 and SOL balance, priced. Unpriced tokens stay unknown, never $0.",
  ],
  [
    "Exposure",
    "Shared whale wallets, shared pools and common pair assets between your holdings, with evidence.",
  ],
  [
    "Stress test",
    "Shock one holding and watch holders sell into thin pools, round by round, across a grid of behaviours.",
  ],
  [
    "Response lab",
    "Hold vs partial exits under the same scenarios and your limits, priced against a live Jupiter quote.",
  ],
] as const;

/** Older saved example analyses are re-run instead of opened, so the dashboard never shows stale data. */
const SAVED_EXAMPLE_MS = 24 * 3600_000;

export default function Overview(props: {
  analyse: (owner: string) => void;
  analysing: boolean;
  error: string | null;
  current: Analysis | null;
}) {
  const [owner, setOwner] = useState("");
  const recent = loadRecent();
  const examples = useMeta().data?.examples ?? [];
  const now = Date.now();
  const a = props.current;

  return (
    <div className="k-grid" style={{ gap: 16 }}>
      <Panel
        title="Analyse a wallet"
        hint="Read-only: Keel reads public chain data and never asks for a signature."
      >
        <form
          className="k-analyze"
          onSubmit={(e) => {
            e.preventDefault();
            props.analyse(owner.trim());
          }}
        >
          <input
            className="k-input mono"
            placeholder="Solana wallet address"
            value={owner}
            onChange={(e) => setOwner(e.target.value)}
            disabled={props.analysing}
            spellCheck={false}
            autoComplete="off"
            aria-label="Solana wallet address"
          />
          <button
            type="submit"
            className="k-btn primary"
            disabled={props.analysing || owner.trim() === ""}
          >
            {props.analysing && <span className="k-spinner" />}
            {props.analysing ? "Analysing…" : "Analyse wallet"}
          </button>
        </form>
        {examples.length > 0 && (
          <div
            style={{
              marginTop: 12,
              display: "flex",
              flexWrap: "wrap",
              gap: 8,
              alignItems: "center",
            }}
          >
            <span className="dim" style={{ fontSize: 13 }}>
              Try:
            </span>
            {examples.map((ex) => (
              <button
                type="button"
                key={ex.owner}
                className="k-chip"
                onClick={() => {
                  // A recent saved analysis opens instantly; re-reading the chain takes about a minute.
                  const saved =
                    ex.latest && now - Date.parse(ex.latest.createdAt) < SAVED_EXAMPLE_MS;
                  if (ex.latest && saved) go(paths.portfolio(ex.latest.id));
                  else props.analyse(ex.owner);
                }}
                disabled={props.analysing}
                title={ex.owner}
              >
                <span className="num">{short(ex.owner)}</span>
                <span className="dim">
                  {ex.latest
                    ? `${ex.latest.modeledCount} modeled · ${usdCompact(ex.latest.knownValueUsd)} · ${ex.latest.links} links · ${ago(ex.latest.createdAt, now)}`
                    : "Not analysed yet"}
                </span>
              </button>
            ))}
          </div>
        )}
        {props.error && (
          <div style={{ marginTop: 12 }}>
            <ErrorState message={props.error} />
          </div>
        )}
      </Panel>

      {a && (
        <Panel
          title={
            <>
              Current wallet <span className="num muted">{short(a.owner, 6)}</span>
            </>
          }
          hint={`Analysed ${ago(a.createdAt)}`}
          action={
            <a
              className="k-btn sm primary"
              href={paths.portfolio(a.id)}
              onClick={linkTo(paths.portfolio(a.id))}
            >
              Open portfolio
            </a>
          }
          flush
        >
          <div className="k-stats" style={{ border: "none", borderRadius: 0 }}>
            <Stat label="Known marked value" value={usdCompact(a.portfolio.knownValueUsd)} />
            <Stat
              label="Modeled"
              value={usdCompact(a.exposure.coverage.modeledValueUsd)}
              sub={`${a.exposure.coverage.modeledCount} holdings`}
              tone="gain"
            />
            <Stat
              label="Connections"
              value={a.exposure.links.length}
              sub="Between modeled holdings"
            />
            <Stat
              label="Worst modeled value"
              value={a.scenarios ? usdCompact(a.scenarios.range.worstValueUsd) : "—"}
              sub={
                a.scenarios
                  ? `${pct((a.scenarios.range.worstValueUsd - a.scenarios.startValueUsd) / (a.scenarios.startValueUsd || 1), 1)} in the default grid`
                  : "Nothing modeled"
              }
              tone="loss"
            />
          </div>
        </Panel>
      )}

      <div className="k-grid k-cols-2">
        <Panel title="Recent analyses" hint="Kept in this browser." flush>
          {recent.length === 0 ? (
            <p className="muted" style={{ padding: 16 }}>
              None yet. Paste a wallet above or try an example.
            </p>
          ) : (
            <table className="k-table">
              <tbody>
                {recent.map((r) => (
                  <tr key={r.id} className="clickable" onClick={linkTo(paths.portfolio(r.id))}>
                    <td className="num">{short(r.owner, 6)}</td>
                    <td className="right num">{usdCompact(r.valueUsd)}</td>
                    <td className="right muted">{r.modeledCount} modeled</td>
                    <td className="right dim">{ago(r.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        <Panel title="How Keel works" hint="Four steps, each a page in the sidebar.">
          <div className="k-grid" style={{ gap: 12 }}>
            {STEPS.map(([title, body], i) => (
              <div key={title} style={{ display: "flex", gap: 12 }}>
                <span className="num dim" style={{ fontSize: 12, paddingTop: 2 }}>
                  0{i + 1}
                </span>
                <div>
                  <div style={{ fontWeight: 500 }}>{title}</div>
                  <div className="muted" style={{ fontSize: 13 }}>
                    {body}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
