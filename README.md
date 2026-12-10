# Keel

**Contagion-aware portfolio risk for Solana wallets.**

A wallet can look diversified while every token in it depends on the same whale wallets and the
same thin liquidity. Keel reads a public Solana wallet, finds those shared dependencies, stress-tests
what happens when one holding breaks, and compares holding against partial exits, using the same
scenarios, your own limits and real execution costs. A plan can then be paper-executed into an exact,
reconcilable ledger and checked against a live Jupiter quote.

Keel is read-only. It never asks for a signature or builds a transaction, and none of its output is a
forecast or investment advice.

|                     |                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------- |
| **Live app**        | https://keel-ruddy-beta.vercel.app (paste any public Solana wallet address, or pick an example)     |
| **Public API**      | https://keel.34-229-223-86.sslip.io (try [`/v1/meta`](https://keel.34-229-223-86.sslip.io/v1/meta)) |
| **Demo video**      | _add the link here (3 minutes or less)_                                                             |
| **Hackathon track** | Long Tail: Trading & Financial Markets                                                              |

## The problem, in plain words

Holding five tokens feels safer than holding one. But if the same few large wallets hold all five,
and those tokens trade in thin pools, one crash can drag the rest down: those wallets lose money on
the first token and sell the others. A normal portfolio tracker shows you prices and balances; it
does not show you these hidden ties, and it cannot tell you what selling part of a position would
really cost in today's liquidity.

Keel answers three questions for any public Solana wallet:

1. **What is this portfolio quietly exposed to?** Which holdings share big holders or depend on the
   same thin liquidity.
2. **What happens if one holding breaks?** A stress test that lets holders react, wave by wave.
3. **What should I do about it?** Holding compared with selling 10%, 25% or 50% of the most exposed
   holdings, with real fees and price impact, checked against your own limits and a live Jupiter
   quote, then paper-traded into an exact ledger.

**Who it is for:** Solana holders, small funds and treasury managers who want to see the risk they
cannot see in a wallet app, and to size a response with real execution costs.

## Words used on this page

| Word                     | Meaning                                                                                                               |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| **Shock**                | The starting fall applied to one holding, e.g. "this token falls 30%".                                                |
| **Holder response (α)**  | How strongly other big holders react. α = 0.3 means a wallet that just lost 10% sells 3% of its other holdings.       |
| **Liquidity withdrawal** | The share of pool liquidity that disappears during a crash.                                                           |
| **Grid**                 | Every combination of 4 holder responses × 2 liquidity states, so results are shown as a range rather than one number. |
| **Plan**                 | Hold, or a partial exit (10%, 25% or 50% of one or two holdings), run through the same grid.                          |
| **Policy**               | Your limits: the most you will sell of one token, total turnover, cost, and which tokens may be sold.                 |
| **Paper account**        | A simulated copy of the wallet where a plan is "executed" into a ledger. No real trade happens.                       |
| **Observed vs Model**    | Data read from the chain or market is tagged "Observed"; engine output is tagged "Model". They never look alike.      |

## Screenshots

> _Add 2 to 4 images to `docs/screenshots/` with these names, or change the paths below._

