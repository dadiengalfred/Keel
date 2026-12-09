# Keel

**Contagion-aware portfolio risk for Solana wallets.**

A wallet can look diversified while every token in it depends on the same whale wallets and the
same thin liquidity. Keel reads a public Solana wallet, finds those shared dependencies, stress-tests
what happens when one holding breaks, and compares holding against partial exits, using the same
scenarios, your own limits and real execution costs. A plan can then be paper-executed into an exact,
reconcilable ledger and checked against a live Jupiter quote.

Keel is read-only. It never asks for a signature or builds a transaction, and none of its output is a
forecast or investment advice.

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

### Stress engine (`keel-aftershock-cp-v1`)

- One constant-product pool per holding, seeded at the observed price with the trusted liquidity, and
  a 0.3% fee kept in the pool.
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

- Liquidity is DEX-only. Centralised exchange depth is not modeled, so stressed losses are
  conservative and often severe for tokens with thin on-chain liquidity.
- Top-holder lists are capped by the RPC, and wallets can be exchanges or custodians that would not
  sell like individuals.
- Holdings are priced on their own pools: a SOL move does not reprice tokens through their SOL pairs.
- Shared ownership is a channel, not a prediction that holders will sell together.

## Data sources

Market data from [CoinGecko](https://www.coingecko.com/) (onchain API), chain data from
[Helius](https://www.helius.dev/), live quotes from [Jupiter](https://jup.ag/). Every block of market or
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

```bash
pnpm install && pnpm check        # core + api: lint, typecheck, tests
pnpm --filter @keel/api dev       # API on :4100 (reads the shared backend .env)
cd web && pnpm install && pnpm dev   # web on :3100
```

The web app reads `VITE_KEEL_API_BASE` (default `http://127.0.0.1:4100`).

### API

| Method     | Path                             | Notes                                                                    |
| ---------- | -------------------------------- | ------------------------------------------------------------------------ |
| `POST`     | `/v1/analyses`                   | `{ owner, shock?, liquidityWithdrawal?, fresh? }`. Public, rate limited. |
| `GET`      | `/v1/analyses/:id`               | Stored snapshot with the default scenario grid.                          |
| `POST`     | `/v1/analyses/:id/scenarios`     | `{ grid }`. Re-runs the engine on the snapshot; no provider calls.       |
| `POST`     | `/v1/analyses/:id/plans`         | `{ grid?, policy? }`.                                                    |
| `GET`      | `/v1/quote`                      | Jupiter quote preview: `inputMint`, `amountRaw`, `slippageBps`.          |
| `POST/GET` | `/v1/paper/accounts`             | Requires sign-in.                                                        |
| `GET`      | `/v1/paper/accounts/:id`         | Ledger, balances, fill.                                                  |
| `POST`     | `/v1/paper/accounts/:id/execute` | `{ candidateId, grid, policy, idempotencyKey }`.                         |
