import { randomUUID } from "node:crypto";
import {
  ALPHA_GRID,
  type Balance,
  buildExposure,
  ENGINE_ASSUMPTIONS,
  ENGINE_MODEL,
  type HoldingObservation,
  MAX_ROUNDS,
  PAPER_USDC,
  POLICY_SHARES,
  type Portfolio,
} from "@keel/core";
import { AuthError, type AuthGate } from "@repo/auth";
import type { ChatModel, ChatRequest } from "@repo/llm";
import { SYSTEM_PROGRAM } from "@repo/providers";
import pino from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.ts";
import type { QuoteView } from "../src/jupiter.ts";
import type {
  AccountRow,
  AnalysisRow,
  FillOutcome,
  FillRow,
  KeelStoreLike,
  LedgerRow,
  NewAnalysis,
  NewFill,
} from "../src/store.ts";

const OWNER = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const SOL = "So11111111111111111111111111111111111111112";
const USER = "11111111-1111-4111-8111-111111111111";
const at = "2026-12-09T12:00:00.000Z";

const position = (mint: string, price: number, amountRaw: string) => ({
  mint,
  symbol: mint,
  name: mint,
  amountRaw,
  decimals: 6,
  amount: "x",
  tokenAccounts: 1,
  program: "spl" as const,
  priceUsd: String(price),
  valueUsd: (Number(amountRaw) / 1e6) * price,
});

const portfolio: Portfolio = {
  owner: OWNER,
  slot: 1,
  observedAt: at,
  positions: [position("AAA", 1, "50000000000"), position("BBB", 2, "1000000000")],
  knownValueUsd: 52_000,
  pricedCount: 2,
  unpricedCount: 0,
  provenance: [],
};

function obs(mint: string, price: number, reserve: number, whale: string): HoldingObservation {
  return {
    pools: {
      data: [
        {
          id: `solana_p-${mint}`,
          type: "pool",
          attributes: {
            address: `p-${mint}`,
            name: `${mint} / SOL`,
            reserve_in_usd: String(reserve),
            base_token_price_usd: String(price),
            quote_token_price_usd: "150",
          },
          relationships: {
            base_token: { data: { id: `solana_${mint}` } },
            quote_token: { data: { id: `solana_${SOL}` } },
          },
        },
      ],
      provenance: {
        source: "coingecko",
        endpoint: "pools",
        fetchedAt: at,
        observedAt: null,
        isFixture: false,
      },
    },
    supply: { context: { slot: 1 }, value: { amount: "1000000000000", decimals: 6 } },
    largest: {
      context: { slot: 1 },
      value: [{ address: `acct-${mint}`, amount: whale, decimals: 6, uiAmountString: "" }],
    },
    owners: [{ address: `acct-${mint}`, owner: "whale" }],
    programs: [{ address: "whale", program: SYSTEM_PROGRAM }],
    fetchedAt: at,
    exchange: null,
    categories: [],
    errors: [],
  };
}

const exposure = buildExposure(
  portfolio,
  new Map([
    ["AAA", obs("AAA", 1, 4_000_000, "300000000000")],
    ["BBB", obs("BBB", 2, 60_000, "200000000000")],
  ]),
);

class FakeStore implements KeelStoreLike {
  analyses: AnalysisRow[] = [];
  accounts: AccountRow[] = [];
  fills: FillRow[] = [];
  ledger: (LedgerRow & { account_id: string })[] = [];

