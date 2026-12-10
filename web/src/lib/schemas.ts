import { z } from "zod";

// Mirrors of the Keel API's responses. The web app ships from its own repo with no backend
// packages, so the browser keeps its own copy and validates every response against it.

export const Provenance = z.object({
  source: z.string(),
  endpoint: z.string(),
  fetchedAt: z.string(),
  observedAt: z.string().nullable(),
  isFixture: z.boolean(),
});
export type Provenance = z.infer<typeof Provenance>;

export const Position = z.object({
  mint: z.string(),
  symbol: z.string().nullable(),
  name: z.string().nullable(),
  amountRaw: z.string(),
  decimals: z.number(),
  amount: z.string(),
  tokenAccounts: z.number(),
  program: z.enum(["native", "spl", "token2022"]),
  priceUsd: z.string().nullable(),
  valueUsd: z.number().nullable(),
});
export type Position = z.infer<typeof Position>;

export const Portfolio = z.object({
  owner: z.string(),
  slot: z.number(),
  observedAt: z.string(),
  positions: z.array(Position),
  knownValueUsd: z.number(),
  pricedCount: z.number(),
  unpricedCount: z.number(),
  provenance: z.array(Provenance),
});
export type Portfolio = z.infer<typeof Portfolio>;

const PoolRef = z.object({
  address: z.string(),
  name: z.string(),
  dex: z.string().nullable(),
  reserveUsd: z.number(),
  pairedMint: z.string().nullable(),
  tokenPriceUsd: z.number().nullable(),
});
export type PoolRef = z.infer<typeof PoolRef>;

export const OwnerKind = z.enum(["wallet", "program", "unknown", "self"]);
export type OwnerKind = z.infer<typeof OwnerKind>;

const Holding = z.object({
  mint: z.string(),
  marketMint: z.string(),
  symbol: z.string(),
  valueUsd: z.number().nullable(),
  status: z.enum(["modeled", "unmodeled"]),
  reason: z.string().nullable(),
  priceUsd: z.number().nullable(),
  decimals: z.number(),
  amountRaw: z.string(),
  liquidityUsd: z.number(),
  pools: z.array(PoolRef),
  otherPools: z.array(PoolRef),
  supplyRaw: z.string().nullable(),
  holders: z.array(
    z.object({ owner: z.string(), kind: OwnerKind, amountRaw: z.string(), sharePct: z.number() }),
  ),
  exchangeDepthUsd: z.number().default(0),
  exchangeVenues: z.array(z.string()).default([]),
  holdersUnavailable: z.boolean(),
  holdersNote: z.string().nullable().default(null),
  pairedWith: z.array(z.object({ mint: z.string(), sharePct: z.number() })),
  evidenceIds: z.array(z.string()),
});
export type Holding = z.infer<typeof Holding>;

const Link = z.object({
  a: z.string(),
  b: z.string(),
  sharedWallets: z.array(
    z.object({ owner: z.string(), shareOfAPct: z.number(), shareOfBPct: z.number() }),
  ),
  sharedPools: z.array(PoolRef),
  commonPair: z
    .object({ mint: z.string(), shareOfAPct: z.number(), shareOfBPct: z.number() })
    .nullable(),
  evidenceIds: z.array(z.string()),
});
export type Link = z.infer<typeof Link>;

export const Evidence = z.object({ id: z.string(), text: z.string(), provenance: Provenance });
export type Evidence = z.infer<typeof Evidence>;

export const Exposure = z.object({
  owner: z.string(),
  observedAt: z.string(),
  holdings: z.array(Holding),
  links: z.array(Link),
  coverage: z.object({
    modeledValueUsd: z.number(),
    unmodeledValueUsd: z.number(),
    unpricedCount: z.number(),
    modeledCount: z.number(),
    unmodeledCount: z.number(),
  }),
  evidence: z.array(Evidence),
});
export type Exposure = z.infer<typeof Exposure>;

export const Grid = z.object({
  origin: z.string(),
  shock: z.number(),
  liquidityWithdrawal: z.number(),
});
export type Grid = z.infer<typeof Grid>;

const RoundAsset = z.object({
  mint: z.string(),
  priceUsd: z.number(),
  drawdown: z.number(),
  soldTokens: z.number(),
  soldUsd: z.number(),
});

