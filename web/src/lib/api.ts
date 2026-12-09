import { z } from "zod";
import { navigate } from "./route.ts";
import {
  Analysis,
  ApiError,
  ExecuteResult,
  ExplainResult,
  type Grid,
  Meta,
  PaperAccount,
  PaperDetail,
  PlanReport,
  type Policy,
  Quote,
  Scenarios,
  Showcase,
} from "./schemas.ts";
import { accessToken, Session, setSession } from "./session.ts";

export const API_BASE = import.meta.env.VITE_KEEL_API_BASE ?? "http://127.0.0.1:4100";

export class ApiRequestError extends Error {
  override name = "ApiRequestError";
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function send(path: string, init: RequestInit | undefined, token: string | null) {
  const headers = new Headers(init?.headers);
  if (token) headers.set("authorization", `Bearer ${token}`);
  if (init?.body) headers.set("content-type", "application/json");
  try {
    return await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch {
    throw new ApiRequestError("Keel's API is unreachable. Check your connection and retry.", 0);
  }
}

async function refreshSession(refreshToken: string): Promise<Session | null> {
  const response = await fetch(`${API_BASE}/v1/auth/refresh`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  }).catch(() => null);
  // A network blip is not a sign-out: keep the session and let the next request retry.
  if (!response || response.status >= 500) throw new ApiRequestError("API unreachable", 0);
  if (!response.ok) return null;
  const parsed = Session.safeParse(await response.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}

async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  let response = await send(path, init, await accessToken(refreshSession));
  if (response.status === 401 && init?.headers !== undefined) {
    const token = await accessToken(refreshSession, true);
    response = token ? await send(path, init, token) : response;
    if (response.status === 401) setSession(null);
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = ApiError.safeParse(body);
    throw new ApiRequestError(
      parsed.success ? parsed.data.error.message : `Request failed (${response.status})`,
      response.status,
    );
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    console.error("Unexpected API response", path, parsed.error);
    throw new ApiRequestError("The API returned data this page does not understand.", 0);
  }
  return parsed.data;
}

const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });
/** Marks a call that needs the signed-in user, so a 401 triggers one refresh and retry. */
const authed = (init: RequestInit = {}): RequestInit => ({ ...init, headers: {} });

export const api = {
  signIn: async (email: string, password: string) =>
    setSession(await request("/v1/auth/login", Session, post({ email, password }))),
  signUp: async (email: string, password: string) =>
    setSession(await request("/v1/auth/signup", Session, post({ email, password }))),
  changePassword: (currentPassword: string, newPassword: string) =>
    request(
      "/v1/auth/password",
      z.object({ ok: z.literal(true) }),
      authed(post({ currentPassword, newPassword })),
    ),
  signOut: () => {
    setSession(null);
    navigate("landing", { replace: true });
  },

  health: () => request("/health", z.object({ ok: z.literal(true) })),
  meta: () => request("/v1/meta", Meta),
  showcase: () => request("/v1/showcase", Showcase),
  analyze: (owner: string, fresh = false) =>
    request("/v1/analyses", Analysis, post({ owner, fresh })),
  analysis: (id: string) => request(`/v1/analyses/${id}`, Analysis),
  scenarios: (id: string, grid: Grid) =>
    request(`/v1/analyses/${id}/scenarios`, Scenarios, post({ grid })),
  plans: (id: string, grid: Grid, policy: Policy) =>
    request(`/v1/analyses/${id}/plans`, PlanReport, post({ grid, policy })),
  explain: (id: string, view: "stress" | "response", grid: Grid, policy?: Policy) =>
    request(
      `/v1/analyses/${id}/explain`,
      ExplainResult,
      authed(post({ view, grid, ...(policy && { policy }) })),
    ),
  quote: (inputMint: string, amountRaw: string, slippageBps: number) =>
    request(
      `/v1/quote?${new URLSearchParams({ inputMint, amountRaw, slippageBps: String(slippageBps) })}`,
      Quote,
    ),

  paperAccounts: () => request("/v1/paper/accounts", z.array(PaperAccount), authed()),
  paperAccount: (id: string) => request(`/v1/paper/accounts/${id}`, PaperDetail, authed()),
  createPaperAccount: (analysisId: string) =>
    request("/v1/paper/accounts", PaperAccount, authed(post({ analysisId }))),
  execute: (
    accountId: string,
    body: { candidateId: string; grid: Grid; policy: Policy; idempotencyKey: string },
  ) => request(`/v1/paper/accounts/${accountId}/execute`, ExecuteResult, authed(post(body))),
};