|                                                                                                |                                                                          |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| ![Portfolio: holdings, coverage and hidden connections](docs/screenshots/portfolio.png)        | ![Stress: one holding breaks, wave by wave](docs/screenshots/stress.png) |
| ![Response: plans compared with real costs and a Jupiter quote](docs/screenshots/response.png) | ![Paper: the executed plan's ledger](docs/screenshots/paper.png)         |

## Workflow

| Step             | What you see                                                                                                                                                                                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **01 Portfolio** | Every SPL, Token-2022 and native SOL balance, priced. Coverage: what is modeled, what is not and why, and how many tokens have no price (their value is unknown, never $0). A graph of hidden connections between holdings, each backed by cited evidence.                                 |
| **02 Stress**    | Shock one holding, withdraw liquidity, and let the wallets that hold it sell their other positions in proportion to their losses. A grid of 4 holder behaviours × 2 liquidity states, a per-holding breakdown and a round-by-round playback.                                               |
| **03 Response**  | Hold plus 10/25/50% exits of the most exposed holdings, and two-leg combinations, all run through the same grid and checked against per-token, turnover, cost and allow-list limits. Rejected plans stay visible with their reasons. A live Jupiter quote sits next to every modeled sale. |
| **04 Paper**     | A simulated account copied from the analysis snapshot. One plan per account, an idempotent fill and an append-only ledger in raw on-chain units, recomputed and reconciled in the browser.                                                                                                 |

## Methodology

### Wallet reconstruction

- Token accounts are read from Helius for both the SPL Token and Token-2022 programs, plus native
  SOL, and aggregated per mint. Raw amounts stay as integers (`bigint`) end to end.
- Prices come from CoinGecko's onchain token endpoint. A token without a price is counted and listed
  but never valued.

### Dependency exposure

For up to 8 holdings worth at least $1:

- **Liquidity** comes from CoinGecko onchain pools. A pool only counts if it is paired with SOL, USDC,
  USDT or a major staked SOL token **and** prices the token within 10% of the market price. This
  filter matters: unfiltered pool lists contain spam pools reporting billions in reserves.
- **Holders**: the largest token accounts (Helius) are resolved to their owners, and each owner is
  classified by the program that owns it: a wallet (System Program), a program (pools, vaults,
  custody), unresolved, or the analysed wallet itself.
- **Links** between two holdings: wallets holding both, pools trading one directly against the other,
  or a common pair asset carrying at least a quarter of both holdings' liquidity. Every link carries
  evidence IDs that point to the observation and its provenance.

### Stress engine (`keel-aftershock-cp-v2`)

- One constant-product pool per holding, seeded at the observed price with the trusted DEX liquidity
  plus exchange order-book depth, and a 0.3% fee kept in the pool.
- Exchange depth is the bids within 2% of the price on exchanges CoinGecko rates 9/10 or higher,
  converted into the pool size in which selling that much moves the price 2%.
- Round 0 withdraws the chosen share of liquidity from every pool and applies the shock to the origin.
- In each later round, every wallet among a holding's top holders sells α × (its new drawdown) of each
  modeled holding it owns, where its drawdown is the worst price fall across those holdings.
  Programs and the analysed wallet never sell. The engine runs at most 5 rounds and stops early when
  no holder faces new stress.
- The grid is α ∈ {0, 0.1, 0.3, 0.6} × {no withdrawal, chosen withdrawal}. Results are shown as a range,
  with no probabilities attached.
- The default origin is the holding whose shock does the most modeled damage to the portfolio.

### Plans and paper execution

- Every candidate sells into today's pools first (paying fees and price impact), then faces the same
  grid. Plans are ranked by worst-case value, then by lower cost. Hold is always present as the
  baseline.
- Paper fills debit exact fractions of raw balances and credit simulated USDC floored to whole
  micro-units. The swap fee is shown inside the proceeds and never charged twice. A repeated request
  with the same idempotency key replays the original fill; a second plan on the same account is refused.
- Analyses and fills are stored with a SHA-256 hash over canonical JSON, so a fill can be tied to the
  exact snapshot it used.

### Known limits

- Exchange depth is read from order books within 2% of the price. Deeper order books, and liquidity
  that returns after a crash, are not modeled, so stressed losses lean conservative.
- Top-holder lists are capped by the RPC, and wallets can be exchanges or custodians that would not
  sell like individuals.
- Holdings are priced on their own pools: a SOL move does not reprice tokens through their SOL pairs.
- Shared ownership is a channel, not a prediction that holders will sell together.

## How CoinGecko API is used

CoinGecko data prices the wallet and sizes every modeled sale. Each response is stored with its
endpoint and fetch time (provenance), and every block of data in the app shows its source.

| Endpoint                                                | Used for                                                                                                                       |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `GET /onchain/networks/solana/tokens/multi/{addresses}` | Prices every token in the wallet (in batches). A token with no price is listed but never valued.                               |
| `GET /onchain/networks/solana/tokens/{address}/pools`   | Each holding's DEX pools and reserves: the liquidity every stress test and every plan sells into. Spam pools are filtered out. |
| `GET /coins/solana/contract/{address}`                  | Maps a mint to its CoinGecko coin id.                                                                                          |
| `GET /coins/{id}/tickers`                               | Exchange order-book depth (bids within 2% of the price), added to the liquidity.                                               |
| `GET /exchanges`                                        | Exchange trust scores, so only exchanges rated 9/10 or higher count.                                                           |

All calls go through one HTTP client with timeouts, retries, rate limiting and response validation
(zod). It works with a free Demo key or a Pro/Analyst key (`COINGECKO_PLAN`).

## How Solana is used

- **The wallet itself:** `getBalance` and `getTokenAccountsByOwner` (SPL Token and Token-2022) read
  every balance of the address you enter, from Solana mainnet through Helius.
- **Holders:** `getTokenLargestAccounts` and `getTokenSupply` for each holding, then
  `getMultipleAccounts` to find each account's real owner and whether it is a wallet or a program.
- **Execution check:** a live Jupiter quote on Solana sits next to every modeled sale.
- **Exact units:** raw on-chain amounts stay as integers (`bigint`) from the chain to the paper
  ledger.

Keel only reads. It never asks for a signature or builds a transaction.

## What was built during the hackathon

Everything in this repository was built from 1 Dec 2026 onwards (first commit 9 Dec).

**Shared with our other entries, and not part of this entry's claim:** the backend packages in the
[Nexus-Agent monorepo](https://github.com/dadiengalfred/Nexus-Agent) (`packages/http`,
`packages/providers`, `packages/runtime`, `packages/db`, `packages/auth`, `packages/llm`): the HTTP
client, the CoinGecko and Helius clients, sign-in and the LLM client.

**New in Keel (this entry):** wallet reconstruction, dependency exposure and its evidence graph, the
stress engine, plans and policy checks, Jupiter comparison, paper accounts with an exact ledger,
plain-language explanations, and the whole web app.

Our separate Analytics entry, [Stratum](https://github.com/dadiengalfred/Stratum), reuses Keel's
engine as a library on a fixed public set of tokens. Keel is the only one of the two that works on a
user's own wallet and plans a response.

## Data sources

Data provided by [CoinGecko](https://www.coingecko.com/). On-chain data provided by
[GeckoTerminal](https://www.geckoterminal.com/). Chain data via [Helius](https://www.helius.dev/),
live quotes from [Jupiter](https://jup.ag/). Keel is an independent project and is not affiliated
with or endorsed by any of these providers. Every block of market or
chain data in the UI shows its source and fetch time.

## Layout

```
core/   engine, exposure, plans, paper ledger, hashing (pure TypeScript, tested)
api/    Fastify API: analyses, scenarios, plans, quotes, paper accounts
web/    Vite + React app (standalone install, deploys on its own)
```

`core` and `api` run on a shared backend alongside other services and link its shared packages
(HTTP client, providers, runtime, auth, database). `web` depends on nothing outside its folder.

## Running locally

Keel's API uses the shared backend packages, so it runs inside the Nexus-Agent monorepo. The
folders must sit like this:

```
Nexus-Agent/                  ← github.com/dadiengalfred/Nexus-Agent
├── packages/                 ← shared HTTP client, CoinGecko + Helius clients, runtime, db, auth
├── supabase/migrations/      ← database tables, Keel's included
├── .env                      ← your keys (copied from .env.example)
└── products/
    └── keel/                 ← this repository
```

**You need:** Node.js 24+, pnpm (`npm install -g pnpm`), Docker (for the local database), a
CoinGecko API key (a free Demo key works) and a Helius API key (the free tier works).

**1. Get the code and install.**

```bash
git clone https://github.com/dadiengalfred/Nexus-Agent.git
```
```bash
cd Nexus-Agent && pnpm install
```
```bash
git clone https://github.com/dadiengalfred/Keel.git products/keel
```
```bash
cd products/keel && pnpm install
```

**2. Add your keys.** Keel reads the `.env` file at the **root** of the monorepo.
`products/keel/.env.example` lists every setting Keel reads, with its default. You need
`COINGECKO_API_KEY`, `HELIUS_API_KEY`, `DATABASE_URL`, `SUPABASE_URL` and
`SUPABASE_PUBLISHABLE_KEY`; the `LLM_*` settings are optional (they turn on the written
explanations).

```bash
cp ../../.env.example ../../.env
```

**3. Start the database.** From the monorepo root, start local Supabase (Docker) and create the
tables, then copy the `DATABASE_URL`, `SUPABASE_URL` and publishable key it prints into `.env`:

```bash
cd ../.. && pnpm exec supabase start && pnpm exec supabase db reset
```

**4. Run.** From `products/keel`. First the checks (lint, typecheck and tests; no network calls):

```bash
pnpm check
```

Then the API on http://127.0.0.1:4100:

```bash
pnpm --filter @keel/api dev
```

Then, in a second terminal from `products/keel`, the web app on http://127.0.0.1:3100:

```bash
cd web && pnpm install && pnpm dev
```

The web app reads `VITE_KEEL_API_BASE` (default `http://127.0.0.1:4100`).

**Deploy:** the API image builds from the monorepo root (`docker build -f products/keel/Dockerfile .`).
The web app in `web/` deploys to Vercel on its own: set the root directory to `web` and
`VITE_KEEL_API_BASE` to your API's URL.

### API

| Method     | Path                                                 | Notes                                                                    |
| ---------- | ---------------------------------------------------- | ------------------------------------------------------------------------ |
| `GET`      | `/health`                                            | Whether the API is up.                                                   |
| `GET`      | `/v1/meta`                                           | Example wallets, sources, engine settings.                               |
| `GET`      | `/v1/showcase`                                       | Figures for the landing page, from the showcase wallet.                  |
| `POST`     | `/v1/auth/signup`, `/login`, `/refresh`, `/password` | Accounts for paper trading.                                              |
| `POST`     | `/v1/analyses`                                       | `{ owner, shock?, liquidityWithdrawal?, fresh? }`. Public, rate limited. |
| `GET`      | `/v1/analyses/:id`                                   | Stored snapshot with the default scenario grid.                          |
| `POST`     | `/v1/analyses/:id/scenarios`                         | `{ grid }`. Re-runs the engine on the snapshot; no provider calls.       |
| `POST`     | `/v1/analyses/:id/plans`                             | `{ grid?, policy? }`.                                                    |
| `POST`     | `/v1/analyses/:id/explain`                           | A plain-language explanation (only when `LLM_*` is set).                 |
| `GET`      | `/v1/quote`                                          | Jupiter quote preview: `inputMint`, `amountRaw`, `slippageBps`.          |
| `POST/GET` | `/v1/paper/accounts`                                 | Requires sign-in.                                                        |
| `GET`      | `/v1/paper/accounts/:id`                             | Ledger, balances, fill.                                                  |
| `POST`     | `/v1/paper/accounts/:id/execute`                     | `{ candidateId, grid, policy, idempotencyKey }`.                         |
