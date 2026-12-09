import type { OnchainPool } from "@repo/providers";
import { SYSTEM_PROGRAM } from "@repo/providers";
import { describe, expect, it } from "vitest";
import { engineAssets } from "../src/engine.ts";
import { buildExposure, type HoldingObservation, MAX_MODELED } from "../src/exposure.ts";
import type { Portfolio, Position } from "../src/wallet.ts";

const ME = "MeWallet";
const SOL = "So11111111111111111111111111111111111111112";
const at = "2026-12-09T12:00:00.000Z";
const prov = {
  source: "coingecko" as const,
  endpoint: "pools",
  fetchedAt: at,
  observedAt: null,
  isFixture: false,
};

const position = (mint: string, valueUsd: number | null, symbol = mint): Position => ({
  mint,
  symbol,
  name: symbol,
  amountRaw: "1000000",
  decimals: 6,
  amount: "1",
  tokenAccounts: 1,
  program: "spl",
  priceUsd: valueUsd === null ? null : String(valueUsd),
  valueUsd,
});

/** Prices each pool quotes for its tokens; position() uses the same numbers as market prices. */
const PRICES: Record<string, string> = {
  A: "500",
  B: "300",
  So11111111111111111111111111111111111111112: "150",
};

const pool = (
  address: string,
  base: string,
  quote: string,
  reserve: number,
  priceOverride?: string,
): OnchainPool => ({
  id: `solana_${address}`,
  type: "pool",
  attributes: {
    address,
    name: `${base} / ${quote}`,
    reserve_in_usd: String(reserve),
    base_token_price_usd: priceOverride ?? PRICES[base] ?? "1",
    quote_token_price_usd: PRICES[quote] ?? "1",
  },
  relationships: {
    base_token: { data: { id: `solana_${base}` } },
    quote_token: { data: { id: `solana_${quote}` } },
    dex: { data: { id: "raydium" } },
  },
});

/** Top accounts: [account, owner, raw]. Owner programs decide wallet vs program. */
function obs(
  pools: OnchainPool[],
  top: [string, string | null, string][],
  programs: Record<string, string | null>,
): HoldingObservation {
  return {
    pools: { data: pools, provenance: prov },
    supply: { context: { slot: 1 }, value: { amount: "100000000", decimals: 6 } },
    largest: {
      context: { slot: 1 },
      value: top.map(([address, , amount]) => ({
        address,
        amount,
        decimals: 6,
        uiAmountString: "",
      })),
    },
    owners: top.map(([address, owner]) => ({ address, owner })),
    programs: Object.entries(programs).map(([address, program]) => ({ address, program })),
    fetchedAt: at,
    errors: [],
  };
}

const portfolio = (positions: Position[]): Portfolio => ({
  owner: ME,
  slot: 1,
  observedAt: at,
  positions,
  knownValueUsd: positions.reduce((s, p) => s + (p.valueUsd ?? 0), 0),
  pricedCount: positions.filter((p) => p.valueUsd !== null).length,
  unpricedCount: positions.filter((p) => p.valueUsd === null).length,
  provenance: [],
});