export const ScenarioRun = z.object({
  alpha: z.number(),
  liquidityWithdrawal: z.number(),
  startValueUsd: z.number(),
  endValueUsd: z.number(),
  byAsset: z.array(
    z.object({
      mint: z.string(),
      startValueUsd: z.number(),
      endValueUsd: z.number(),
      drawdown: z.number(),
    }),
  ),
  rounds: z.array(z.object({ round: z.number(), assets: z.array(RoundAsset) })),
});
export type ScenarioRun = z.infer<typeof ScenarioRun>;

export const Scenarios = z.object({
  grid: Grid,
  model: z.string(),
  assumptions: z.array(z.string()),
  label: z.string(),
  startValueUsd: z.number(),
  range: z.object({ worstValueUsd: z.number(), bestValueUsd: z.number() }),
  results: z.array(ScenarioRun),
});
export type Scenarios = z.infer<typeof Scenarios>;

export const Policy = z.object({
  maxNotionalUsd: z.number(),
  maxTurnoverUsd: z.number(),
  maxSlippageBps: z.number(),
  allowedMints: z.array(z.string()).optional(),
});
export type Policy = z.infer<typeof Policy>;

export const Analysis = z.object({
  id: z.string(),
  owner: z.string(),
  createdAt: z.string(),
  model: z.string(),
  hash: z.string(),
  params: z.object({
    origin: z.string().nullable(),
    shock: z.number(),
    liquidityWithdrawal: z.number(),
  }),
  portfolio: Portfolio,
  exposure: Exposure,
  scenarios: Scenarios.nullable(),
  /** Starting limits scaled to this wallet, chosen by the API. */
  defaultPolicy: Policy,
});
export type Analysis = z.infer<typeof Analysis>;

const Leg = z.object({
  mint: z.string(),
  symbol: z.string(),
  fraction: z.number(),
  tokens: z.number(),
  markUsd: z.number(),
  proceedsUsd: z.number(),
  slippageBps: z.number(),
});

export const Candidate = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.enum(["hold", "exit"]),
  legs: z.array(Leg),
  turnoverUsd: z.number(),
  costUsd: z.number(),
  proceedsUsd: z.number(),
  worstValueUsd: z.number(),
  bestValueUsd: z.number(),
  worstLossUsd: z.number(),
  vsHoldWorstUsd: z.number(),
  rejected: z.array(z.string()),
  rank: z.number().nullable(),
});
export type Candidate = z.infer<typeof Candidate>;

export const PlanReport = z.object({
  analysisId: z.string(),
  policy: Policy,
  model: z.string(),
  assumptions: z.array(z.string()),
  label: z.string(),
  startMarkUsd: z.number(),
  grid: Grid,
  scenarios: z.number(),
  exposed: z.array(z.object({ mint: z.string(), symbol: z.string(), worstLossUsd: z.number() })),
  candidates: z.array(Candidate),
});
export type PlanReport = z.infer<typeof PlanReport>;

export const Quote = z.discriminatedUnion("available", [
  z.object({
    available: z.literal(true),
    inputMint: z.string(),
    outputMint: z.string(),
    inAmountRaw: z.string(),
    outAmountRaw: z.string(),
    minOutRaw: z.string(),
    slippageBps: z.number(),
    priceImpactPct: z.number(),
    route: z.array(z.object({ label: z.string(), percent: z.number() })),
    contextSlot: z.number().nullable(),
    fetchedAt: z.string(),
    source: z.literal("jupiter"),
  }),
  z.object({ available: z.literal(false), reason: z.string(), fetchedAt: z.string() }),
]);
export type Quote = z.infer<typeof Quote>;

export const PaperAccount = z.object({
  id: z.string(),
  user_id: z.string(),
  analysis_id: z.string(),
  label: z.string(),
  created_at: z.string(),
  owner: z.string(),
  fill_state: z.string().nullable(),
});
export type PaperAccount = z.infer<typeof PaperAccount>;

const FillLeg = z.object({
  mint: z.string(),
  symbol: z.string(),
  fraction: z.number(),
  soldRaw: z.string(),
  soldAmount: z.string(),
  markUsd: z.number(),
  proceedsUsd: z.number(),
  proceedsRaw: z.string(),
  feeUsd: z.number(),
  slippageBps: z.number(),
});

export const Fill = z.object({
  id: z.string(),
  account_id: z.string(),
  idempotency_key: z.string(),
  candidate_id: z.string(),
  state: z.enum(["RECONCILED", "REJECTED", "FAILED"]),
  result: z.object({
    label: z.string(),
    legs: z.array(FillLeg),
    proceedsUsd: z.number(),
    costUsd: z.number(),
    worstValueUsd: z.number(),
    vsHoldWorstUsd: z.number(),
    grid: Grid,
    policy: Policy,
    analysisHash: z.string(),
    model: z.string(),
  }),
  hash: z.string(),
  created_at: z.string(),
});
export type Fill = z.infer<typeof Fill>;