  async insertAnalysis(a: NewAnalysis) {
    const row: AnalysisRow = {
      id: randomUUID(),
      owner: a.owner,
      user_id: a.userId,
      created_at: new Date().toISOString(),
      params: a.params,
      portfolio: a.portfolio,
      exposure: a.exposure,
      model: a.model,
      hash: a.hash,
    };
    this.analyses.push(row);
    return row;
  }
  async recentAnalysis(owner: string) {
    return this.analyses.filter((a) => a.owner === owner).at(-1) ?? null;
  }
  async latestAnalysis(owner: string) {
    return this.analyses.filter((a) => a.owner === owner).at(-1) ?? null;
  }
  async getAnalysis(id: string) {
    return this.analyses.find((a) => a.id === id) ?? null;
  }
  async createPaperAccount(userId: string, analysisId: string, label: string, opening: Balance[]) {
    const id = randomUUID();
    const owner = (await this.getAnalysis(analysisId))?.owner ?? "";
    const row = {
      id,
      user_id: userId,
      analysis_id: analysisId,
      label,
      created_at: at,
      owner,
      fill_state: null,
    };
    this.accounts.push(row);
    for (const b of opening) this.#entry(id, null, b.mint, b.symbol, b.decimals, "opening", b.raw);
    return row;
  }
  async listPaperAccounts(userId: string) {
    return this.accounts.filter((a) => a.user_id === userId);
  }
  async getPaperAccount(id: string, userId: string) {
    const account = this.accounts.find((a) => a.id === id && a.user_id === userId);
    if (!account) return null;
    return {
      account,
      ledger: this.ledger.filter((l) => l.account_id === id),
      fill: this.fills.find((f) => f.account_id === id) ?? null,
    };
  }
  async recordFill(userId: string, f: NewFill): Promise<FillOutcome> {
    if (!this.accounts.some((a) => a.id === f.accountId && a.user_id === userId))
      return { status: "missing" };
    const byKey = this.fills.find((x) => x.idempotency_key === f.idempotencyKey);
    if (byKey)
      return { status: byKey.account_id === f.accountId ? "replayed" : "conflict", fill: byKey };
    const existing = this.fills.find((x) => x.account_id === f.accountId);
    if (existing) return { status: "conflict", fill: existing };
    const fill: FillRow = {
      id: randomUUID(),
      account_id: f.accountId,
      idempotency_key: f.idempotencyKey,
      candidate_id: f.candidateId,
      state: "RECONCILED",
      result: f.result,
      hash: f.hash,
      created_at: at,
    };
    this.fills.push(fill);
    const account = this.accounts.find((a) => a.id === f.accountId);
    if (account) account.fill_state = "RECONCILED";
    for (const e of f.entries)
      this.#entry(f.accountId, fill.id, e.mint, e.symbol, e.decimals, e.kind, e.deltaRaw);
    return { status: "created", fill };
  }
  #entry(
    accountId: string,
    fillId: string | null,
    mint: string,
    symbol: string,
    decimals: number,
    kind: LedgerRow["kind"],
    raw: bigint,
  ) {
    this.ledger.push({
      id: this.ledger.length + 1,
      account_id: accountId,
      fill_id: fillId,
      mint,
      symbol,
      decimals,
      kind,
      delta_raw: raw.toString(),
      created_at: at,
    });
  }
}

const auth: AuthGate = {
  authenticate: async (header) =>
    header === "Bearer good" ? { id: USER, email: "u@test", role: "admin" } : null,
  signIn: async () => {
    throw new Error("not used");
  },
  signUp: async () => {
    throw new Error("not used");
  },
  refresh: async () => {
    throw new Error("not used");
  },
  changePassword: async (_user, current) => {
    passwordChanges += 1;
    if (current !== "right") throw new AuthError(400, "Current password is wrong");
  },
};
let passwordChanges = 0;

/** Restates facts verbatim (always grounded) unless a test queues a different reply. */
const factLines = (req: ChatRequest) => {
  const sheet = req.messages[1];
  return sheet && sheet.role === "user" ? sheet.content.split("\n") : [];
};
const groundedReply = (req: ChatRequest) => {
  const [first = "", second = ""] = factLines(req).map((l) => l.replace(/^F\d+: /, ""));
  return JSON.stringify({
    summary: { text: first, facts: ["F1"] },
    points: [{ text: second, facts: ["F2"] }],
  });
};
let llmCalls = 0;
const llmQueue: string[] = [];
const llm: ChatModel = {
  model: "fake-model",
  provider: "test",
  chat: async (req) => {
    llmCalls += 1;
    return {
      model: "fake-model",
      provider: "test",
      content: llmQueue.shift() ?? groundedReply(req),
      toolCalls: [],
      finishReason: "stop",
      usage: null,
    };
  },
};

const store = new FakeStore();
let analyzeCalls = 0;
const analyze = async () => {
  analyzeCalls += 1;
  return { portfolio, exposure };
};
const quote = vi.fn(
  async (): Promise<QuoteView> => ({ available: false, reason: "test", fetchedAt: at }),
);
const app = await buildApp({
  logger: pino({ level: "silent" }),
  corsOrigins: [],
  auth,
  store,
  analyze,
  quote,
  sources: [{ name: "Test source", use: "Fixtures" }],
  network: "Solana mainnet",
  examples: [OWNER],
  showcase: null,
  llm,
});
const signedIn = { authorization: "Bearer good" };
const grid = { origin: "AAA", shock: 0.3, liquidityWithdrawal: 0.25 };
const policy = { maxNotionalUsd: 100_000, maxTurnoverUsd: 250_000, maxSlippageBps: 100 };