describe("buildExposure", () => {
  const positions = [
    position("A", 500),
    position("B", 300),
    position("D", 0.2),
    position("U", null),
  ];
  const observations = new Map<string, HoldingObservation>([
    [
      "A",
      obs(
        [
          pool("pA1", "A", SOL, 60_000),
          pool("pAB", "A", "B", 20_000),
          // A junk token valued at a fake price makes this reserve meaningless.
          pool("pFAKE", "FAKE", "A", 9_000_000_000),
          // Paired with SOL but pricing A at $15,000 instead of $500: abandoned or broken.
          pool("pSTALE", "A", SOL, 150_000_000, "15000"),
        ],
        [
          ["a1", "whale", "30000000"],
          ["a2", "whale", "5000000"],
          ["a3", "vaultAuth", "20000000"],
          ["a4", ME, "1000000"],
          ["a5", null, "500000"],
        ],
        { whale: SYSTEM_PROGRAM, vaultAuth: "SomeAmmProgram", [ME]: SYSTEM_PROGRAM },
      ),
    ],
    [
      "B",
      obs(
        [pool("pB1", SOL, "B", 30_000), pool("pAB", "A", "B", 20_000)],
        [
          ["b1", "whale", "10000000"],
          ["b2", "pdaAuth", "40000000"],
        ],
        { whale: SYSTEM_PROGRAM, pdaAuth: null },
      ),
    ],
  ]);
  const e = buildExposure(portfolio(positions), observations);
  const a = e.holdings.find((h) => h.mint === "A");
  const b = e.holdings.find((h) => h.mint === "B");

  it("merges accounts per owner and tells wallets from programs", () => {
    expect(a?.holders[0]).toMatchObject({ owner: "whale", kind: "wallet", amountRaw: "35000000" });
    expect(a?.holders[0]?.sharePct).toBeCloseTo(35, 6);
    expect(a?.holders.find((h) => h.owner === "vaultAuth")?.kind).toBe("program");
    expect(a?.holders.find((h) => h.owner === ME)?.kind).toBe("self");
    expect(a?.holders.find((h) => h.owner === "a5")?.kind).toBe("unknown");
    expect(b?.holders.find((h) => h.owner === "pdaAuth")?.kind).toBe("unknown");
  });

  it("counts liquidity only against reference assets", () => {
    expect(a?.liquidityUsd).toBe(60_000);
    expect(a?.pools.map((p) => p.address)).toEqual(["pA1"]);
    expect(a?.otherPools.map((p) => p.address).sort()).toEqual(["pAB", "pFAKE", "pSTALE"]);
    expect(a?.pairedWith).toEqual([{ mint: SOL, sharePct: 100 }]);
    expect(b?.pools.find((p) => p.address === "pB1")?.pairedMint).toBe(SOL);
    const text = e.evidence.find((x) => a?.evidenceIds.includes(x.id))?.text ?? "";
    expect(text).toContain("3 other pools not counted");
  });

  it("leaves a holding unmodeled when only untrusted pools exist", () => {
    const only = buildExposure(
      portfolio([position("A", 500)]),
      new Map([["A", obs([pool("pFAKE", "FAKE", "A", 1e9)], [], {})]]),
    );
    expect(only.holdings[0]?.status).toBe("unmodeled");
    expect(only.holdings[0]?.reason).toContain("No trusted DEX liquidity");
  });

  it("links holdings through shared wallets, direct pools and a common pair", () => {
    expect(e.links).toHaveLength(1);
    const link = e.links[0];
    expect(link?.sharedWallets).toEqual([{ owner: "whale", shareOfAPct: 35, shareOfBPct: 10 }]);
    expect(link?.sharedPools.map((p) => p.address)).toEqual(["pAB"]);
    expect(link?.commonPair?.mint).toBe(SOL);
    expect(link?.evidenceIds.length).toBe(2);
    for (const id of [...(link?.evidenceIds ?? []), ...(a?.evidenceIds ?? [])]) {
      expect(e.evidence.some((x) => x.id === id)).toBe(true);
    }
  });

  it("keeps unpriced and dust holdings visible as unmodeled, never as zero", () => {
    expect(e.holdings.find((h) => h.mint === "U")).toMatchObject({
      status: "unmodeled",
      valueUsd: null,
      reason: "No price from CoinGecko",
    });
    expect(e.holdings.find((h) => h.mint === "D")?.reason).toBe("Below $1, not modeled");
    expect(e.coverage).toMatchObject({
      modeledValueUsd: 800,
      unpricedCount: 1,
      modeledCount: 2,
      unmodeledCount: 2,
    });
    expect(e.coverage.unmodeledValueUsd).toBeCloseTo(0.2, 9);
  });

  it("feeds only wallet holders to the engine", () => {
    const engine = engineAssets(e);
    expect(engine.map((x) => x.mint)).toEqual(["A", "B"]);
    expect(engine[0]?.holders).toEqual([{ owner: "whale", tokens: 35 }]);
    expect(engine[1]?.holders).toEqual([{ owner: "whale", tokens: 10 }]);
  });

  it("marks a holding unmodeled when its pools are missing", () => {
    const only = buildExposure(portfolio([position("A", 500)]), new Map());
    expect(only.holdings[0]).toMatchObject({
      status: "unmodeled",
      reason: "Pool data unavailable",
    });
  });

  it(`models at most ${MAX_MODELED} holdings`, () => {
    const many = Array.from({ length: MAX_MODELED + 2 }, (_, i) => position(`M${i}`, 100 - i));
    const exp = buildExposure(portfolio(many), new Map());
    expect(exp.holdings.filter((h) => h.reason?.startsWith("Outside"))).toHaveLength(2);
  });
});
