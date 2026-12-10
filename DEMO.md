# Keel demo script (3 minutes)

**The one-sentence pitch:** your wallet looks diversified, but the same large wallets hold most of
what you own, so one token's crash spreads to the rest. Keel shows how far, and what to do about it.

Live numbers change with the market. Read them off the screen; never quote figures from memory.

## Before you present

- Open https://keel-ruddy-beta.vercel.app and sign in ahead of time.
- On the dashboard, check the first example wallet (`5y1e…HwBu`) says "analysed Xm/h ago". If it
  is older than a day, press it once beforehand (it re-reads the chain, about a minute).
- Keep a second tab on the landing page as a fallback if the network is slow.

## Walkthrough

**0:00 – Landing page (20s).** "This is a real trader's wallet, about $375K across tokens you all
know: JTO, PYTH, JUP, RAY, RENDER." Point at the two figures: the shock on its own, and the shock
once other holders react.

**0:20 – Portfolio (30s).** Click the example wallet; it opens instantly from the saved analysis.
"Every balance is read from Solana through Helius and priced with CoinGecko. For each token we
measure two kinds of liquidity: trusted DEX pools on Solana, and order-book depth on exchanges
CoinGecko rates 9/10 or higher." Point at the _Top holders_ column: "and who holds it."

**0:50 – Exposure (30s).** "These lines are the hidden part. The same large wallets hold several
of these tokens. If one token drops, those wallets are down on it, and some of them sell the
others." Click a line to show the shared wallets and the evidence.

**1:20 – Stress test (40s).** Read the _In one line_ headline aloud: the small move with no
reaction, then the large one with reactions. "Same shock, same wallet; the difference is the
holders." Show the grid: rows are how hard holders react, columns are liquidity leaving pools.
"We don't predict which row happens. We show the range, and we say so on every page."
Press **Explain**: "The AI writes this, but every sentence must cite facts we computed, and
anything it can't support is removed before you see it."

**2:00 – Response lab (40s).** "Now: what would actually help?" Top-ranked plan, its gain vs
holding, and its cost. Point at _Jupiter live quote_: "This is a real quote from Jupiter right now,
within a fraction of a percent of our model." Click **Review this sale in Jupiter**: "One click
takes you to the swap, and you sign in your own wallet. Keel never touches keys or funds."

**2:40 – Close (20s).** "Keel turns 'I'm diversified' into a number you can check, and a
response you can execute. Real chain data, a deterministic model, an AI that can't make
things up."

## Likely judge questions

- **"Is this a prediction?"** No. It is a conditional scenario range under stated assumptions,
  listed on the Methodology page and under every stress result. No probabilities are attached.
- **"What if the AI hallucinates?"** It can only describe numbers Keel computed. Each sentence
  cites fact IDs; a sentence with an unsupported number, token or claim is rejected, and the
  facts are shown next to the text.
- **"Why not just use Jupiter's price impact?"** Jupiter prices _your_ trade alone. Keel models
  everyone else who holds the same tokens selling first, which is where the loss comes from.
- **"Why does Hold sometimes win?"** Selling costs fees and price impact. When every exit that
  would help breaks a limit you set, Keel says which limit and by how much.
- **"How do you know who the holders are?"** The largest token accounts and the supply are read
  from Solana; account owners are resolved, and programs (pools, vaults) are excluded from selling.
- **"Where does Solana come in?"** Everything: wallet balances (SPL and Token-2022), DEX pools,
  holder accounts and owners, Jupiter quotes, and the swap the user signs.
- **"Why not exchange order books?"** It does include them: CoinGecko's bids within 2% of the
  price, on exchanges CoinGecko trusts, are added as extra depth.

## If something breaks

- **An analysis hangs:** use the landing page; its figures come from the last saved analysis.
- **"Too many analyses":** the rate limit; open an example wallet instead (saved, no new analysis).
- **Explain fails:** say "the fact-checker rejected the model's draft, which is the point", and
  move on.