beforeAll(() => app.ready());
afterAll(() => app.close());

describe("analyses", () => {
  let id = "";

  it("rejects an invalid wallet before reading anything", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/analyses",
      payload: { owner: "0xnope" },
    });
    expect(res.statusCode).toBe(400);
    expect(analyzeCalls).toBe(0);
  });

  it("analyses a wallet, hashes it and runs the default grid", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/analyses",
      payload: { owner: OWNER },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    id = body.id;
    expect(body.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(body.params).toEqual(grid);
    expect(body.scenarios.results).toHaveLength(8);
    expect(body.scenarios.label).toBe("Conditional scenarios, not forecasts");
    expect(body.scenarios.range.worstValueUsd).toBeLessThan(body.scenarios.startValueUsd);
  });

  it("reuses a fresh analysis of the same wallet instead of re-reading the chain", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/analyses",
      payload: { owner: OWNER },
    });
    expect(res.json().id).toBe(id);
    expect(analyzeCalls).toBe(1);
  });

  it("re-runs scenarios for another origin from the snapshot", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/v1/analyses/${id}/scenarios`,
      payload: { grid: { origin: "BBB", shock: 0.5, liquidityWithdrawal: 0 } },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().results).toHaveLength(4);
    const bad = await app.inject({
      method: "POST",
      url: `/v1/analyses/${id}/scenarios`,
      payload: { grid: { origin: "ZZZ", shock: 0.5, liquidityWithdrawal: 0 } },
    });
    expect(bad.statusCode).toBe(400);
  });

  it("compares plans with hold always present", async () => {
    const res = await app.inject({ method: "POST", url: `/v1/analyses/${id}/plans`, payload: {} });
    const body = res.json();
    expect(body.candidates[0].id).toBe("hold");
    expect(body.label).toContain("not advice");
    expect(body.candidates.some((c: { rejected: string[] }) => c.rejected.length > 0)).toBe(true);
  });

  it("404s an unknown analysis", async () => {
    const res = await app.inject({ method: "GET", url: `/v1/analyses/${randomUUID()}` });
    expect(res.statusCode).toBe(404);
  });

  describe("paper execution", () => {
    let account = "";
    const accepted = async () => {
      const plans = (
        await app.inject({
          method: "POST",
          url: `/v1/analyses/${id}/plans`,
          payload: { grid, policy },
        })
      ).json();
      return plans.candidates.find(
        (c: { kind: string; rejected: string[] }) => c.kind === "exit" && c.rejected.length === 0,
      );
    };

    it("requires sign-in", async () => {
      const res = await app.inject({
        method: "POST",
        url: "/v1/paper/accounts",
        payload: { analysisId: id },
      });
      expect(res.statusCode).toBe(401);
    });

    it("opens an account from the analysis's modeled holdings", async () => {
      const res = await app.inject({
        method: "POST",
        url: "/v1/paper/accounts",
        headers: signedIn,
        payload: { analysisId: id },
      });
      expect(res.statusCode).toBe(201);
      account = res.json().id;
      const detail = (
        await app.inject({ method: "GET", url: `/v1/paper/accounts/${account}`, headers: signedIn })
      ).json();
      expect(detail.isSimulated).toBe(true);
      expect(detail.balances.map((b: { mint: string }) => b.mint).sort()).toEqual(["AAA", "BBB"]);
    });

    it("rejects a plan the policy rejected, without recording it", async () => {
      const plans = (
        await app.inject({
          method: "POST",
          url: `/v1/analyses/${id}/plans`,
          payload: { grid, policy },
        })
      ).json();
      const rejected = plans.candidates.find((c: { rejected: string[] }) => c.rejected.length > 0);
      const res = await app.inject({
        method: "POST",
        url: `/v1/paper/accounts/${account}/execute`,
        headers: signedIn,
        payload: { candidateId: rejected.id, grid, policy, idempotencyKey: "key-rejected-1" },
      });
      expect(res.statusCode).toBe(422);
      expect(store.fills).toHaveLength(0);
    });

    it("fills once, replays the same key, and refuses a second plan", async () => {
      const candidate = await accepted();
      const payload = { candidateId: candidate.id, grid, policy, idempotencyKey: "key-first-1" };
      const url = `/v1/paper/accounts/${account}/execute`;
      const first = await app.inject({ method: "POST", url, headers: signedIn, payload });
      expect(first.statusCode).toBe(201);
      const again = await app.inject({ method: "POST", url, headers: signedIn, payload });
      expect(again.json().replayed).toBe(true);
      expect(store.fills).toHaveLength(1);
      const other = await app.inject({
        method: "POST",
        url,
        headers: signedIn,
        payload: { ...payload, idempotencyKey: "key-second-1" },
      });
      expect(other.statusCode).toBe(409);

      const detail = (
        await app.inject({ method: "GET", url: `/v1/paper/accounts/${account}`, headers: signedIn })
      ).json();
      const leg = first.json().fill.result.legs[0];
      const sold = detail.balances.find((b: { mint: string }) => b.mint === leg.mint);
      const opening = portfolio.positions.find((p) => p.mint === leg.mint)?.amountRaw ?? "0";
      expect(BigInt(sold.raw)).toBe(BigInt(opening) - BigInt(leg.soldRaw));
      const usdc = detail.balances.find((b: { mint: string }) => b.mint === PAPER_USDC.mint);
      expect(usdc.raw).toBe(leg.proceedsRaw);
    });

    it("hides other users' accounts", async () => {
      const res = await app.inject({
        method: "GET",
        url: `/v1/paper/accounts/${account}`,
        headers: { authorization: "Bearer other" },
      });
      expect(res.statusCode).toBe(401);
    });
  });
});

describe("quote", () => {
  it("validates input and maps native SOL to wrapped SOL", async () => {
    const bad = await app.inject({ method: "GET", url: "/v1/quote?inputMint=x&amountRaw=1" });
    expect(bad.statusCode).toBe(400);
    const ok = await app.inject({
      method: "GET",
      url: "/v1/quote?inputMint=native-sol&amountRaw=1000000",
    });
    expect(ok.json()).toMatchObject({ available: false });
    expect(quote).toHaveBeenCalledWith(
      expect.objectContaining({ inputMint: SOL, outputMint: PAPER_USDC.mint, slippageBps: 100 }),
    );
  });
});

describe("password change", () => {
  const url = "/v1/auth/password";
  it("needs a session and a long enough new password", async () => {
    const anon = await app.inject({ method: "POST", url, payload: {} });
    expect(anon.statusCode).toBe(401);
    const short = await app.inject({
      method: "POST",
      url,
      headers: signedIn,
      payload: { currentPassword: "right", newPassword: "short" },
    });
    expect(short.statusCode).toBe(400);
    expect(passwordChanges).toBe(0);
  });

  it("passes the auth provider's verdict through", async () => {
    const wrong = await app.inject({
      method: "POST",
      url,
      headers: signedIn,
      payload: { currentPassword: "wrong", newPassword: "long-enough-1" },
    });
    expect(wrong.statusCode).toBe(400);
    const ok = await app.inject({
      method: "POST",
      url,
      headers: signedIn,
      payload: { currentPassword: "right", newPassword: "long-enough-1" },
    });
    expect(ok.json()).toEqual({ ok: true });
  });

  it("refuses for the shared judge account", async () => {
    const judgeApp = await buildApp({
      logger: pino({ level: "silent" }),
      corsOrigins: [],
      auth,
      store,
      analyze,
      quote,
      sources: [],
      network: "Solana mainnet",
      examples: [],
      showcase: null,
      llm: null,
      demoEmail: "u@test",
    });
    const before = passwordChanges;
    const res = await judgeApp.inject({
      method: "POST",
      url,
      headers: signedIn,
      payload: { currentPassword: "right", newPassword: "long-enough-1" },
    });
    expect(res.statusCode).toBe(403);
    expect(passwordChanges).toBe(before);
    await judgeApp.close();
  });
});

describe("meta and showcase", () => {
  it("serves the engine's own constants and the examples' latest analyses", async () => {
    const meta = (await app.inject({ method: "GET", url: "/v1/meta" })).json();
    expect(meta).toMatchObject({
      model: ENGINE_MODEL,
      assumptions: [...ENGINE_ASSUMPTIONS],
      engine: { maxRounds: MAX_ROUNDS, alphas: [...ALPHA_GRID] },
      policy: POLICY_SHARES,
    });
    expect(meta.examples[0]).toMatchObject({ owner: OWNER, latest: { modeledCount: 2 } });
  });

  it("builds the landing figures from the latest stored analysis", async () => {
    const showcaseApp = await buildApp({
      logger: pino({ level: "silent" }),
      corsOrigins: [],
      auth,
      store,
      analyze,
      quote,
      sources: [],
      network: "Solana mainnet",
      examples: [],
      showcase: OWNER,
      llm: null,
    });
    const before = analyzeCalls;
    const res = (await showcaseApp.inject({ method: "GET", url: "/v1/showcase" })).json();
    expect(res).toMatchObject({ available: true, owner: OWNER, modeledCount: 2 });
    expect(res.byAlpha.map((r: { alpha: number }) => r.alpha)).toEqual([...ALPHA_GRID]);
    expect(res.origin.symbol).toBeTypeOf("string");
    // A fresh analysis is reused: the landing page never triggers a chain read by itself.
    expect(analyzeCalls).toBe(before);
    const noModel = await showcaseApp.inject({
      method: "POST",
      url: `/v1/analyses/${res.analysisId}/explain`,
      headers: signedIn,
      payload: { view: "stress", grid },
    });
    expect(noModel.statusCode).toBe(503);
    await showcaseApp.close();
  });

  it("reports unavailable, and starts one analysis, when the wallet was never analysed", async () => {
    const other = await buildApp({
      logger: pino({ level: "silent" }),
      corsOrigins: [],
      auth,
      store,
      analyze,
      quote,
      sources: [],
      network: "Solana mainnet",
      examples: [],
      showcase: "5dSArCafNYy3AhWYMAY7VT7greBYzsJ4TDfU7jyESBB8",
      llm: null,
    });
    const before = analyzeCalls;
    const res = (await other.inject({ method: "GET", url: "/v1/showcase" })).json();
    expect(res).toMatchObject({ available: false });
    await other.inject({ method: "GET", url: "/v1/showcase" });
    await new Promise((r) => setTimeout(r, 0));
    expect(analyzeCalls).toBe(before + 1);
    await other.close();
  });
});

describe("explanations", () => {
  const explainUrl = async () => {
    const id = store.analyses.find((a) => a.owner === OWNER)?.id ?? "";
    return `/v1/analyses/${id}/explain`;
  };

  it("needs a session", async () => {
    const res = await app.inject({
      method: "POST",
      url: await explainUrl(),
      payload: { view: "stress", grid },
    });
    expect(res.statusCode).toBe(401);
  });

  it("returns only checked statements with their facts, and reuses them", async () => {
    const before = llmCalls;
    const url = await explainUrl();
    const first = (
      await app.inject({
        method: "POST",
        url,
        headers: signedIn,
        payload: { view: "stress", grid },
      })
    ).json();
    expect(first).toMatchObject({ available: true, model: "fake-model", dropped: 0 });
    expect(first.facts[0].id).toBe("F1");
    expect(first.summary.facts).toEqual(["F1"]);
    await app.inject({ method: "POST", url, headers: signedIn, payload: { view: "stress", grid } });
    expect(llmCalls).toBe(before + 1);
  });

  it("retries when a reply fails the check, then gives up rather than show it", async () => {
    const url = await explainUrl();
    const unsupported = JSON.stringify({
      summary: { text: "This wallet will crash 99%.", facts: ["F1"] },
      points: [{ text: "x", facts: ["F1"] }],
    });
    llmQueue.push(unsupported);
    const recovered = (
      await app.inject({
        method: "POST",
        url,
        headers: signedIn,
        payload: { view: "response", grid, policy },
      })
    ).json();
    expect(recovered.available).toBe(true);

    llmQueue.push(unsupported, unsupported, unsupported);
    const shock = { ...grid, shock: 0.5 };
    const refused = (
      await app.inject({
        method: "POST",
        url,
        headers: signedIn,
        payload: { view: "stress", grid: shock },
      })
    ).json();
    expect(refused).toEqual({
      available: false,
      reason: "The model's explanation did not pass the fact check",
    });
  });
});
