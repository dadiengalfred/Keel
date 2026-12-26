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
| **Judge login**     | `judge@example.com` / `nexus-judge-2026`, for paper trading (a demo paper account is already there) |
| **Public API**      | https://keel.34-229-223-86.sslip.io (try [`/v1/meta`](https://keel.34-229-223-86.sslip.io/v1/meta)) |
| **Demo video**      | https://youtu.be/Ncp2uZLNzGc                                                                        |
| **Launch thread**   | https://x.com/dadiengalfred/status/2131196360041095473                                              |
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

| Word                     | Meaning                                                                                                                                                                                              |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Shock**                | The starting fall applied to one holding, e.g. "this token falls 30%".                                                                                                                               |
| **Holder response (α)**  | How strongly other big holders react. α = 0.3 means a wallet that just lost 10% sells 3% of its other holdings.                                                                                      |
| **Liquidity withdrawal** | The share of pool liquidity that disappears during a crash.                                                                                                                                          |
| **Grid**                 | Every combination of 4 holder responses × 2 liquidity states, so results are shown as a range rather than one number. Formulas in [How every number is calculated](#how-every-number-is-calculated). |
| **Plan**                 | Hold, or a partial exit (10%, 25% or 50% of one or two holdings), run through the same grid.                                                                                                         |
| **Policy**               | Your limits: the most you will sell of one token, total turnover, cost, and which tokens may be sold.                                                                                                |
| **Paper account**        | A simulated copy of the wallet where a plan is "executed" into a ledger. No real trade happens.                                                                                                      |
| **Observed vs Model**    | Data read from the chain or market is tagged "Observed"; engine output is tagged "Model". They never look alike.                                                                                     |

## Screenshots

|                                                                                 |                                                                          |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| ![Exposure: hidden connections between holdings](docs/screenshots/exposure.png) | ![Stress: one holding breaks, wave by wave](docs/screenshots/stress.png) |
| ![Response lab: plans compared against your limits](docs/screenshots/plans.png) | ![Landing page](docs/screenshots/landing.png)                            |

## Workflow

| Step             | What you see                                                                                                                                                                                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **01 Portfolio** | Every SPL, Token-2022 and native SOL balance, priced. Coverage: what is modeled, what is not and why, and how many tokens have no price (their value is unknown, never $0). A graph of hidden connections between holdings, each backed by cited evidence.                                 |
| **02 Stress**    | Shock one holding, withdraw liquidity, and let the wallets that hold it sell their other positions in proportion to their losses. A grid of 4 holder behaviours × 2 liquidity states, a per-holding breakdown and a round-by-round playback.                                               |
| **03 Response**  | Hold plus 10/25/50% exits of the most exposed holdings, and two-leg combinations, all run through the same grid and checked against per-token, turnover, cost and allow-list limits. Rejected plans stay visible with their reasons. A live Jupiter quote sits next to every modeled sale. |
| **04 Paper**     | A simulated account copied from the analysis snapshot. One plan per account, an idempotent fill and an append-only ledger in raw on-chain units, recomputed and reconciled in the browser.                                                                                                 |

## How every number is calculated

Everything below is plain arithmetic in [`core/src`](core/src). There is no randomness and no AI in
any number: the same snapshot and the same settings always give the same result, and every analysis
is stored with a hash so you can check that. The AI (optional) only writes a plain-language summary
of numbers that already exist.

### 1. Reading the wallet

- Token accounts are read from Helius for both the SPL Token and Token-2022 programs, plus native
  SOL, and added up per mint. Raw amounts stay as integers (`bigint`) the whole way.
- Each mint is priced from CoinGecko's onchain token endpoint:

  ```math
  \text{value} = \frac{\text{raw amount}}{10^{\text{decimals}}} \times \text{price}
  ```
- A token with no price is counted and listed, but its value is shown as **unknown**, never $0.
- **Which holdings are modeled:** priced holdings worth at least **$1**, largest first, at most
  **8**. The others are listed with the reason they were left out ("Below $1", "Outside the 8
  largest holdings", "No trusted DEX liquidity", and so on).

### 2. Liquidity: what a sale would trade against

**DEX pools.** For each modeled holding, Keel reads its pools from CoinGecko. A pool counts as
liquidity only if both of these hold:

1. it pairs the token with a reference asset: SOL, USDC, USDT or a major staked SOL token;
2. it prices the token close to the market:

   ```math
   \left|\frac{\text{pool price}}{\text{CoinGecko price}} - 1\right| \le 10\%
   ```

This filter matters: raw pool lists contain abandoned or spam pools that report billions in reserves
at absurd prices. Pools that fail it are still shown as dependencies, but their reserves are not
counted.

```math
\text{DEX liquidity} = \sum_{\text{counted pools}} \text{reserve (USD)}
```

**Exchange order books.** CoinGecko reports, for each exchange market, how many dollars of bids
sit within 2% below the price (`cost_to_move_down_usd`). Keel adds these up over markets that are:

- on an exchange CoinGecko rates **9/10 or higher** for trust, and
- not flagged by CoinGecko as anomalous or stale.

That depth (call it `D`) is not a pool, so Keel converts it into the constant-product pool in which
selling `D` dollars' worth moves the price exactly 2%. In such a pool the USD side falls by `D` when
the price falls 2%, and the USD side scales with the square root of the price:

```math
y\,(1 - \sqrt{0.98}) = D \quad\Rightarrow\quad y = \frac{D}{1 - \sqrt{0.98}} \quad\Rightarrow\quad \text{equivalent pool} = 2y = \frac{2D}{1 - \sqrt{0.98}} \approx 199 \times D
```

So $100,000 of bids within 2% counts as a pool of about $19.9M. The market the cascade trades
against is then:

```math
\text{market liquidity} = \text{DEX liquidity} + \frac{2D}{1 - \sqrt{0.98}}
```

### 3. Holders and hidden links

**Holders.** For each modeled holding Keel reads the token's largest accounts
(`getTokenLargestAccounts`, at most 20) and the supply (`getTokenSupply`), then resolves each
account to its owner (`getMultipleAccounts`). Each owner is classified by the program that owns it:

| Class             | Meaning                                                 | Can it sell in the model? |
| ----------------- | ------------------------------------------------------- | ------------------------- |
| Wallet            | Owned by the System Program: a person, fund or exchange | Yes                       |
| Program           | Pools, vaults, custody: owned by a program              | No                        |
| Unresolved        | The owner could not be read                             | No                        |
| The wallet itself | The address you are analysing                           | No                        |

A holder's share is computed in integers:

```math
\text{share}\,\% = \frac{\left\lfloor \text{raw} \times 10^{6} / \text{supply} \right\rfloor}{10^{4}}
```

**Links** between two holdings A and B. Keel reports a link when any of these is true:

| Link              | Rule                                                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Shared wallets    | A wallet (not a program) is among the largest holders of both.                                                                                               |
| Direct pool       | A pool trades A directly against B.                                                                                                                          |
| Common pair asset | Some asset C carries **≥ 25%** of A's pool reserves **and** ≥ 25% of B's. Share of C for A = reserves of A's pools paired with C ÷ all of A's pool reserves. |

Every link carries evidence IDs that point to the observation and where it came from.

### 4. The stress engine (`keel-aftershock-cp-v2`)

**The pool.** Each modeled holding gets one constant-product pool, priced in USD, seeded at the
observed price `P` with half of the market liquidity on each side:

```math
y = \frac{\text{market liquidity}}{2} \qquad x = \frac{y}{P} \qquad k = x \cdot y \qquad \text{price} = \frac{y}{x}
```

**A sale.** Selling `t` tokens with the **0.3%** fee `f` (the fee stays in the pool):

```math
x_{\text{eff}} = x + t(1 - f) \qquad y' = \frac{k}{x_{\text{eff}}} \qquad \text{proceeds} = y - y' \qquad x' = x + t
```

**A liquidity withdrawal** of share `w` removes the same share of both sides, so the price does not
move but the pool gets thinner:

```math
x' = x(1 - w) \qquad y' = y(1 - w)
```

**The shock.** An outside seller pushes the origin's price down by `s` (for example 30%). Since a
constant-product price is `k / x²`, a price factor of `(1 − s)` means:

```math
x' = \frac{x}{\sqrt{1 - s}} \qquad y' = y\sqrt{1 - s}
```

**The rounds.**

- **Round 0:** withdraw share `w` from every pool, then apply the shock to the origin.
- **Rounds 1 to 5:** every wallet among the holders looks at all the modeled tokens it holds. Its
  **drawdown** is the worst price fall among them since the start:

  ```math
  \text{drawdown}(\text{token}) = 1 - \frac{\text{price now}}{\text{price at start}}
  \qquad
  \text{worst} = \max_{\text{tokens it holds}} \text{drawdown}
  ```

  It reacts only to the part of that loss it has not reacted to yet:

  ```math
  \text{fresh} = \text{worst} - \text{worst it already responded to}
  ```

  If `fresh` is positive, the wallet sells, of **every** modeled token it holds:

  ```math
  \text{sell} = \min(\text{balance},\ \alpha \times \text{fresh} \times \text{balance})
  ```

  All sales of a round are added up per token and sold into that token's pool.
- The cascade stops after 5 rounds, or earlier when no wallet has fresh stress (below 10⁻⁶).

So `α = 0.3` means: a wallet that has just lost another 10% on its worst token sells 3% of each of
its holdings. `α = 0` means nobody reacts, which isolates the effect of the shock and the
withdrawal alone.

**Your result.** For each of your holdings:

```math
\text{start value} = \text{tokens} \times \text{start price} \qquad \text{end value} = \text{tokens} \times \text{end price}
```

The portfolio's loss is the difference of the sums.

**Worked example.** Two tokens. AAA: price $1, liquidity $1M (x = 500,000, y = $500,000). BBB:
price $2, liquidity $2M (x = 500,000, y = $1M). One whale holds 100,000 AAA and 50,000 BBB. You hold
10,000 AAA and 5,000 BBB ($20,000). Shock AAA by 30%, α = 0.3, no withdrawal.

| Round | What happens                                                                              | AAA price | BBB price |
| ----- | ----------------------------------------------------------------------------------------- | --------- | --------- |
| 0     | AAA shocked: x = 500,000 ÷ √0.7 = 597,614, y = 500,000 × √0.7 = 418,330                   | $0.7000   | $2.0000   |
| 1     | Whale's worst loss 30%, fresh 30% → sells 0.3 × 0.3 = 9% of each: 9,000 AAA and 4,500 BBB | $0.6794   | $1.9645   |
| 2     | Worst is now 32.06%, fresh 2.06% → sells 0.62% of what is left: 562 AAA, 281 BBB          | $0.6782   | $1.9624   |
| 3–5   | Fresh stress keeps shrinking (34, 2, 0.1 AAA sold)                                        | $0.6781   | $1.9622   |

Your $20,000 ends at **$16,591.82**: AAA fell 32.2% and BBB, which nobody shocked, fell 1.9% only
because the same whale held both.

**The grid.** Instead of one guess, every view runs the full grid:

```math
\alpha \in \{0,\ 0.1,\ 0.3,\ 0.6\} \quad\times\quad \text{withdrawal} \in \{0,\ w\}
```

That is 8 scenarios (4 if `w = 0`). Results are shown as a range from best to worst, with no
probabilities attached. Defaults: shock **30%**, withdrawal **25%**.

**Default origin.** Keel shocks each holding in turn under the harshest grid point (α = 0.6, the
chosen withdrawal) and starts from the one that leaves the portfolio worth the least. Stablecoins
are skipped (a 30% fall of a stablecoin is a depeg, not market stress) unless the wallet holds
nothing else.

### 5. Plans: what to do about it

**Which holdings get exit plans.** Take holding's worst scenario in the grid and each asset's loss
in it. An asset is a candidate if its loss is at least **1%** of the total loss; the **3** largest
candidates are kept.

**The plans:**

| Plan        | Rule                                                       |
| ----------- | ---------------------------------------------------------- |
| Hold        | Do nothing. Always present, always allowed: the baseline.  |
| Single exit | Sell **10%, 25% or 50%** of one candidate (up to 9 plans). |
| Pair exit   | Sell **25%** of each of two candidates (up to 3 plans).    |

**Executing a plan in the model.** A plan's sales happen first, before the crash, at today's prices:

- your fill uses **DEX pools only**, as an on-chain swap would:

  ```math
  \text{proceeds} = \text{sale into a pool seeded with DEX liquidity only (0.3\% fee)}
  ```
- the market moves by the same sale against the **full** market liquidity (DEX plus exchange
  depth), and the crash grid then starts from that moved market, with your remaining tokens.

For each leg (one token sold):

```math
\text{mark value} = \text{tokens} \times \text{price before the sale}
\qquad
\text{slippage (bps)} = \left(1 - \frac{\text{proceeds}}{\text{mark value}}\right) \times 10\,000
```

The slippage includes the 0.3% fee. For the whole plan:

```math
\text{turnover} = \sum \text{mark values} \qquad \text{cost} = \text{turnover} - \sum \text{proceeds}
```

Each plan is scored over the same grid, with the cash it raised added back:

```math
\text{value in a scenario} = \text{cash raised} + \text{end value of what you still hold}
\qquad
\text{worst} = \min_{\text{grid}} \qquad \text{best} = \max_{\text{grid}}
```

```math
\text{vs hold} = \text{worst}_{\text{plan}} - \text{worst}_{\text{hold}}
```

**Your limits (policy).** A plan is rejected, and stays visible with the reason, if any of these
fail:

| Limit          | Rule                                     | Default                                   |
| -------------- | ---------------------------------------- | ----------------------------------------- |
| Per-token sale | each leg's mark value ≤ limit            | 10% of the modeled value, at least $1,000 |
| Turnover       | sum of mark values ≤ limit               | 25% of the modeled value, at least $2,500 |
| Execution cost | each leg's slippage ≤ limit              | 100 bps (1%)                              |
| Allowed tokens | each leg's token is on the list (if set) | no list                                   |

Default limits are rounded down to a "nice" number, 1, 2 or 5 × a power of ten, so they read like
numbers a person would pick:

```math
p = 10^{\lfloor \log_{10} n \rfloor} \qquad m = n / p \qquad \text{nice}(n) = \begin{cases} 5p & m \ge 5 \\ 2p & m \ge 2 \\ p & \text{otherwise} \end{cases}
```

For a wallet with $73,000 modeled: per-token 10% = $7,300 → **$5,000**, turnover 25% = $18,250 →
**$10,000**.

**Ranking.** Accepted plans are ranked by **worst-case value, highest first**, and ties by **lower
cost**. Keel never tells you to pick one: it shows how each plan does in the bad cases and what it
costs.

**Live check against Jupiter.** Next to each modeled sale Keel asks Jupiter for a real quote for the
same amount into USDC and shows the difference:

```math
\text{gap} = \frac{\text{Jupiter USDC out}}{\text{modeled proceeds}} - 1
```

A large gap means the real routes are deeper or thinner than the model assumes.

### 6. Paper execution and the ledger

A paper account copies the wallet's balances from the analysis snapshot. Executing a plan writes an
append-only ledger, in raw on-chain units:

```math
\text{sold raw} = \left\lfloor \frac{\text{balance raw} \times \operatorname{round}(\text{fraction} \times 10\,000)}{10\,000} \right\rfloor
\qquad
\text{USDC raw} = \left\lfloor \text{proceeds} \times 10^{6} \right\rfloor
```

- The fee shown on the fill is `tokens × 0.3% × price`. It is already inside the proceeds, so it is
  shown and never charged twice.
- Proceeds are floored to whole USDC micro-units, so the ledger can never credit money the model did
  not produce.
- One plan per account. A repeated request with the same idempotency key replays the original fill
  instead of trading again.
- The browser recomputes the balances from the ledger entries and shows whether they reconcile.

**Hashes.** Analyses and fills are stored with

```math
\text{hash} = \operatorname{SHA\text{-}256}(\text{canonical JSON})
```

where canonical JSON sorts every object's keys, so a fill can be tied to the exact snapshot it used.

### 7. Known limits

- Exchange depth is read from order books within 2% of the price. A constant-product curve keeps
  adding depth further from the price, which real order books may not, and liquidity that returns
  after a crash is not modeled.
- Top-holder lists are capped at 20 accounts by the RPC, so holdings outside that list are not
  modeled, and wallets can be exchanges or custodians that would not sell like individuals.
- Each holding is priced on its own pool: a SOL move does not reprice tokens through their SOL
  pairs.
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
Everything in it is part of this entry: wallet reconstruction, dependency exposure and its
evidence graph, the stress engine, plans and policy checks, the Jupiter comparison, paper accounts
with an exact ledger, plain-language explanations, the API (with its HTTP, CoinGecko and Helius
clients) and the whole web app.

## Data sources

Data provided by [CoinGecko](https://www.coingecko.com/). On-chain data provided by
[GeckoTerminal](https://www.geckoterminal.com/). Chain data via [Helius](https://www.helius.dev/),
live quotes from [Jupiter](https://jup.ag/). Keel is an independent project and is not affiliated
with or endorsed by any of these providers. Every block of market or
chain data in the UI shows its source and fetch time.

## Layout

```
core/       engine, exposure, plans, paper ledger, hashing (pure TypeScript, tested)
api/        Fastify API: analyses, scenarios, plans, quotes, paper accounts
web/        Vite + React app (standalone install, deploys on its own)
lib/        plumbing: http client, providers (CoinGecko, Helius), runtime, db, auth, llm, contracts
supabase/   local Supabase config and the migration that creates Keel's tables
Dockerfile  API image (build from this folder)
```

Everything the API needs is in this repository.

## Running locally

**You need:** Node.js 24+, pnpm (`npm install -g pnpm`), Docker (for the local database), a
CoinGecko API key (a free Demo key works) and a Helius API key (the free tier works).

**1. Get the code and install.**

```bash
git clone https://github.com/dadiengalfred/Keel.git
```
```bash
cd Keel && pnpm install && pnpm --dir web install
```

**2. Add your keys.**

```bash
cp .env.example .env
```

Fill in `COINGECKO_API_KEY`, `HELIUS_API_KEY`, `DATABASE_URL`, `SUPABASE_URL` and
`SUPABASE_PUBLISHABLE_KEY`. The `LLM_*` settings are optional (they turn on the written
explanations). Every setting is explained in the file.

**3. Start the database.** This starts a local Supabase in Docker and creates Keel's tables from
`supabase/migrations/`. Copy the `DATABASE_URL`, `SUPABASE_URL` and publishable key it prints into
`.env`.

```bash
pnpm exec supabase start
```
```bash
pnpm exec supabase db reset
```

**4. Run.** First the checks (lint, typecheck and tests; no network calls):

```bash
pnpm check
```

Then the API on http://127.0.0.1:4100:

```bash
pnpm --filter @keel/api dev
```

Then, in a second terminal, the web app on http://127.0.0.1:3100:

```bash
pnpm --dir web dev
```

The web app reads `VITE_KEEL_API_BASE` (default `http://127.0.0.1:4100`).

**Where each part runs:**

| Part               | Runs on                                           | Address                             |
| ------------------ | ------------------------------------------------- | ----------------------------------- |
| API (the back end) | Our AWS EC2 server, in Docker, behind Caddy (TLS) | https://keel.34-229-223-86.sslip.io |
| Web app (the UI)   | Vercel, as a static site built from `web/`        | https://keel-ruddy-beta.vercel.app  |

Vercel only hosts the web app. Its root directory is set to `web`, so it builds `web/` into static
files and never sees or runs the API. Pushing to GitHub redeploys the web app only; the API is
updated on the server (`docker build -t keel-api .` from the root of this repository).

The production build reads the API address from `web/.env.production` (`VITE_KEEL_API_BASE`, a
public URL). A `VITE_KEEL_API_BASE` set in Vercel's settings takes priority.

> On Vercel, always set **Root Directory** to `web`. With the repository root instead, Vercel would
> treat the `api/` folder as serverless functions.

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
