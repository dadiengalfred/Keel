import { usdCompact } from "../../lib/format.ts";
import type { Holding, Link } from "../../lib/schemas.ts";
import { tokenColor } from "./kit.tsx";

export type GraphSelection =
  | { kind: "node"; mint: string }
  | { kind: "link"; a: string; b: string }
  | null;

/** Combined share of A and B held by the same wallets: the strongest contagion channel. */
export function linkWalletShare(l: Link): number {
  return l.sharedWallets.reduce((s, w) => s + Math.min(w.shareOfAPct, w.shareOfBPct), 0);
}

/** Mouse and keyboard (Enter/Space) activation for SVG shapes, which cannot be <button>s. */
function activate(run: () => void) {
  return {
    onClick: run,
    onKeyDown: (e: { key: string; preventDefault(): void }) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        run();
      }
    },
  };
}

const W = 560;
const H = 420;

export function ExposureGraph(props: {
  holdings: Holding[];
  links: Link[];
  selected: GraphSelection;
  onSelect: (s: GraphSelection) => void;
}) {
  const { holdings, links, selected } = props;
  const n = holdings.length;
  const cx = W / 2;
  const cy = H / 2;
  const radius = n <= 2 ? 110 : Math.min(W, H) / 2 - 64;
  const maxValue = Math.max(...holdings.map((h) => h.valueUsd ?? 0), 1);

  // Largest holding at 12 o'clock, then clockwise by value: the layout reads like the table.
  const pos = new Map(
    holdings.map((h, i) => {
      const angle = -Math.PI / 2 + (i / Math.max(n, 1)) * Math.PI * 2;
      const r = n === 1 ? 0 : radius;
      return [h.mint, { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r, h }];
    }),
  );
  const nodeR = (h: Holding) => 14 + 22 * Math.sqrt((h.valueUsd ?? 0) / maxValue);

  const nameOf = (mint: string) => holdings.find((h) => h.mint === mint)?.symbol ?? mint;
  const focus = selected?.kind === "node" ? selected.mint : null;
  const isLinkSelected = (l: Link) =>
    selected?.kind === "link" && selected.a === l.a && selected.b === l.b;
  const touches = (l: Link) => focus !== null && (l.a === focus || l.b === focus);

  return (
    <svg className="k-graph" viewBox={`0 0 ${W} ${H}`} aria-labelledby="k-graph-title">
      <title id="k-graph-title">
        Graph of shared holders and liquidity between modeled holdings
      </title>
      {links.map((l) => {
        const a = pos.get(l.a);
        const b = pos.get(l.b);
        if (!a || !b) return null;
        const share = linkWalletShare(l);
        const wallets = l.sharedWallets.length > 0;
        const pools = l.sharedPools.length > 0;
        const color = wallets ? "#f97316" : pools ? "#58a6ff" : "#6f747d";
        const width = wallets ? 1.5 + Math.min(7, share / 4) : pools ? 2 : 1.2;
        const dim =
          (focus !== null && !touches(l)) || (selected?.kind === "link" && !isLinkSelected(l));
        const key = `${l.a}-${l.b}`;
        return (
          // biome-ignore lint/a11y/useSemanticElements: SVG shapes cannot be <button>; role + keys instead
          <g
            key={key}
            role="button"
            tabIndex={0}
            aria-label={`Connection ${nameOf(l.a)} and ${nameOf(l.b)}`}
            style={{ cursor: "pointer", outline: "none" }}
            {...activate(() => props.onSelect({ kind: "link", a: l.a, b: l.b }))}
          >
            {/* Wide invisible stroke makes thin edges easy to click. */}
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={14} />
            <line
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={color}
              strokeWidth={isLinkSelected(l) ? width + 1.5 : width}
              strokeDasharray={!wallets && !pools ? "4 4" : undefined}
              strokeLinecap="round"
              opacity={dim ? 0.12 : isLinkSelected(l) || touches(l) ? 1 : 0.55}
            />
          </g>
        );
      })}
      {[...pos.values()].map(({ x, y, h }) => {
        const r = nodeR(h);
        const active =
          focus === h.mint ||
          (selected?.kind === "link" && (selected.a === h.mint || selected.b === h.mint));
        const faded =
          selected !== null &&
          !active &&
          !(focus && links.some((l) => touches(l) && (l.a === h.mint || l.b === h.mint)));
        return (
          // biome-ignore lint/a11y/useSemanticElements: SVG shapes cannot be <button>; role + keys instead
          <g
            key={h.mint}
            role="button"
            tabIndex={0}
            aria-label={`${h.symbol}, ${usdCompact(h.valueUsd)}`}
            style={{ cursor: "pointer", outline: "none" }}
            opacity={faded ? 0.35 : 1}
            {...activate(() => props.onSelect({ kind: "node", mint: h.mint }))}
          >
            <circle cx={x} cy={y} r={r + 4} fill="#0c0d0f" />
            <circle
              cx={x}
              cy={y}
              r={r}
              fill={`${tokenColor(h.mint)}22`}
              stroke={tokenColor(h.mint)}
              strokeWidth={active ? 2.5 : 1.5}
            />
            <text
              x={x}
              y={y + 1}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={11}
              fontWeight={600}
              fill="#ececee"
            >
              {h.symbol.length > 8 ? `${h.symbol.slice(0, 7)}…` : h.symbol}
            </text>
            <text
              x={x}
              y={y + r + 14}
              textAnchor="middle"
              fontSize={10.5}
              fill="#959aa3"
              fontFamily="Inter, system-ui, sans-serif"
            >
              {usdCompact(h.valueUsd)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
