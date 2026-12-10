import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { api } from "./api.ts";
import type { Analysis, Grid, Holding, Meta, Policy } from "./schemas.ts";

export interface AsyncState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
}

/** Runs `load` whenever `key` changes; stale responses from an older key are dropped. */
export function useAsync<T>(key: string | null, load: () => Promise<T>) {
  const [state, setState] = useState<AsyncState<T>>({ data: null, error: null, loading: !!key });
  const loadRef = useRef(load);
  loadRef.current = load;
  const [nonce, setNonce] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: nonce forces a reload on retry
  useEffect(() => {
    if (!key) return;
    let live = true;
    setState((s) => ({ data: s.data, error: null, loading: true }));
    loadRef.current().then(
      (data) => live && setState({ data, error: null, loading: false }),
      (e: unknown) =>
        live &&
        setState((s) => ({
          data: s.data,
          error: e instanceof Error ? e.message : "Request failed",
          loading: false,
        })),
    );
    return () => {
      live = false;
    };
  }, [key, nonce]);

  const retry = useCallback(() => setNonce((n) => n + 1), []);
  return { ...state, retry };
}

// Analyses are immutable snapshots, so one fetch per id per page load is enough.
const analyses = new Map<string, Promise<Analysis>>();

const LAST_KEY = "keel.lastAnalysis";

/** The analysis the dashboard was last looking at, so sidebar pages stay reachable. */
export function lastAnalysisId(): string | null {
  const id = localStorage.getItem(LAST_KEY);
  if (id && /^[0-9a-f-]{36}$/.test(id)) return id;
  return loadRecent()[0]?.id ?? null;
}
export function setLastAnalysis(id: string) {
  localStorage.setItem(LAST_KEY, id);
}

export function rememberAnalysis(a: Analysis) {
  analyses.set(a.id, Promise.resolve(a));
  saveRecent(a);
  setLastAnalysis(a.id);
}

export function useAnalysis(id: string | null) {
  return useAsync(id, () => {
    if (!id) return Promise.reject(new Error("No analysis selected"));
    let p = analyses.get(id);
    if (!p) {
      p = api.analysis(id).then((a) => {
        saveRecent(a);
        return a;
      });
      p.catch(() => analyses.delete(id));
      analyses.set(id, p);
    }
    return p;
  });
}

export const modeled = (a: Analysis): Holding[] =>
  a.exposure.holdings.filter((h) => h.status === "modeled");

export function symbolOf(a: Analysis, mint: string): string {
  return a.exposure.holdings.find((h) => h.mint === mint)?.symbol ?? mint.slice(0, 4);
}

// ---------- grid & policy in the URL, so every view is a shareable link ----------

export function gridFrom(q: URLSearchParams, a: Analysis): Grid | null {
  const mints = new Set(modeled(a).map((h) => h.mint));
  const origin = q.get("origin") ?? a.params.origin;
  if (!origin || !mints.has(origin)) {
    return a.params.origin ? { ...a.params, origin: a.params.origin } : null;
  }
  const shock = clamp(Number(q.get("shock") ?? a.params.shock), 0.05, 0.9, a.params.shock);
  const w = clamp(
    Number(q.get("w") ?? a.params.liquidityWithdrawal),
    0,
    0.9,
    a.params.liquidityWithdrawal,
  );
  return { origin, shock, liquidityWithdrawal: w };
}

export const gridQuery = (g: Grid) =>
  `origin=${encodeURIComponent(g.origin)}&shock=${g.shock}&w=${g.liquidityWithdrawal}`;

function clamp(n: number, lo: number, hi: number, fallback: number) {
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}

let metaPromise: Promise<Meta> | null = null;

/** Engine constants, limits, sources and examples from the API; fetched once per page load. */
export function useMeta() {
  return useAsync("meta", () => {
    if (!metaPromise) {
      metaPromise = api.meta();
      metaPromise.catch(() => {
        metaPromise = null;
      });
    }
    return metaPromise;
  });
}

// ---------- recent analyses (this browser only) ----------

const Recent = z.object({
  id: z.string(),
  owner: z.string(),
  valueUsd: z.number(),
  modeledCount: z.number(),
  at: z.string(),
});
export type Recent = z.infer<typeof Recent>;
const RECENT_KEY = "keel.recent";
/** Enough to keep a working session's wallets in view without the panel growing without bound. */
const RECENT_MAX = 12;

export function loadRecent(): Recent[] {
  try {
    const parsed = z.array(Recent).safeParse(JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]"));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

function saveRecent(a: Analysis) {
  const entry: Recent = {
    id: a.id,
    owner: a.owner,
    valueUsd: a.portfolio.knownValueUsd,
    modeledCount: a.exposure.coverage.modeledCount,
    at: a.createdAt,
  };
  const next = [entry, ...loadRecent().filter((r) => r.owner !== a.owner)].slice(0, RECENT_MAX);
  localStorage.setItem(RECENT_KEY, JSON.stringify(next));
}

/** Policy limits from the URL (n, t, bps, allow), falling back to wallet-scaled defaults. */
export function policyFrom(q: URLSearchParams, a: Analysis): Policy {
  const base = a.defaultPolicy;
  const num = (k: string, lo: number, hi: number, fallback: number) => {
    const n = Number(q.get(k));
    return q.has(k) && Number.isFinite(n) && n >= lo && n <= hi ? n : fallback;
  };
  const mints = new Set(modeled(a).map((h) => h.mint));
  const allow = q
    .get("allow")
    ?.split(",")
    .filter((m) => mints.has(m));
  return {
    maxNotionalUsd: num("n", 1, 1e12, base.maxNotionalUsd),
    maxTurnoverUsd: num("t", 1, 1e12, base.maxTurnoverUsd),
    maxSlippageBps: Math.round(num("bps", 1, 5_000, base.maxSlippageBps)),
    ...(allow && allow.length > 0 && allow.length < mints.size ? { allowedMints: allow } : {}),
  };
}

export function policyQuery(p: Policy): string {
  const q = new URLSearchParams({
    n: String(p.maxNotionalUsd),
    t: String(p.maxTurnoverUsd),
    bps: String(p.maxSlippageBps),
  });
  if (p.allowedMints) q.set("allow", p.allowedMints.join(","));
  return q.toString();
}
