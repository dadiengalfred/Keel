import cors from "@fastify/cors";
import {
  ALPHA_GRID,
  buildFacts,
  type Candidate,
  comparePlans,
  ENGINE_ASSUMPTIONS,
  ENGINE_MODEL,
  type EngineAsset,
  EngineInputError,
  EXIT_FRACTIONS,
  type ExplainView,
  type Explanation,
  type Exposure,
  engineAssets,
  explainPrompt,
  type Fact,
  GridSchema,
  InvalidAddressError,
  isSolanaAddress,
  type LedgerEntry,
  MAX_MODELED,
  MAX_POOL_PRICE_DEVIATION,
  MAX_ROUNDS,
  MIN_MODELED_USD,
  mostDamagingOrigin,
  NATIVE_SOL,
  openingBalances,
  PAPER_USDC,
  PaperError,
  POLICY_SHARES,
  PolicySchema,
  type Portfolio,
  parseExplanation,
  policyForValue,
  REFERENCE_MINTS,
  reconcile,
  runScenario,
  SHOCK_RANGE,
  SWAP_FEE,
  gridParams as scenarioGrid,
  sha256,
  simulateFill,
  WITHDRAWAL_RANGE,
  WSOL_MINT,
} from "@keel/core";
import { AuthError, type AuthGate, type AuthUser } from "@repo/auth";
import type { ApiError } from "@repo/contracts";
import type { ChatModel } from "@repo/llm";
import type { Logger } from "@repo/runtime";
import Fastify, {
  type FastifyBaseLogger,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from "fastify";
import { z } from "zod";
import type { QuoteRequest, QuoteView } from "./jupiter.ts";
import type { AnalysisRow, KeelStoreLike, LedgerRow } from "./store.ts";

export interface AppDeps {
  logger: Logger;
  corsOrigins: string[];
  auth: AuthGate;
  store: KeelStoreLike;
  /** Reads a wallet and its exposure from providers; the expensive part of an analysis. */
  analyze: (owner: string) => Promise<{ portfolio: Portfolio; exposure: Exposure }>;
  quote: (req: QuoteRequest) => Promise<QuoteView>;
  /** Data sources as configured on this server, shown on the methodology page. */
  sources: { name: string; use: string }[];
  network: string;
  /** Public wallets offered as examples in the dashboard. */
  examples: string[];
  /** Wallet whose latest analysis supplies the landing page's figures; null disables it. */
  showcase: string | null;
  /** Writes grounded explanations; null when no model is configured. */
  llm: ChatModel | null;
  now?: () => number;
  /** Shared judge account whose password is public; it may not change it. */
  demoEmail?: string | null;
}

export type AnalyzeFn = AppDeps["analyze"];

/** Re-analysing the same wallet within this window returns the stored analysis: data is fresh. */
const REUSE_ANALYSIS_MS = 120_000;
const DEFAULT_SHOCK = 0.3;
const DEFAULT_WITHDRAWAL = 0.25;
// Choices offered by the stress page; any value inside the ranges is still accepted.
const SHOCK_PRESETS = [0.1, 0.2, 0.3, 0.5, 0.7, 0.9];
const WITHDRAWAL_PRESETS = [0, 0.25, 0.5, 0.75];
const ANALYSIS_LIMIT = { max: 8, windowSeconds: 300 };
const QUOTE_LIMIT = { max: 60, windowSeconds: 60 };
/** The landing page's figures are re-read from chain when the stored analysis is older than this. */
const SHOWCASE_MAX_AGE_MS = 6 * 60 * 60_000;
/** Showcase quotes hit Jupiter; one per this window is plenty for a marketing page. */
const SHOWCASE_TTL_MS = 10 * 60_000;
const META_TTL_MS = 60_000;
const EXPLAIN_LIMIT = { max: 20, windowSeconds: 300 };
/** A failed check is retried with the reasons; past that the page shows no explanation. */
const EXPLAIN_ATTEMPTS = 3;
const EXPLAIN_CACHE_SIZE = 200;

const AnalyzeBody = z.object({
  owner: z.string().trim().min(32).max(44),
  shock: z.number().min(SHOCK_RANGE.min).max(SHOCK_RANGE.max).optional(),
  liquidityWithdrawal: z.number().min(WITHDRAWAL_RANGE.min).max(WITHDRAWAL_RANGE.max).optional(),
  /** Ignore a recent analysis of the same wallet and read the chain again. */
  fresh: z.boolean().optional(),
});
const PlanBody = z.object({ grid: GridSchema.optional(), policy: PolicySchema.optional() });
const ExplainBody = z.object({
  view: z.enum(["stress", "response"]),
  grid: GridSchema,
  policy: PolicySchema.optional(),
});
const AccountBody = z.object({ analysisId: z.uuid(), label: z.string().trim().max(60).optional() });
const ExecuteBody = z.object({
  candidateId: z.string().min(1).max(200),
  grid: GridSchema,
  policy: PolicySchema,
  idempotencyKey: z.string().min(8).max(100),
});
const QuoteQuery = z.object({
  inputMint: z.string(),
  outputMint: z.string().default(PAPER_USDC.mint),
  amountRaw: z.string().regex(/^[1-9]\d{0,29}$/),
  slippageBps: z.coerce.number().int().min(1).max(5_000).default(100),
});
const IdParam = z.object({ id: z.uuid() });
const LoginBody = z.object({
  email: z.string().trim().min(3).max(320),
  password: z.string().min(1).max(512),
});
const SignupBody = z.object({ email: z.email().max(320), password: z.string().min(8).max(72) });
const RefreshBody = z.object({ refreshToken: z.string().min(1).max(4096) });
const PasswordBody = z.object({
  currentPassword: z.string().min(1).max(512),
  newPassword: z.string().min(8).max(72),
});

const AUTH_ERROR_CODES = {
  400: "bad_request",
  401: "unauthorized",
  403: "forbidden",
  409: "conflict",
  429: "rate_limited",
  502: "upstream_error",
} as const;

function deny(reply: FastifyReply, status: number, code: string, message: string) {
  const body: ApiError = { error: { code, message } };
  return reply.status(status).send(body);
}

/** Fixed-window limiter per client key; analyses fan out to ~40 provider calls each. */
function limiter(max: number, windowMs: number, now: () => number) {
  const hits = new Map<string, { start: number; count: number }>();
  return (key: string): boolean => {
    const t = now();
    const entry = hits.get(key);
    if (!entry || t - entry.start >= windowMs) {
      if (hits.size > 10_000) hits.clear();
      hits.set(key, { start: t, count: 1 });
      return true;
    }
    entry.count += 1;
    return entry.count <= max;
  };
}

const marketMint = (mint: string) => (mint === NATIVE_SOL ? WSOL_MINT : mint);

/** Defaults the shock to the holding where it does the most modeled damage to the portfolio. */
function defaultGrid(exposure: Exposure, shock?: number, withdrawal?: number) {
  const s = shock ?? DEFAULT_SHOCK;
  const w = withdrawal ?? DEFAULT_WITHDRAWAL;
  const ranked = mostDamagingOrigin(engineAssets(exposure), s, w);
  return { origin: ranked[0]?.mint ?? null, shock: s, liquidityWithdrawal: w };
}

/** Every scenario in the grid, with round-by-round playback. Deterministic from the snapshot. */
function scenarios(assets: EngineAsset[], grid: z.infer<typeof GridSchema>) {
  const results = scenarioGrid(grid).map((params) => runScenario(assets, params));
  const ends = results.map((r) => r.endValueUsd);
  return {
    grid,
    model: ENGINE_MODEL,
    assumptions: ENGINE_ASSUMPTIONS,
    label: "Conditional scenarios, not forecasts",
    startValueUsd: results[0]?.startValueUsd ?? 0,
    range: { worstValueUsd: Math.min(...ends), bestValueUsd: Math.max(...ends) },
    results: results.map((r) => ({
      alpha: r.params.alpha,
      liquidityWithdrawal: r.params.liquidityWithdrawal,
      startValueUsd: r.startValueUsd,
      endValueUsd: r.endValueUsd,
      byAsset: r.byAsset,
      rounds: r.rounds,
    })),
  };
}

function analysisView(row: AnalysisRow) {
  const assets = engineAssets(row.exposure);
  const origin = row.params.origin;
  return {
    defaultPolicy: policyForValue(row.exposure.coverage.modeledValueUsd),
    id: row.id,
    owner: row.owner,
    createdAt: row.created_at,
    model: row.model,
    hash: row.hash,
    params: row.params,
    portfolio: row.portfolio,
    exposure: row.exposure,
    scenarios: origin && assets.length > 0 ? scenarios(assets, { ...row.params, origin }) : null,
  };
}

function balancesOf(ledger: LedgerRow[]) {
  const entries: LedgerEntry[] = ledger.map((l) => ({
    mint: l.mint,
    symbol: l.symbol,
    decimals: l.decimals,
    kind: l.kind,
    deltaRaw: BigInt(l.delta_raw),
  }));
  return reconcile(entries).map((b) => ({ ...b, raw: b.raw.toString() }));
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const now = deps.now ?? Date.now;
  const loggerInstance: FastifyBaseLogger = deps.logger;
  const app = Fastify({ loggerInstance, disableRequestLogging: true, trustProxy: true });
  await app.register(cors, { origin: deps.corsOrigins, methods: ["GET", "POST"] });

  const analysisLimit = limiter(ANALYSIS_LIMIT.max, ANALYSIS_LIMIT.windowSeconds * 1000, now);
  const quoteLimit = limiter(QUOTE_LIMIT.max, QUOTE_LIMIT.windowSeconds * 1000, now);
  const explainLimit = limiter(EXPLAIN_LIMIT.max, EXPLAIN_LIMIT.windowSeconds * 1000, now);
  // Same snapshot, view, grid and limits give the same facts, so the explanation is reused.
  const explanations = new Map<string, Promise<ExplainResult>>();

  const createAnalysis = async (
    owner: string,
    userId: string | null,
    shock?: number,
    liquidityWithdrawal?: number,
  ) => {
    const { portfolio, exposure } = await deps.analyze(owner);
    const params = defaultGrid(exposure, shock, liquidityWithdrawal);
    return deps.store.insertAnalysis({
      owner,
      userId,
      params,
      portfolio,
      exposure,
      model: ENGINE_MODEL,
      hash: sha256({ owner, params, portfolio, exposure, model: ENGINE_MODEL }),
    });
  };

  app.setErrorHandler((error: { statusCode?: number; message: string }, request, reply) => {
    if (error instanceof InvalidAddressError || error instanceof EngineInputError) {
      return deny(reply, 400, "bad_request", error.message);
    }
    if (error instanceof PaperError) return deny(reply, 422, "unprocessable", error.message);
    const status = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
    if (status >= 500) request.log.error({ err: error }, "request failed");
    return deny(
      reply,
      status,
      status >= 500 ? "internal_error" : "bad_request",
      status >= 500 ? "Something went wrong" : error.message,
    );
  });

  const userOf = (request: FastifyRequest) => deps.auth.authenticate(request.headers.authorization);
  const requireUser = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<AuthUser | null> => {
    const user = await userOf(request);
    if (!user) deny(reply, 401, "unauthorized", "Sign in to use paper trading");
    return user;
  };
  const session = async (reply: FastifyReply, start: () => Promise<unknown>) => {
    try {
      return await start();
    } catch (error) {
      if (error instanceof AuthError) {
        return deny(reply, error.status, AUTH_ERROR_CODES[error.status], error.message);
      }
      throw error;
    }
  };

  app.get("/health", async () => ({
    ok: true,
    service: "keel-api",
    time: new Date(now()).toISOString(),
  }));

  app.post("/v1/auth/login", async (request, reply) => {
    const body = LoginBody.safeParse(request.body);
    if (!body.success) return deny(reply, 400, "bad_request", "Email and password are required");
    return session(reply, () => deps.auth.signIn(body.data.email, body.data.password));
  });
  app.post("/v1/auth/signup", async (request, reply) => {
    const body = SignupBody.safeParse(request.body);
    if (!body.success) {
      return deny(
        reply,
        400,
        "bad_request",
        "Use a valid email and a password of 8 to 72 characters",
      );
    }
    return session(reply, () => deps.auth.signUp(body.data.email, body.data.password));
  });
  app.post("/v1/auth/password", async (request, reply) => {
    const user = await userOf(request);
    if (!user) return deny(reply, 401, "unauthorized", "Sign in to change your password");
    if (deps.demoEmail && user.email?.toLowerCase() === deps.demoEmail) {
      return deny(reply, 403, "forbidden", "The shared judge account's password can't be changed");
    }
    const body = PasswordBody.safeParse(request.body);
    if (!body.success) {
      return deny(reply, 400, "bad_request", "The new password needs 8 or more characters");
    }
    return session(reply, async () => {
      await deps.auth.changePassword(user, body.data.currentPassword, body.data.newPassword);
      return { ok: true };
    });
  });

  app.post("/v1/auth/refresh", async (request, reply) => {
    const body = RefreshBody.safeParse(request.body);
    if (!body.success) return deny(reply, 400, "bad_request", "refreshToken is required");
    return session(reply, () => deps.auth.refresh(body.data.refreshToken));
  });

  // Everything the web app shows about the engine and this server comes from here, so the
  // dashboard never carries its own copy of a threshold, limit or example.
  let metaCache: { at: number; value: Promise<unknown> } | null = null;
  const buildMeta = async () => ({
    model: ENGINE_MODEL,
    assumptions: ENGINE_ASSUMPTIONS,
    network: deps.network,
    sources: deps.sources,
    engine: {
      swapFee: SWAP_FEE,
      maxRounds: MAX_ROUNDS,
      alphas: [...ALPHA_GRID],
      maxModeled: MAX_MODELED,
      minModeledUsd: MIN_MODELED_USD,
      maxPoolPriceDeviation: MAX_POOL_PRICE_DEVIATION,
      referenceAssets: Object.values(REFERENCE_MINTS),
      exitFractions: [...EXIT_FRACTIONS],
    },
    scenario: {
      defaultShock: DEFAULT_SHOCK,
      defaultLiquidityWithdrawal: DEFAULT_WITHDRAWAL,
      shock: SHOCK_RANGE,
      liquidityWithdrawal: WITHDRAWAL_RANGE,
      shockPresets: SHOCK_PRESETS,
      withdrawalPresets: WITHDRAWAL_PRESETS,
    },
    policy: POLICY_SHARES,
    limits: {
      analyses: ANALYSIS_LIMIT,
      quotes: QUOTE_LIMIT,
      reuseSeconds: REUSE_ANALYSIS_MS / 1000,
    },
    examples: await Promise.all(
      deps.examples.map(async (owner) => {
        const row = await deps.store.latestAnalysis(owner);
        return {
          owner,
          latest: row
            ? {
                id: row.id,
                createdAt: row.created_at,
                knownValueUsd: row.portfolio.knownValueUsd,
                modeledValueUsd: row.exposure.coverage.modeledValueUsd,
                modeledCount: row.exposure.coverage.modeledCount,
                links: row.exposure.links.length,
              }
            : null,
        };
      }),
    ),
  });
  app.get("/v1/meta", async () => {
    if (!metaCache || now() - metaCache.at > META_TTL_MS) {
      metaCache = { at: now(), value: buildMeta() };
      metaCache.value.catch(() => {
        metaCache = null;
      });
    }
    return metaCache.value;
  });

  let refreshing: Promise<unknown> | null = null;
  const refreshShowcase = (owner: string) => {
    if (refreshing) return;
    refreshing = createAnalysis(owner, null)
      .catch((err: unknown) => app.log.warn({ err }, "showcase refresh failed"))
      .finally(() => {
        refreshing = null;
      });
  };
  let showcaseCache: { id: string; at: number; value: Promise<unknown> } | null = null;

  const buildShowcase = async (row: AnalysisRow) => {
    const view = analysisView(row);
    const s = view.scenarios;
    if (!s) return { available: false, reason: "Nothing in the showcase wallet could be modeled" };
    const { coverage } = row.exposure;
    const origin = row.exposure.holdings.find((h) => h.mint === s.grid.origin);
    const policy = view.defaultPolicy;
    const report = comparePlans(engineAssets(row.exposure), s.grid, policy);
    const exits = report.candidates.filter((c) => c.kind === "exit");
    const byRank = (a: Candidate, b: Candidate) => (a.rank ?? Infinity) - (b.rank ?? Infinity);
    const accepted = exits.filter((c) => c.rank !== null).sort(byRank);
    const bestExit =
      accepted[0] ?? [...exits].sort((a, b) => b.worstValueUsd - a.worstValueUsd)[0] ?? null;
    return {
      available: true,
      analysisId: row.id,
      owner: row.owner,
      createdAt: row.created_at,
      model: row.model,
      knownValueUsd: row.portfolio.knownValueUsd,
      positionsCount: row.portfolio.positions.length,
      unpricedCount: coverage.unpricedCount,
      modeledValueUsd: coverage.modeledValueUsd,
      modeledCount: coverage.modeledCount,
      links: row.exposure.links.length,
      origin: origin
        ? {
            symbol: origin.symbol,
            valueUsd: origin.valueUsd ?? 0,
            shareOfModeled: (origin.valueUsd ?? 0) / (coverage.modeledValueUsd || 1),
          }
        : null,
      grid: s.grid,
      startValueUsd: s.startValueUsd,
      worstValueUsd: s.range.worstValueUsd,
      byAlpha: s.results
        .filter((r) => r.liquidityWithdrawal === s.grid.liquidityWithdrawal)
        .sort((a, b) => a.alpha - b.alpha)
        .map((r) => ({ alpha: r.alpha, endValueUsd: r.endValueUsd })),
      policy,
      topPlan: report.candidates.find((c) => c.rank === 1)?.label ?? null,
      bestExit: bestExit ? await exitView(row, bestExit, policy.maxSlippageBps) : null,
    };
  };

  /** A plan's headline numbers and, for single-leg exits, a live Jupiter quote for that leg. */
  const exitView = async (row: AnalysisRow, c: Candidate, slippageBps: number) => {
    const leg = c.legs.length === 1 ? c.legs[0] : undefined;
    const holding = leg && row.exposure.holdings.find((h) => h.mint === leg.mint);
    let quote: { outUsd: number; gap: number; fetchedAt: string } | null = null;
    if (leg && holding && leg.proceedsUsd > 0) {
      const raw = (BigInt(holding.amountRaw) * BigInt(Math.round(leg.fraction * 10_000))) / 10_000n;
      const q =
        raw > 0n
          ? await deps.quote({
              inputMint: marketMint(holding.mint),
              outputMint: PAPER_USDC.mint,
              amountRaw: raw.toString(),
              slippageBps,
            })
          : null;
      if (q?.available) {
        const outUsd = Number(q.outAmountRaw) / 10 ** PAPER_USDC.decimals;
        quote = { outUsd, gap: outUsd / leg.proceedsUsd - 1, fetchedAt: q.fetchedAt };
      }
    }
    return {
      label: c.label,
      withinLimits: c.rank !== null,
      rejected: c.rejected,
      vsHoldWorstUsd: c.vsHoldWorstUsd,
      proceedsUsd: c.proceedsUsd,
      costBps: c.turnoverUsd > 0 ? (c.costUsd / c.turnoverUsd) * 10_000 : 0,
      quote,
    };
  };

  // Public: the landing page's figures, always computed from a real stored analysis.
  app.get("/v1/showcase", async () => {
    const owner = deps.showcase;
    if (!owner) return { available: false, reason: "No showcase wallet is configured" };
    const row = await deps.store.latestAnalysis(owner);
    if (!row || now() - Date.parse(row.created_at) > SHOWCASE_MAX_AGE_MS) refreshShowcase(owner);
    if (!row) return { available: false, reason: "The showcase wallet is being analysed" };
    if (
      !showcaseCache ||
      showcaseCache.id !== row.id ||
      now() - showcaseCache.at > SHOWCASE_TTL_MS
    ) {
      showcaseCache = { id: row.id, at: now(), value: buildShowcase(row) };
      showcaseCache.value.catch(() => {
        showcaseCache = null;
      });
    }
    return showcaseCache.value;
  });

  // Analysing a typed address reads public chain data only; signing in is not required.
  app.post("/v1/analyses", async (request, reply) => {
    const body = AnalyzeBody.safeParse(request.body);
    if (!body.success || !isSolanaAddress(body.data.owner)) {
      return deny(reply, 400, "bad_request", "Enter a valid Solana wallet address");
    }
    const { owner, shock, liquidityWithdrawal, fresh } = body.data;
    const user = await userOf(request);

    if (!fresh) {
      const recent = await deps.store.recentAnalysis(owner, REUSE_ANALYSIS_MS);
      const sameGrid =
        recent &&
        recent.params.shock === (shock ?? DEFAULT_SHOCK) &&
        recent.params.liquidityWithdrawal === (liquidityWithdrawal ?? DEFAULT_WITHDRAWAL);
      if (recent && sameGrid) return analysisView(recent);
    }
    if (!analysisLimit(request.ip)) {
      return deny(reply, 429, "rate_limited", "Too many analyses; try again in a few minutes");
    }

    const row = await createAnalysis(owner, user?.id ?? null, shock, liquidityWithdrawal);
    return reply.status(201).send(analysisView(row));
  });

  app.get("/v1/analyses/:id", async (request, reply) => {
    const params = IdParam.safeParse(request.params);
    const row = params.success ? await deps.store.getAnalysis(params.data.id) : null;
    if (!row) return deny(reply, 404, "not_found", "Analysis not found");
    return analysisView(row);
  });

  /** Re-runs the grid on the stored snapshot: any origin, shock or withdrawal, no provider calls. */
  app.post("/v1/analyses/:id/scenarios", async (request, reply) => {
    const params = IdParam.safeParse(request.params);
    const body = z.object({ grid: GridSchema }).safeParse(request.body);
    if (!params.success || !body.success) {
      return deny(
        reply,
        400,
        "bad_request",
        "A grid with origin, shock and liquidityWithdrawal is required",
      );
    }
    const row = await deps.store.getAnalysis(params.data.id);
    if (!row) return deny(reply, 404, "not_found", "Analysis not found");
    return scenarios(engineAssets(row.exposure), body.data.grid);
  });

  app.post("/v1/analyses/:id/plans", async (request, reply) => {
    const params = IdParam.safeParse(request.params);
    const body = PlanBody.safeParse(request.body ?? {});
    if (!params.success || !body.success)
      return deny(reply, 400, "bad_request", "Invalid plan request");
    const row = await deps.store.getAnalysis(params.data.id);
    if (!row) return deny(reply, 404, "not_found", "Analysis not found");
    const assets = engineAssets(row.exposure);
    const origin = body.data.grid?.origin ?? row.params.origin;
    if (!origin || assets.length === 0) {
      return deny(reply, 422, "unprocessable", "No holdings in this wallet could be modeled");
    }
    const grid = body.data.grid ?? { ...row.params, origin };
    const policy = body.data.policy ?? policyForValue(row.exposure.coverage.modeledValueUsd);
    return {
      analysisId: row.id,
      policy,
      model: ENGINE_MODEL,
      assumptions: ENGINE_ASSUMPTIONS,
      label: "Model output under the stated assumptions, not advice",
      ...comparePlans(assets, grid, policy),
    };
  });

  // Signed-in only: every call spends model quota.
  app.post("/v1/analyses/:id/explain", async (request, reply) => {
    const user = await userOf(request);
    if (!user) return deny(reply, 401, "unauthorized", "Sign in to get explanations");
    if (!deps.llm) {
      return deny(reply, 503, "unavailable", "Explanations are not configured on this server");
    }
    const params = IdParam.safeParse(request.params);
    const body = ExplainBody.safeParse(request.body);
    if (!params.success || !body.success) {
      return deny(reply, 400, "bad_request", "A view and a scenario grid are required");
    }
    const row = await deps.store.getAnalysis(params.data.id);
    if (!row) return deny(reply, 404, "not_found", "Analysis not found");
    const assets = engineAssets(row.exposure);
    if (assets.length === 0) {
      return deny(reply, 422, "unprocessable", "No holdings in this wallet could be modeled");
    }
    const { view, grid } = body.data;
    const policy = body.data.policy ?? policyForValue(row.exposure.coverage.modeledValueUsd);
    const results = scenarioGrid(grid).map((p) => runScenario(assets, p));
    const facts = buildFacts({
      view,
      exposure: row.exposure,
      assets,
      grid,
      results,
      ...(view === "response" && { plans: { report: comparePlans(assets, grid, policy), policy } }),
    });
    const key = sha256({ id: row.id, view, facts });
    let pending = explanations.get(key);
    if (!pending) {
      if (!explainLimit(request.ip)) {
        return deny(
          reply,
          429,
          "rate_limited",
          "Too many explanations; try again in a few minutes",
        );
      }
      pending = explain(
        deps.llm,
        view,
        facts,
        assets.map((a) => a.symbol),
        now,
        (reason) => request.log.info({ view, reason }, "explanation rejected by the fact check"),
      );
      if (explanations.size >= EXPLAIN_CACHE_SIZE) {
        const oldest = explanations.keys().next().value;
        if (oldest !== undefined) explanations.delete(oldest);
      }
      explanations.set(key, pending);
      // Failures are not cached, so a later click can try again.
      pending.then(
        (r) => {
          if (!r.available) explanations.delete(key);
        },
        () => explanations.delete(key),
      );
    }
    return pending;
  });

  app.get("/v1/quote", async (request, reply) => {
    const q = QuoteQuery.safeParse(request.query);
    if (!q.success)
      return deny(reply, 400, "bad_request", "inputMint and a positive amountRaw are required");
    const inputMint = marketMint(q.data.inputMint);
    const outputMint = marketMint(q.data.outputMint);
    if (!isSolanaAddress(inputMint) || !isSolanaAddress(outputMint) || inputMint === outputMint) {
      return deny(reply, 400, "bad_request", "Use two different valid token mints");
    }
    if (!quoteLimit(request.ip)) return deny(reply, 429, "rate_limited", "Too many quote requests");
    return deps.quote({ ...q.data, inputMint, outputMint });
  });

  app.post("/v1/paper/accounts", async (request, reply) => {
    const user = await requireUser(request, reply);
    if (!user) return reply;
    const body = AccountBody.safeParse(request.body);
    if (!body.success) return deny(reply, 400, "bad_request", "analysisId is required");
    const analysis = await deps.store.getAnalysis(body.data.analysisId);
    if (!analysis) return deny(reply, 404, "not_found", "Analysis not found");
    const opening = openingBalances(analysis.exposure);
    if (opening.length === 0) {
      return deny(
        reply,
        422,
        "unprocessable",
        "Nothing to trade: no holdings in this wallet could be modeled",
      );
    }
    const label =
      body.data.label || `Paper copy of ${analysis.owner.slice(0, 4)}…${analysis.owner.slice(-4)}`;
    const account = await deps.store.createPaperAccount(user.id, analysis.id, label, opening);
    return reply.status(201).send(account);
  });

  app.get("/v1/paper/accounts", async (request, reply) => {
    const user = await requireUser(request, reply);
    if (!user) return reply;
    return deps.store.listPaperAccounts(user.id);
  });

  app.get("/v1/paper/accounts/:id", async (request, reply) => {
    const user = await requireUser(request, reply);
    if (!user) return reply;
    const params = IdParam.safeParse(request.params);
    const found = params.success ? await deps.store.getPaperAccount(params.data.id, user.id) : null;
    if (!found) return deny(reply, 404, "not_found", "Paper account not found");
    return { ...found, balances: balancesOf(found.ledger), isSimulated: true };
  });

  app.post("/v1/paper/accounts/:id/execute", async (request, reply) => {
    const user = await requireUser(request, reply);
    if (!user) return reply;
    const params = IdParam.safeParse(request.params);
    const body = ExecuteBody.safeParse(request.body);
    if (!params.success || !body.success)
      return deny(reply, 400, "bad_request", "Invalid execution request");

    const found = await deps.store.getPaperAccount(params.data.id, user.id);
    if (!found) return deny(reply, 404, "not_found", "Paper account not found");
    if (found.fill && found.fill.idempotency_key === body.data.idempotencyKey) {
      return { fill: found.fill, replayed: true };
    }
    if (found.fill) {
      return deny(
        reply,
        409,
        "conflict",
        "This paper account already executed a plan. Create a new account to try another.",
      );
    }
    const analysis = await deps.store.getAnalysis(found.account.analysis_id);
    if (!analysis) return deny(reply, 404, "not_found", "Analysis not found");

    const assets = engineAssets(analysis.exposure);
    const report = comparePlans(assets, body.data.grid, body.data.policy);
    const candidate = report.candidates.find((c) => c.id === body.data.candidateId);
    if (!candidate)
      return deny(reply, 404, "not_found", "That plan is not one of this analysis's candidates");
    if (candidate.rejected.length > 0) {
      return deny(
        reply,
        422,
        "rejected",
        `Plan rejected by policy: ${candidate.rejected.join("; ")}`,
      );
    }
    const fill = simulateFill(assets, openingBalances(analysis.exposure), candidate);
    const result = {
      label: fill.label,
      legs: fill.legs,
      proceedsUsd: fill.proceedsUsd,
      costUsd: fill.costUsd,
      worstValueUsd: candidate.worstValueUsd,
      vsHoldWorstUsd: candidate.vsHoldWorstUsd,
      grid: body.data.grid,
      policy: body.data.policy,
      analysisHash: analysis.hash,
      model: ENGINE_MODEL,
    };
    const outcome = await deps.store.recordFill(user.id, {
      accountId: found.account.id,
      idempotencyKey: body.data.idempotencyKey,
      candidateId: candidate.id,
      result,
      hash: sha256({ accountId: found.account.id, candidateId: candidate.id, result }),
      entries: fill.entries,
    });
    if (outcome.status === "missing")
      return deny(reply, 404, "not_found", "Paper account not found");
    if (outcome.status === "conflict") {
      return deny(
        reply,
        409,
        "conflict",
        "This paper account already executed a plan. Create a new account to try another.",
      );
    }
    if (outcome.status === "replayed") return { fill: outcome.fill, replayed: true };
    return reply.status(201).send({ fill: outcome.fill, replayed: false });
  });

  return app;
}

type ExplainResult =
  | ({
      available: true;
      view: ExplainView;
      facts: Fact[];
      model: string;
      generatedAt: string;
      label: string;
    } & Explanation)
  | { available: false; reason: string };

/** Asks the model to restate the facts; only checked statements come back. */
async function explain(
  llm: ChatModel,
  view: ExplainView,
  facts: Fact[],
  symbols: string[],
  now: () => number,
  onReject: (reason: string) => void,
): Promise<ExplainResult> {
  const messages = explainPrompt(view, facts);
  let error = "";
  for (let attempt = 0; attempt < EXPLAIN_ATTEMPTS; attempt++) {
    const retry = error
      ? [
          {
            role: "user" as const,
            content: `Your previous reply was rejected: ${error} Fix each named sentence by citing the fact that states what it says, or leave that detail out. Reply again with only the JSON object.`,
          },
        ]
      : [];
    let result: Awaited<ReturnType<ChatModel["chat"]>>;
    try {
      // Reasoning models spend much of the budget thinking before the short answer.
      result = await llm.chat({
        messages: [...messages, ...retry],
        temperature: 0.2,
        maxTokens: 3000,
      });
    } catch {
      return { available: false, reason: "The language model could not be reached" };
    }
    const parsed = parseExplanation(result.content, facts, symbols);
    if (parsed.ok) {
      return {
        available: true,
        view,
        facts,
        model: result.model,
        generatedAt: new Date(now()).toISOString(),
        label:
          "AI explanation of the model output above. Every sentence was checked against the facts it cites.",
        ...parsed.value,
      };
    }
    error = parsed.error;
    onReject(parsed.error);
  }
  return { available: false, reason: "The model's explanation did not pass the fact check" };
}
