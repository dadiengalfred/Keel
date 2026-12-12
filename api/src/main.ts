import { resolve } from "node:path";
import { buildExposure, gatherObservations, reconstructWallet } from "@keel/core";
import { createSupabaseAuth } from "@repo/auth";
import { createDb } from "@repo/db";
import { createLlm } from "@repo/llm";
import { CoinGeckoClient, type CoinRef, HeliusClient } from "@repo/providers";
import {
  coingeckoEnvSchema,
  createLogger,
  databaseEnvSchema,
  heliusEnvSchema,
  llmEnvSchema,
  loadRootEnvFile,
  onShutdown,
  parseEnv,
  runtimeEnvSchema,
  supabaseEnvSchema,
} from "@repo/runtime";
import { z } from "zod";
import { buildApp } from "./app.ts";
import { createJupiterQuotes } from "./jupiter.ts";
import { KeelStore } from "./store.ts";

// Keel runs on the shared backend and reads its .env, which sits above Keel's own workspace.
loadRootEnvFile(resolve(import.meta.dirname, "../.."));

const wallets = (fallback: string) =>
  z
    .string()
    .default(fallback)
    .transform((v) =>
      v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    );

const keelEnvSchema = z.object({
  KEEL_API_HOST: z.string().default("127.0.0.1"),
  KEEL_API_PORT: z.coerce.number().int().min(1).max(65_535).default(4100),
  KEEL_CORS_ORIGINS: z
    .string()
    .default("http://localhost:3100,http://127.0.0.1:3100")
    .transform((v) =>
      v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  // Public wallets taken from the top holders of liquid tokens: one diversified, one concentrated.
  KEEL_EXAMPLE_WALLETS: wallets(
    "5z7gxL5u4jCW9D6acu28LEw4RKTiBSG1EmXbtCX7efg2,5dSArCafNYy3AhWYMAY7VT7greBYzsJ4TDfU7jyESBB8",
  ),
  /** Empty disables the landing page figures. Defaults to the first example wallet. */
  KEEL_SHOWCASE_WALLET: z.string().trim().optional(),
  /** Shared judge account. Its password is public, so it may not be changed. */
  KEEL_DEMO_EMAIL: z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .transform((value) => value || null),
});

const env = parseEnv(
  runtimeEnvSchema
    .extend(keelEnvSchema.shape)
    .extend(databaseEnvSchema.shape)
    .extend(supabaseEnvSchema.pick({ SUPABASE_URL: true, SUPABASE_PUBLISHABLE_KEY: true }).shape)
    .extend(coingeckoEnvSchema.shape)
    .extend(heliusEnvSchema.shape),
);
const logger = createLogger("keel-api", env);
// Explanations are optional: without a model configured the rest of Keel works unchanged.
const llmEnv = llmEnvSchema.safeParse(process.env);
const llm = llmEnv.success
  ? createLlm(llmEnv.data, {
      onFallback: ({ primary, fallback }) => logger.warn({ primary, fallback }, "llm fallback"),
    })
  : null;
if (!llm) logger.warn("LLM_* not set: explanations are disabled");
const sql = createDb(env.DATABASE_URL, { max: 3 });
const now = () => Date.now();
// Trust scores change rarely, coin ids and categories almost never; both are re-fetched on restart.
const EXCHANGES_TTL_MS = 6 * 60 * 60 * 1000;
let exchanges: { at: number; pending: ReturnType<CoinGeckoClient["exchanges"]> } | null = null;
const coins = new Map<string, CoinRef | null>();
const coingecko = new CoinGeckoClient(env);
const helius = new HeliusClient(env);

const app = await buildApp({
  logger,
  corsOrigins: env.KEEL_CORS_ORIGINS,
  auth: createSupabaseAuth({
    supabaseUrl: env.SUPABASE_URL,
    publishableKey: env.SUPABASE_PUBLISHABLE_KEY,
    // Keel has no operator token: every action is a signed-in user's own.
    adminToken: null,
  }),
  store: new KeelStore(sql),
  analyze: async (owner) => {
    const portfolio = await reconstructWallet(owner, { wallet: helius, prices: coingecko });
    const observations = await gatherObservations(portfolio, {
      onchainTokenPools: (network, address) => coingecko.onchainTokenPools(network, address),
      getTokenLargestAccounts: (mint) => helius.getTokenLargestAccounts(mint),
      getTokenSupply: (mint) => helius.getTokenSupply(mint),
      getTokenAccountOwners: (addresses) => helius.getTokenAccountOwners(addresses),
      getAccountPrograms: (addresses) => helius.getAccountPrograms(addresses),
      coinByContract: async (network, address) => {
        const key = `${network}:${address}`;
        if (!coins.has(key)) coins.set(key, await coingecko.coinByContract(network, address));
        return coins.get(key) ?? null;
      },
      coinTickers: (id) => coingecko.coinTickers(id),
      exchanges: () => {
        if (!exchanges || now() - exchanges.at > EXCHANGES_TTL_MS) {
          const pending = coingecko.exchanges();
          exchanges = { at: now(), pending };
          // A failed fetch is not kept, so the next analysis asks again.
          pending.catch(() => {
            if (exchanges?.pending === pending) exchanges = null;
          });
        }
        return exchanges.pending;
      },
    });
    return { portfolio, exposure: buildExposure(portfolio, observations) };
  },
  sources: [
    {
      name: "Helius",
      use: "Token accounts (SPL and Token-2022), SOL balance, largest holders, account owners and programs",
    },
    {
      name: `CoinGecko ${env.COINGECKO_PLAN === "pro" ? "Pro" : "Demo"} (onchain)`,
      use: "Token prices and the DEX pools each token trades in",
    },
    {
      name: "Jupiter",
      use: "Live swap quotes beside modeled proceeds; preview only, nothing is sent",
    },
    {
      name: "Supabase Postgres",
      use: "Analyses, paper accounts, fills and the append-only ledger",
    },
  ],
  network: `Solana ${env.SOLANA_CLUSTER}`,
  examples: env.KEEL_EXAMPLE_WALLETS,
  llm,
  showcase:
    env.KEEL_SHOWCASE_WALLET === undefined
      ? (env.KEEL_EXAMPLE_WALLETS[0] ?? null)
      : env.KEEL_SHOWCASE_WALLET || null,
  quote: createJupiterQuotes({}, undefined, (err) => logger.warn({ err }, "jupiter quote failed")),
  demoEmail: env.KEEL_DEMO_EMAIL,
});

onShutdown(logger, async () => {
  await app.close();
  await sql.end({ timeout: 5 });
});

await app.listen({ port: env.KEEL_API_PORT, host: env.KEEL_API_HOST });