export const LedgerRow = z.object({
  id: z.number(),
  fill_id: z.string().nullable(),
  mint: z.string(),
  symbol: z.string(),
  decimals: z.number(),
  kind: z.enum(["opening", "debit", "credit"]),
  delta_raw: z.string(),
  created_at: z.string(),
});
export type LedgerRow = z.infer<typeof LedgerRow>;

export const PaperDetail = z.object({
  account: PaperAccount,
  ledger: z.array(LedgerRow),
  fill: Fill.nullable(),
  balances: z.array(
    z.object({ mint: z.string(), symbol: z.string(), decimals: z.number(), raw: z.string() }),
  ),
  isSimulated: z.literal(true),
});
export type PaperDetail = z.infer<typeof PaperDetail>;

export const ExecuteResult = z.object({ fill: Fill, replayed: z.boolean() });

export const ApiError = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

const Range = z.object({ min: z.number(), max: z.number() });
const RateLimit = z.object({ max: z.number(), windowSeconds: z.number() });

export const Meta = z.object({
  model: z.string(),
  assumptions: z.array(z.string()),
  network: z.string(),
  sources: z.array(z.object({ name: z.string(), use: z.string() })),
  engine: z.object({
    swapFee: z.number(),
    maxRounds: z.number(),
    alphas: z.array(z.number()),
    maxModeled: z.number(),
    minModeledUsd: z.number(),
    maxPoolPriceDeviation: z.number(),
    referenceAssets: z.array(z.string()),
    exitFractions: z.array(z.number()),
  }),
  scenario: z.object({
    defaultShock: z.number(),
    defaultLiquidityWithdrawal: z.number(),
    shock: Range,
    liquidityWithdrawal: Range,
    shockPresets: z.array(z.number()),
    withdrawalPresets: z.array(z.number()),
  }),
  policy: z.object({ perToken: z.number(), turnover: z.number(), maxSlippageBps: z.number() }),
  limits: z.object({ analyses: RateLimit, quotes: RateLimit, reuseSeconds: z.number() }),
  examples: z.array(
    z.object({
      owner: z.string(),
      latest: z
        .object({
          id: z.string(),
          createdAt: z.string(),
          knownValueUsd: z.number(),
          modeledValueUsd: z.number(),
          modeledCount: z.number(),
          links: z.number(),
        })
        .nullable(),
    }),
  ),
});
export type Meta = z.infer<typeof Meta>;

export const Showcase = z.discriminatedUnion("available", [
  z.object({ available: z.literal(false), reason: z.string() }),
  z.object({
    available: z.literal(true),
    analysisId: z.string(),
    owner: z.string(),
    createdAt: z.string(),
    model: z.string(),
    knownValueUsd: z.number(),
    positionsCount: z.number(),
    unpricedCount: z.number(),
    modeledValueUsd: z.number(),
    modeledCount: z.number(),
    links: z.number(),
    origin: z
      .object({ symbol: z.string(), valueUsd: z.number(), shareOfModeled: z.number() })
      .nullable(),
    grid: Grid,
    startValueUsd: z.number(),
    worstValueUsd: z.number(),
    byAlpha: z.array(z.object({ alpha: z.number(), endValueUsd: z.number() })),
    policy: Policy,
    topPlan: z.string().nullable(),
    bestExit: z
      .object({
        label: z.string(),
        withinLimits: z.boolean(),
        rejected: z.array(z.string()),
        vsHoldWorstUsd: z.number(),
        proceedsUsd: z.number(),
        costBps: z.number(),
        quote: z.object({ outUsd: z.number(), gap: z.number(), fetchedAt: z.string() }).nullable(),
      })
      .nullable(),
  }),
]);
export type Showcase = z.infer<typeof Showcase>;

const Statement = z.object({ text: z.string(), facts: z.array(z.string()) });

export const ExplainResult = z.discriminatedUnion("available", [
  z.object({ available: z.literal(false), reason: z.string() }),
  z.object({
    available: z.literal(true),
    view: z.enum(["stress", "response"]),
    facts: z.array(z.object({ id: z.string(), text: z.string() })),
    summary: Statement,
    points: z.array(Statement),
    dropped: z.number(),
    model: z.string(),
    generatedAt: z.string(),
    label: z.string(),
  }),
]);
export type ExplainResult = z.infer<typeof ExplainResult>;
