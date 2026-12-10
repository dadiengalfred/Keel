// Live run of the Keel pipeline against mainnet (spends Helius and CoinGecko calls).
// Usage: pnpm --filter @keel/core smoke [walletAddress]

import { resolve } from "node:path";
import { CoinGeckoClient, HeliusClient } from "@repo/providers";
import { coingeckoEnvSchema, heliusEnvSchema, loadRootEnvFile, parseEnv } from "@repo/runtime";
import {
  buildExposure,
  comparePlans,
  type ExposureReader,
  engineAssets,
  gatherObservations,
  mostDamagingOrigin,
  reconstructWallet,
} from "../src/index.ts";

// Keel shares the backend's .env, which sits above Keel's own workspace root.
loadRootEnvFile(resolve(import.meta.dirname, "../../.."));
const helius = new HeliusClient(parseEnv(heliusEnvSchema));
const coingecko = new CoinGeckoClient(parseEnv(coingeckoEnvSchema));
const reader: ExposureReader = {
  onchainTokenPools: (n, a) => coingecko.onchainTokenPools(n, a),
  getTokenLargestAccounts: (m) => helius.getTokenLargestAccounts(m),
  getTokenSupply: (m) => helius.getTokenSupply(m),
  getTokenAccountOwners: (a) => helius.getTokenAccountOwners(a),
  getAccountPrograms: (a) => helius.getAccountPrograms(a),
  coinByContract: (n, a) => coingecko.coinByContract(n, a),
  coinTickers: (id) => coingecko.coinTickers(id),
  exchanges: () => coingecko.exchanges(),
};

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

// Default to the owner of JUP's largest token account: a public wallet we can always find.
async function defaultOwner(): Promise<string> {
  const largest = await helius.getTokenLargestAccounts(
    "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  );
  const first = largest.value[0]?.address;
  if (!first) throw new Error("no JUP holders returned");
  const owner = (await helius.getTokenAccountOwners([first]))[0]?.owner;
  if (!owner) throw new Error("could not resolve owner");
  return owner;
}

const owner = process.argv[2] ?? (await defaultOwner());
let t = Date.now();
const p = await reconstructWallet(owner, { wallet: helius, prices: coingecko });
console.log(`wallet ${p.owner} in ${Date.now() - t}ms`);
console.log(
  `  ${p.positions.length} positions, ${p.pricedCount} priced, known ${usd(p.knownValueUsd)}`,
);

t = Date.now();
const exposure = buildExposure(p, await gatherObservations(p, reader));
const cov = exposure.coverage;
console.log(`\nexposure in ${Date.now() - t}ms`);
console.log(
  `  modeled ${cov.modeledCount} (${usd(cov.modeledValueUsd)}), unmodeled ${cov.unmodeledCount} (${usd(cov.unmodeledValueUsd)} + ${cov.unpricedCount} unpriced)`,
);
for (const h of exposure.holdings.filter((x) => x.status === "modeled")) {
  const wallets = h.holders.filter((x) => x.kind === "wallet").length;
  const note = h.holdersUnavailable ? " (holders unavailable)" : "";
  console.log(
    `  ${h.symbol}: ${usd(h.valueUsd ?? 0)} held, liquidity ${usd(h.liquidityUsd)}, ${wallets} wallet holders${note}`,
  );
}
for (const l of exposure.links) {
  const sym = (m: string) => exposure.holdings.find((h) => h.mint === m)?.symbol ?? m;
  console.log(
    `  link ${sym(l.a)}~${sym(l.b)}: ${l.sharedWallets.length} shared wallets, ${l.sharedPools.length} direct pools, common pair ${l.commonPair ? sym(l.commonPair.mint) : "-"}`,
  );
}
for (const ev of exposure.evidence.slice(0, 5)) console.log(`  ${ev.id} ${ev.text}`);

const assets = engineAssets(exposure);
// Same default origin as the API: the holding whose shock does the most damage.
const originMint = mostDamagingOrigin(assets, 0.3, 0.25)[0]?.mint;
const origin = assets.find((a) => a.mint === originMint);
if (origin) {
  t = Date.now();
  const report = comparePlans(assets, {
    origin: origin.mint,
    shock: 0.3,
    liquidityWithdrawal: 0.25,
  });
  console.log(
    `\nplans in ${Date.now() - t}ms: mark ${usd(report.startMarkUsd)}, ${report.scenarios} scenarios, origin ${origin.symbol} −30%`,
  );
  for (const c of report.candidates) {
    const vs = `${c.vsHoldWorstUsd >= 0 ? "+" : "−"}${usd(Math.abs(c.vsHoldWorstUsd))}`;
    const why = c.rejected.length ? `  REJECTED: ${c.rejected[0]}` : "";
    console.log(
      `  #${c.rank ?? "-"} ${c.label}: worst ${usd(c.worstValueUsd)} (${vs} vs hold), cost ${usd(c.costUsd)}${why}`,
    );
  }
}
