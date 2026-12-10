import { MotionConfig, motion } from "framer-motion";
import {
  Activity,
  ArrowRight,
  Check,
  Clock,
  Coins,
  Eye,
  FileCheck2,
  Fingerprint,
  GitFork,
  Layers,
  Minus,
  Network,
  Radar,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  Wallet,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { api } from "../../lib/api.ts";
import { useAsync } from "../../lib/data.ts";
import { alphaLabel, pct, short, signedPct, signedUsd, usd, usdCompact } from "../../lib/format.ts";
import { hrefOf, navigate, type Route } from "../../lib/route.ts";
import type { Showcase } from "../../lib/schemas.ts";
import { useSession } from "../../lib/session.ts";
import "./landing.css";

/** The latest real analysis of the showcase wallet, from the API; null until it loads. */
type Live = Extract<Showcase, { available: true }> | null;

const dateOf = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

function Link({ to, className, children }: { to: Route; className?: string; children: ReactNode }) {
  return (
    <a
      href={hrefOf(to)}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

function Reveal({
  children,
  delay = 0,
  className,
  onLoad = false,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  /** Animate on page load rather than on scroll; for content above the fold. */
  onLoad?: boolean;
}) {
  const shown = { opacity: 1, y: 0, filter: "blur(0px)" };
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 18, filter: "blur(6px)" }}
      {...(onLoad ? { animate: shown } : { whileInView: shown })}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.55, delay, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}

function SectionHead({
  eyebrow,
  title,
  lead,
}: {
  eyebrow: string;
  title: ReactNode;
  lead?: ReactNode;
}) {
  return (
    <Reveal className="lp-head">
      <span className="lp-eyebrow">{eyebrow}</span>
      <h2>{title}</h2>
      {lead && <p>{lead}</p>}
    </Reveal>
  );
}

function Nav() {
  const session = useSession();
  return (
    <header className="lp-nav">
      <div className="lp-nav-inner">
        <Link to="landing" className="lp-brand">
          <span className="lp-logo">K</span>
          Keel
        </Link>
        <nav className="lp-nav-links" aria-label="Sections">
          <a href="#problem">Problem</a>
          <a href="#how">How it works</a>
          <a href="#features">Features</a>
          <a href="#trust">Trust</a>
        </nav>
        <div className="lp-nav-cta">
          {session ? (
            <Link to="app" className="lp-btn lp-btn-primary lp-btn-sm">
              Dashboard
            </Link>
          ) : (
            <>
              <Link to="login" className="lp-nav-signin">
                Sign in
              </Link>
              <Link to="signup" className="lp-btn lp-btn-primary lp-btn-sm">
                Get started
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

function Hero() {
  const session = useSession();
  return (
    <section className="lp-hero" id="top">
      <div className="lp-hero-glow" aria-hidden="true" />
      <Reveal onLoad delay={0.08}>
        <h1>
          Your wallet looks diversified.
          <br />
          <span className="lp-grad">Keel shows what it depends on.</span>
        </h1>
      </Reveal>
      <Reveal onLoad delay={0.16}>
        <p className="lp-hero-lead">
          Paste a Solana wallet. Keel finds the whales and thin pools your tokens share,
          stress-tests what happens when one holding breaks, and compares holding against partial
          exits priced against a live Jupiter quote. Then rehearse the trade on paper.
        </p>
      </Reveal>
      <Reveal onLoad delay={0.24} className="lp-hero-cta">
        <Link to={session ? "app" : "signup"} className="lp-btn lp-btn-primary">
          {session ? "Open the dashboard" : "Stress-test a wallet"}
          <ArrowRight size={16} />
        </Link>
        <a href="#how" className="lp-btn lp-btn-ghost">
          See how it works
        </a>
      </Reveal>

      <motion.div
        className="lp-shot"
        initial={{ opacity: 0, y: 40, rotateX: 12 }}
        animate={{ opacity: 1, y: 0, rotateX: 0 }}
        transition={{ duration: 0.9, delay: 0.35, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="lp-shot-bar" aria-hidden="true">
          <span />
          <span />
          <span />
          <em>keel · exposure</em>
        </div>
        <img
          src="/landing/dashboard.jpg"
          alt="The Keel dashboard: a wallet's modeled holdings drawn as a graph of shared holders and pools, with the evidence for the selected link"
          width={2880}
          height={1800}
        />
      </motion.div>
    </section>
  );
}

function Sources() {
  const names = ["CoinGecko onchain", "Helius", "Jupiter", "Solana mainnet", "Supabase"];
  return (
    <section className="lp-sources" aria-label="Built on">
      <p>Built on live data and infrastructure from</p>
      <div className="lp-sources-row">
        {names.map((n) => (
          <span key={n}>{n}</span>
        ))}
      </div>
    </section>
  );
}

function Problem({ live }: { live: Live }) {
  const alone = live?.byAlpha[0];
  const items = [
    {
      icon: <Eye size={20} />,
      title: "Diversification is counted, not measured",
      body: "A list of tokens looks like a list of separate bets. If the same wallets hold most of them and they all trade against SOL in thin pools, it is closer to one bet.",
    },
    {
      icon: <GitFork size={20} />,
      title: "The shock is small. The aftershock is not.",
      body:
        live?.origin && alone ? (
          <>
            In wallet {short(live.owner)}, a {pct(live.grid.shock)} drop in {live.origin.symbol} (
            {pct(live.origin.shareOfModeled)} of the modeled holdings) costs{" "}
            {signedPct(alone.endValueUsd / live.startValueUsd - 1)} on its own. Once holders shared
            with the other tokens start selling into thin pools, the modeled loss reaches{" "}
            {signedPct(live.worstValueUsd / live.startValueUsd - 1)}.
          </>
        ) : (
          "A shock to one holding can cost little on its own. Once the holders it shares with your other tokens start selling into thin pools, the loss compounds across the wallet."
        ),
    },
    {
      icon: <Clock size={20} />,
      title: "Planning an exit by hand doesn't scale",
      body: "Pull holders for every token, cross-check wallets, read every pool, model the cascade, price the exit. Per wallet, every time the market moves. Nobody keeps that up.",
    },
  ];
  return (
    <section className="lp-section" id="problem">
      <SectionHead
        eyebrow="The problem"
        title="Portfolios break along lines you can't see."
        lead="Price charts show each token on its own. The risk that hurts lives between them: the same holders, the same pools, the same pair asset."
      />
      <div className="lp-grid-3">
        {items.map((it, i) => (
          <Reveal key={it.title} delay={i * 0.08} className="lp-card lp-problem">
            <span className="lp-icon lp-icon-red">{it.icon}</span>
            <h3>{it.title}</h3>
            <p>{it.body}</p>
          </Reveal>
        ))}
      </div>
      {live && (
        <Reveal>
          <p className="lp-footnote">
            Figures from Keel's latest analysis of wallet {short(live.owner)} (
            {dateOf(live.createdAt)}, {live.model}), with {pct(live.grid.liquidityWithdrawal)} of
            pool liquidity withdrawn, served live by the Keel API. Scenarios are conditional on
            their assumptions, not forecasts.
          </p>
        </Reveal>
      )}
    </section>
  );
}

function HowItWorks() {
  const steps = [
    {
      icon: <Wallet size={20} />,
      title: "Reconstruct",
      body: "Every SPL, Token-2022 and SOL balance in the wallet, with exact on-chain amounts. Tokens without a trustworthy price stay unknown, never $0.",
      chips: ["Helius", "CoinGecko onchain"],
    },
    {
      icon: <Network size={20} />,
      title: "Connect",
      body: "Top holders are resolved to wallets or programs, then holdings are linked by shared wallets, shared pools and a common pair asset. Every link cites its evidence.",
      chips: ["shared wallets", "shared pools", "pair asset"],
    },
    {
      icon: <Activity size={20} />,
      title: "Stress",
      body: "Shock one holding, withdraw liquidity, and let holders sell into constant-product pools round by round. Eight scenarios across how hard holders react.",
      chips: ["keel-aftershock-cp-v1"],
    },
    {
      icon: <Scale size={20} />,
      title: "Respond",
      body: "Hold vs partial exits under your limits, each priced by selling into today's pools and checked against a live Jupiter quote. Execute the winner on paper.",
      chips: ["Jupiter quote", "paper ledger"],
    },
  ];
  return (
    <section className="lp-section" id="how">
      <SectionHead
        eyebrow="How Keel works"
        title="From wallet address to a tested exit plan in under a minute."
        lead="Keel is read-only. It never asks for a signature: it reads public chain data, runs a deterministic model and shows its work."
      />
      <div className="lp-steps">
        {steps.map((s, i) => (
          <Reveal key={s.title} delay={i * 0.08} className="lp-card lp-step">
            <div className="lp-step-top">
              <span className="lp-icon">{s.icon}</span>
              <span className="lp-step-num">0{i + 1}</span>
            </div>
            <h3>{s.title}</h3>
            <p>{s.body}</p>
            <div className="lp-chips">
              {s.chips.map((c) => (
                <code key={c}>{c}</code>
              ))}
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function ScoreCard({ live }: { live: Exclude<Live, null> }) {
  return (
    <div className="lp-score">
      <div className="lp-score-head">
        <div>
          <span className="lp-muted">
            {live.origin?.symbol} −{pct(live.grid.shock)} · {short(live.owner)}
          </span>
          <div className="lp-score-num">
            {usdCompact(live.worstValueUsd)}
            <small> worst of {usdCompact(live.startValueUsd)}</small>
          </div>
        </div>
        <span className="lp-pill lp-pill-amber">Scenario</span>
      </div>
      <div className="lp-score-rows">
        {live.byAlpha.map((c) => (
          <div key={c.alpha} className="lp-score-row">
            <div className="lp-score-label">
              <span>{alphaLabel(c.alpha)}</span>
              <span className="lp-muted">
                {usdCompact(c.endValueUsd)} · {signedPct(c.endValueUsd / live.startValueUsd - 1)}
              </span>
            </div>
            <div className="lp-bar">
              <motion.span
                initial={{ width: 0 }}
                whileInView={{ width: `${(c.endValueUsd / (live.startValueUsd || 1)) * 100}%` }}
                viewport={{ once: true }}
                transition={{ duration: 0.9, ease: "easeOut" }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Features({ live }: { live: Live }) {
  const exit = live?.bestExit ?? null;
  return (
    <section className="lp-section" id="features">
      <SectionHead
        eyebrow="What's inside"
        title="One dashboard. From exposure to execution."
        lead="Everything below is live in the dashboard today, running against Solana mainnet."
      />
      <div className="lp-bento">
        <Reveal className="lp-card lp-bento-score">
          <span className="lp-icon">
            <Activity size={20} />
          </span>
          <h3>Contagion, not just the shock</h3>
          <p>
            One shock under every holder reaction the engine models. The gap between the first bar
            and the rest is the risk a price chart never shows.
          </p>
          {live && <ScoreCard live={live} />}
        </Reveal>

        <Reveal delay={0.08} className="lp-card lp-bento-shot">
          <span className="lp-icon">
            <SlidersHorizontal size={20} />
          </span>
          <h3>Plans ranked under the same scenarios</h3>
          <p>Hold vs partial exits, ranked by worst case, with the live quote beside the model.</p>
          <div className="lp-mini-shot">
            <img
              src="/landing/investigation.jpg"
              alt="Keel's response lab: candidate exit plans ranked by worst-case value, with a live Jupiter quote for the selected plan"
              loading="lazy"
              width={1032}
              height={1560}
            />
          </div>
        </Reveal>

        <Reveal className="lp-card">
          <span className="lp-icon">
            <Network size={20} />
          </span>
          <h3>Exposure graph</h3>
          <p>
            Holdings as nodes, shared holders and pools as edges. Click any link to see the wallets
            and pools behind it.
          </p>
          {live && (
            <div className="lp-stat">
              <strong>{live.links}</strong>
              <span>
                links between {live.modeledCount} holdings in wallet {short(live.owner)}
              </span>
            </div>
          )}
        </Reveal>

        <Reveal delay={0.08} className="lp-card">
          <span className="lp-icon">
            <Radar size={20} />
          </span>
          <h3>Most damaging origin</h3>
          <p>
            Keel tries every holding as the shock origin and opens on the one that hurts the wallet
            most, so the default view is the worst case, not a convenient one.
          </p>
        </Reveal>

        <Reveal delay={0.16} className="lp-card">
          <span className="lp-icon">
            <Coins size={20} />
          </span>
          <h3>Live Jupiter quote</h3>
          <p>
            Every exit leg is quoted against Jupiter, next to the model's proceeds.
            {exit?.quote && live
              ? ` For "${exit.label}" on ${short(live.owner)}, the live quote is ${signedPct(exit.quote.gap)} vs the model.`
              : ""}
          </p>
        </Reveal>

        <Reveal className="lp-card">
          <span className="lp-icon">
            <Users size={20} />
          </span>
          <h3>Holders, resolved</h3>
          <p>
            Top token accounts read from Solana through Helius and resolved to wallets or programs,
            so pools and vaults are never counted as sellers.
          </p>
        </Reveal>

        <Reveal delay={0.08} className="lp-card lp-bento-wide">
          <div>
            <span className="lp-icon">
              <FileCheck2 size={20} />
            </span>
            <h3>Paper trading with a real ledger</h3>
            <p>
              Execute the chosen plan into a paper account. Exact raw amounts, an append-only ledger
              and idempotent fills, so a double click never trades twice.
            </p>
          </div>
          {exit && (
            <ul className="lp-alerts" aria-label="The best exit plan for the showcase wallet">
              {[
                ["gap", `${exit.label} · ${signedUsd(exit.vsHoldWorstUsd)} worst case vs holding`],
                ...(exit.quote
                  ? [
                      [
                        "gap",
                        `Jupiter quote ${usd(exit.quote.outUsd)} · ${signedPct(exit.quote.gap)} vs model`,
                      ],
                    ]
                  : []),
                [
                  "brief",
                  exit.withinLimits
                    ? `Within the default limits · ${Math.round(exit.costBps)} bps execution cost`
                    : `Outside the default limits: ${exit.rejected[0] ?? ""}`,
                ],
              ].map(([kind, text]) => (
                <li key={text}>
                  <span className={`lp-dot lp-dot-${kind}`} aria-hidden="true" />
                  {text}
                </li>
              ))}
            </ul>
          )}
        </Reveal>
      </div>
    </section>
  );
}

function Trust() {
  const items = [
    {
      icon: <ShieldCheck size={18} />,
      title: "Read-only by design",
      body: "No wallet connection, no signatures, no keys. Keel reads public chain data; trades only ever happen on paper.",
    },
    {
      icon: <Layers size={18} />,
      title: "Every link cites evidence",
      body: "Each connection between holdings lists the wallets, pools or pair asset behind it, with the source and fetch time of the data.",
    },
    {
      icon: <Minus size={18} />,
      title: "Unknown stays unknown",
      body: "Tokens without a trustworthy price or pool are counted and listed, never valued at $0 and never quietly dropped from the totals.",
    },
    {
      icon: <Fingerprint size={18} />,
      title: "Reproducible results",
      body: "The engine is deterministic and versioned. Each analysis is hashed with SHA-256, so the same inputs always give the same scenarios.",
    },
    {
      icon: <Scale size={18} />,
      title: "Assumptions on the page",
      body: "Every scenario prints the assumptions it ran under. Scenarios are conditional, labeled as such, and never presented as a forecast.",
    },
    {
      icon: <Check size={18} />,
      title: "Exact amounts, end to end",
      body: "Raw token amounts stay integers from chain to paper ledger. Fees are inside proceeds and never charged twice.",
    },
  ];
  return (
    <section className="lp-section" id="trust">
      <SectionHead
        eyebrow="Built to be checked"
        title="A risk model you can audit."
        lead="A stress number is only useful if you can see where it came from. Every figure in Keel traces back to on-chain data and a printed assumption."
      />
      <div className="lp-grid-3 lp-trust">
        {items.map((it, i) => (
          <Reveal key={it.title} delay={(i % 3) * 0.08} className="lp-trust-item">
            <span className="lp-icon lp-icon-sm">{it.icon}</span>
            <div>
              <h3>{it.title}</h3>
              <p>{it.body}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

type Mark = "yes" | "no" | "partly";

function MarkCell({ mark }: { mark: Mark }) {
  if (mark === "yes") {
    return (
      <span className="lp-mark lp-mark-yes" title="Yes">
        <Check size={16} />
      </span>
    );
  }
  if (mark === "no") {
    return (
      <span className="lp-mark lp-mark-no" title="No">
        <X size={16} />
      </span>
    );
  }
  return <span className="lp-mark lp-mark-partly">Partly</span>;
}

function Compare() {
  const rows: { label: string; bot: Mark; chat: Mark; keel: Mark }[] = [
    { label: "Values every token in the wallet", bot: "yes", chat: "partly", keel: "yes" },
    { label: "Finds holders shared across tokens", bot: "no", chat: "no", keel: "yes" },
    { label: "Models contagion through thin pools", bot: "no", chat: "no", keel: "yes" },
    { label: "Ranks exits under the same scenarios", bot: "no", chat: "no", keel: "yes" },
    { label: "Prices exits against a live quote", bot: "partly", chat: "no", keel: "yes" },
    { label: "Every link cites its data", bot: "no", chat: "no", keel: "yes" },
  ];
  return (
    <section className="lp-section">
      <SectionHead
        eyebrow="Why Keel"
        title="Not another portfolio tracker. Not another price chart."
      />
      <Reveal className="lp-card lp-compare">
        <table>
          <thead>
            <tr>
              <th scope="col">
                <span className="lp-sr">Capability</span>
              </th>
              <th scope="col">Portfolio tracker</th>
              <th scope="col">General AI chatbot</th>
              <th scope="col" className="lp-compare-us">
                Keel
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                <td>
                  <MarkCell mark={r.bot} />
                </td>
                <td>
                  <MarkCell mark={r.chat} />
                </td>
                <td className="lp-compare-us">
                  <MarkCell mark={r.keel} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Reveal>
    </section>
  );
}

function FinalCta() {
  const session = useSession();
  return (
    <section className="lp-section">
      <Reveal className="lp-final">
        <div className="lp-final-glow" aria-hidden="true" />
        <span className="lp-eyebrow">See it work</span>
        <h2>Find out what your wallet really holds.</h2>
        <p>
          Create an account, paste any Solana wallet and get its exposure graph, stress scenarios
          and ranked exit plans in under a minute.
        </p>
        <div className="lp-hero-cta">
          <Link to={session ? "app" : "signup"} className="lp-btn lp-btn-primary">
            {session ? "Open the dashboard" : "Create an account"}
            <ArrowRight size={16} />
          </Link>
          {!session && (
            <Link to="login" className="lp-btn lp-btn-ghost">
              Sign in
            </Link>
          )}
        </div>
      </Reveal>
    </section>
  );
}

function Footer() {
  return (
    <footer className="lp-footer">
      <div className="lp-footer-inner">
        <div>
          <Link to="landing" className="lp-brand">
            <span className="lp-logo">K</span>
            Keel
          </Link>
          <p>Hidden-exposure stress testing for Solana portfolios.</p>
        </div>
        <div className="lp-footer-links">
          <Link to="app">Dashboard</Link>
          <Link to="login">Sign in</Link>
          <Link to="signup">Create account</Link>
        </div>
      </div>
      <p className="lp-footer-note">
        Data provided by{" "}
        <a
          className="lp-underline"
          href="https://www.coingecko.com"
          target="_blank"
          rel="noopener noreferrer"
        >
          CoinGecko
        </a>{" "}
        · On-chain data provided by{" "}
        <a
          className="lp-underline"
          href="https://www.geckoterminal.com"
          target="_blank"
          rel="noopener noreferrer"
        >
          GeckoTerminal
        </a>{" "}
        · holders from Helius · quotes from Jupiter. Observed data and conditional models, not
        financial advice.
      </p>
    </footer>
  );
}

export default function LandingPage() {
  const showcase = useAsync("showcase", api.showcase);
  const live = showcase.data?.available ? showcase.data : null;
  return (
    <MotionConfig reducedMotion="user">
      <div className="lp">
        <Nav />
        <main>
          <Hero />
          <Sources />
          <Problem live={live} />
          <HowItWorks />
          <Features live={live} />
          <Trust />
          <Compare />
          <FinalCta />
        </main>
        <Footer />
      </div>
    </MotionConfig>
  );
}
