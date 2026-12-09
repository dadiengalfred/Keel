import { ErrorState, PageSkeleton } from "../components/keel/kit.tsx";
import { C, Card, Pill, Row } from "../components/ui/Shared.tsx";
import { useMeta } from "../lib/data.ts";
import { usd } from "../lib/format.ts";
import type { Meta } from "../lib/schemas.ts";

const pctOf = (f: number) => `${Number((f * 100).toFixed(1))}%`;
const list = (xs: string[]) =>
  xs.length > 1 ? `${xs.slice(0, -1).join(", ")} or ${xs.at(-1)}` : (xs[0] ?? "");

/** The pipeline in words; every threshold is the API's own value. */
function steps(m: Meta) {
  const { engine, policy } = m;
  return [
    {
      title: "Wallet reconstruction",
      body: "Every SPL, Token-2022 and native SOL balance, aggregated per mint. Raw amounts stay exact integers end to end. A token without a price is counted and listed but never valued.",
    },
    {
      title: "Trusted liquidity",
      body: `A pool counts only if it is paired with ${list(engine.referenceAssets)} and prices the token within ${pctOf(engine.maxPoolPriceDeviation)} of market. Unfiltered pool lists contain spam pools reporting billions in reserves.`,
    },
    {
      title: "Modeled holdings",
      body: `The ${engine.maxModeled} largest priced holdings worth at least ${usd(engine.minModeledUsd)} are modeled. Everything else is listed with the reason and kept out of every scenario total.`,
    },
    {
      title: "Holders and links",
      body: "The largest token accounts are resolved to wallets or programs. Two holdings are linked by wallets holding both, by pools trading one against the other, or by a common pair asset. Every link cites evidence.",
    },
    {
      title: "Plans",
      body: `Hold plus ${engine.exitFractions.map(pctOf).join(" / ")} exits of the most exposed holdings and two-leg combinations, each sold into today's pools, then run through the same scenarios. Default limits: ${pctOf(policy.perToken)} of modeled value per token, ${pctOf(policy.turnover)} in total, ${policy.maxSlippageBps} bps execution cost.`,
    },
    {
      title: "Paper execution",
      body: "Exact fractions of raw balances are debited and simulated USDC is credited, floored to whole micro-units. Fees sit inside the proceeds and are never charged twice. Fills are idempotent and hashed.",
    },
  ];
}

const listStyle = {
  display: "grid",
  gap: 8,
  fontSize: 13,
  color: C.muted,
  lineHeight: 1.55,
  padding: "4px 0 8px 18px",
} as const;

export default function Methodology() {
  const meta = useMeta();
  if (meta.error && !meta.data) return <ErrorState message={meta.error} retry={meta.retry} />;
  const m = meta.data;
  if (!m) return <PageSkeleton />;

  return (
    <div style={{ display: "grid", gap: 16, maxWidth: 1100 }}>
      <Card
        title="What Keel does"
        sub="Read-only risk analysis and paper execution for Solana wallets"
      >
        <p style={{ fontSize: 13, color: C.muted, lineHeight: 1.6, padding: "4px 0 8px" }}>
          A wallet can look diversified while every token in it depends on the same whale wallets
          and the same thin liquidity. Keel finds those shared dependencies, stress-tests what
          happens when one holding breaks, and compares holding against partial exits under the same
          scenarios, your limits and real execution costs. It never asks for a signature, and none
          of its output is a forecast or investment advice.
        </p>
      </Card>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: 16,
        }}
      >
        <Card title="Stress engine" sub={m.model} action={<Pill col={C.blue}>Model</Pill>}>
          <ol style={listStyle}>
            {m.assumptions.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ol>
        </Card>
        <div style={{ display: "grid", gap: 16, alignContent: "start" }}>
          <Card title="Data sources" sub={m.network} action={<Pill col={C.green}>Observed</Pill>}>
            {m.sources.map((s) => (
              <Row
                key={s.name}
                label={s.name}
                val={<span style={{ color: C.subtle, fontSize: 12 }}>{s.use}</span>}
              />
            ))}
          </Card>
          <Card title="Limits on this server">
            <Row
              label="Analyses"
              val={`${m.limits.analyses.max} per ${m.limits.analyses.windowSeconds / 60} min per client`}
            />
            <Row
              label="Live quotes"
              val={`${m.limits.quotes.max} per ${m.limits.quotes.windowSeconds} s per client`}
            />
            <Row
              label="Repeat analyses"
              val={`Reused for ${m.limits.reuseSeconds} s unless you re-read the chain`}
            />
          </Card>
        </div>
      </div>

      <Card title="Pipeline">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
            gap: 16,
            padding: "6px 0 10px",
          }}
        >
          {steps(m).map((s, i) => (
            <div key={s.title} style={{ display: "flex", gap: 12 }}>
              <span style={{ fontSize: 12, color: C.faint, paddingTop: 2 }}>0{i + 1}</span>
              <div>
                <div style={{ fontSize: 14, fontWeight: 500, color: C.text }}>{s.title}</div>
                <div style={{ fontSize: 13, color: C.subtle, lineHeight: 1.55, marginTop: 2 }}>
                  {s.body}
                </div>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card title="Known limits" action={<Pill col={C.amber}>Read before trusting a number</Pill>}>
        <ul style={listStyle}>
          <li>
            Liquidity is DEX-only. Centralised exchange depth is not modeled, so stressed losses are
            conservative and often severe for thinly traded tokens.
          </li>
          <li>
            Top-holder lists are capped by the RPC, and wallets can be exchanges or custodians that
            would not sell like individuals.
          </li>
          <li>
            Holdings are priced on their own pools: a SOL move does not reprice tokens through their
            SOL pairs.
          </li>
          <li>Shared ownership is a channel, not a prediction that holders will sell together.</li>
        </ul>
      </Card>
    </div>
  );
}
