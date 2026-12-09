import { describe, expect, it } from "vitest";
import {
  type EngineAsset,
  EngineInputError,
  gridParams,
  mostDamagingOrigin,
  priceOf,
  runScenario,
  seedPool,
  sell,
  shockPrice,
  withdraw,
} from "../src/engine.ts";

describe("constant-product pool", () => {
  it("seeds half the reserve per side at the observed price", () => {
    const pool = seedPool(1000, 2);
    expect(pool).toEqual({ x: 250, y: 500 });
    expect(priceOf(pool)).toBe(2);
  });

  it("sells with the fee kept in the pool (hand-checked)", () => {
    const noFee = seedPool(1000, 2);
    expect(sell(noFee, 50, 0)).toBeCloseTo(83.3333, 4); // 500 - 125000/300
    const withFee = seedPool(1000, 2);
    expect(sell(withFee, 50)).toBeCloseTo(500 - 125000 / 299.85, 6);
    expect(withFee.x).toBe(300); // the full 50 tokens land in the pool
    expect(sell(withFee, 0)).toBe(0);
    expect(sell(withFee, -5)).toBe(0);
  });

  it("withdrawal keeps the price; a shock moves it by exactly the shock", () => {
    const pool = seedPool(1000, 2);
    withdraw(pool, 0.5);
    expect(priceOf(pool)).toBeCloseTo(2, 12);
    expect(pool.y).toBe(250);
    shockPrice(pool, 0.36);
    expect(priceOf(pool)).toBeCloseTo(1.28, 12);
  });
});

const W = "wallet-shared";
const assets = (): EngineAsset[] => [
  {
    mint: "A",
    symbol: "AAA",
    priceUsd: 1,
    liquidityUsd: 200_000,
    userTokens: 10_000,
    holders: [{ owner: W, tokens: 50_000 }],
  },
  {
    mint: "B",
    symbol: "BBB",
    priceUsd: 4,
    liquidityUsd: 80_000,
    userTokens: 1_000,
    holders: [
      { owner: W, tokens: 8_000 },
      { owner: "only-b", tokens: 2_000 },
    ],
  },
  { mint: "C", symbol: "CCC", priceUsd: 10, liquidityUsd: 1_000_000, userTokens: 100, holders: [] },
];

describe("runScenario", () => {
  it("with α = 0 only the origin moves", () => {
    const r = runScenario(assets(), { origin: "A", shock: 0.3, alpha: 0, liquidityWithdrawal: 0 });
    expect(r.rounds).toHaveLength(1);
    const [a, b, c] = r.byAsset;
    expect(a?.drawdown).toBeCloseTo(0.3, 12);
    expect(b?.drawdown).toBeCloseTo(0, 12);
    expect(c?.drawdown).toBeCloseTo(0, 12);
    expect(r.startValueUsd).toBeCloseTo(10_000 + 4_000 + 1_000, 6);
    expect(r.endValueUsd).toBeCloseTo(7_000 + 4_000 + 1_000, 6);
  });

  it("spreads the shock through a shared holder, and harder with higher α", () => {
    const run = (alpha: number) =>
      runScenario(assets(), { origin: "A", shock: 0.3, alpha, liquidityWithdrawal: 0 });
    const low = run(0.1);
    const high = run(0.6);
    expect(low.byAsset[1]?.drawdown).toBeGreaterThan(0);
    expect(high.byAsset[1]?.drawdown).toBeGreaterThan(low.byAsset[1]?.drawdown ?? 1);
    expect(high.endValueUsd).toBeLessThan(low.endValueUsd);
    // C has no shared holders: untouched however hard others sell.
    expect(high.byAsset[2]?.drawdown).toBeCloseTo(0, 12);
    // Round 1: the shared wallet sells α × 30% of both A and B.
    const r1 = high.rounds[1]?.assets;
    expect(r1?.find((x) => x.mint === "B")?.soldTokens).toBeCloseTo(0.6 * 0.3 * 8_000, 6);
    expect(r1?.find((x) => x.mint === "A")?.soldTokens).toBeCloseTo(0.6 * 0.3 * 50_000, 6);
    expect(high.rounds.length).toBeLessThanOrEqual(6);
  });

  it("liquidity withdrawal deepens the same selling", () => {
    const base = { origin: "A", shock: 0.3, alpha: 0.6 };
    const deep = runScenario(assets(), { ...base, liquidityWithdrawal: 0 });
    const thin = runScenario(assets(), { ...base, liquidityWithdrawal: 0.5 });
    expect(thin.byAsset[1]?.drawdown).toBeGreaterThan(deep.byAsset[1]?.drawdown ?? 1);
  });

  it("is deterministic", () => {
    const p = { origin: "B", shock: 0.5, alpha: 0.3, liquidityWithdrawal: 0.2 };
    expect(runScenario(assets(), p)).toEqual(runScenario(assets(), p));
  });

  it("rejects bad inputs instead of guessing", () => {
    const p = { origin: "A", shock: 0.3, alpha: 0.1, liquidityWithdrawal: 0 };
    expect(() => runScenario(assets(), { ...p, origin: "Z" })).toThrow(EngineInputError);
    expect(() => runScenario(assets(), { ...p, shock: 1 })).toThrow(EngineInputError);
    expect(() => runScenario(assets(), { ...p, alpha: 2 })).toThrow(EngineInputError);
    expect(() => runScenario(assets(), { ...p, maxRounds: 50 }).rounds.length).not.toThrow();
    expect(runScenario(assets(), { ...p, maxRounds: 50 }).params.maxRounds).toBe(5);
  });
});

describe("mostDamagingOrigin", () => {
  it("ranks origins by modeled portfolio damage, worst first", () => {
    const ranked = mostDamagingOrigin(assets(), 0.3, 0);
    expect(ranked).toHaveLength(3);
    for (let i = 1; i < ranked.length; i++) {
      expect(ranked[i - 1]?.endValueUsd).toBeLessThanOrEqual(ranked[i]?.endValueUsd ?? 0);
    }
    // C has no shared holders, so shocking it only costs C itself: the mildest origin.
    expect(ranked.at(-1)?.mint).toBe("C");
  });
});

describe("gridParams", () => {
  it("covers every α with and without withdrawal", () => {
    expect(gridParams({ origin: "A", shock: 0.3, liquidityWithdrawal: 0.25 })).toHaveLength(8);
    expect(gridParams({ origin: "A", shock: 0.3, liquidityWithdrawal: 0 })).toHaveLength(4);
  });
});
