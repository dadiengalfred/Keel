import { useSyncExternalStore } from "react";

/** The site's top-level areas; anything unknown falls back to the landing page. */
export type Route = "landing" | "app" | "login" | "signup";

const PATHS: Record<Route, string> = {
  landing: "/",
  app: "/app",
  login: "/login",
  signup: "/signup",
};

/** Dashboard pages. Pages tied to one analysis or account carry its id in the path. */
export type View =
  | { page: "overview" }
  | { page: "portfolio" | "exposure" | "stress" | "response"; id: string }
  | { page: "paper" }
  | { page: "paperAccount"; id: string }
  | { page: "methodology" }
  | { page: "profile" };

export type PageId = View["page"];

const UUID = "([0-9a-f-]{36})";
const VIEWS: [RegExp, (m: RegExpMatchArray) => View][] = [
  [new RegExp(`^/app/portfolio/${UUID}$`), (m) => ({ page: "portfolio", id: m[1] ?? "" })],
  [new RegExp(`^/app/exposure/${UUID}$`), (m) => ({ page: "exposure", id: m[1] ?? "" })],
  [new RegExp(`^/app/stress/${UUID}$`), (m) => ({ page: "stress", id: m[1] ?? "" })],
  [new RegExp(`^/app/response/${UUID}$`), (m) => ({ page: "response", id: m[1] ?? "" })],
  [new RegExp(`^/app/paper/${UUID}$`), (m) => ({ page: "paperAccount", id: m[1] ?? "" })],
  [/^\/app\/paper$/, () => ({ page: "paper" })],
  [/^\/app\/methodology$/, () => ({ page: "methodology" })],
  [/^\/app\/profile$/, () => ({ page: "profile" })],
];

const clean = () => window.location.pathname.replace(/\/+$/, "") || "/";

function currentRoute(): Route {
  const path = clean();
  if (path === "/app" || path.startsWith("/app/")) return "app";
  const match = (Object.keys(PATHS) as Route[]).find((r) => PATHS[r] === path);
  return match ?? "landing";
}

function currentView(): View {
  const path = clean();
  for (const [re, build] of VIEWS) {
    const m = path.match(re);
    if (m) return build(m);
  }
  return { page: "overview" };
}

let snapshot = { key: "", route: currentRoute(), view: currentView() };
function read() {
  const key = window.location.pathname + window.location.search;
  // useSyncExternalStore needs the same object until the URL actually changes.
  if (key !== snapshot.key) snapshot = { key, route: currentRoute(), view: currentView() };
  return snapshot;
}

const listeners = new Set<() => void>();
window.addEventListener("popstate", () => {
  for (const l of listeners) l();
});
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Moves to any in-app URL (path and query). */
export function go(url: string, options: { replace?: boolean; keepScroll?: boolean } = {}): void {
  if (options.replace) window.history.replaceState(null, "", url);
  else window.history.pushState(null, "", url);
  if (!options.keepScroll) {
    window.scrollTo(0, 0);
    document.getElementById("k-scroll")?.scrollTo(0, 0);
  }
  for (const l of listeners) l();
}

export function navigate(route: Route, options: { replace?: boolean } = {}): void {
  go(PATHS[route], options);
}

/** Updates the address bar only, for a page that switches views itself (sign-in ↔ sign-up). */
export function replaceUrl(route: Route): void {
  window.history.replaceState(null, "", PATHS[route]);
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, read).route;
}

export function useView(): View {
  return useSyncExternalStore(subscribe, read).view;
}

/** The query string, re-read whenever the URL changes. */
export function useQuery(): URLSearchParams {
  const key = useSyncExternalStore(subscribe, read).key;
  return new URLSearchParams(key.includes("?") ? key.slice(key.indexOf("?")) : "");
}

export const hrefOf = (route: Route) => PATHS[route];

/** Dashboard URLs, in one place so pages never hand-build paths. */
export const paths = {
  overview: () => "/app",
  portfolio: (id: string) => `/app/portfolio/${id}`,
  exposure: (id: string) => `/app/exposure/${id}`,
  stress: (id: string, q = "") => `/app/stress/${id}${q ? `?${q}` : ""}`,
  response: (id: string, q = "") => `/app/response/${id}${q ? `?${q}` : ""}`,
  paper: () => "/app/paper",
  paperAccount: (id: string) => `/app/paper/${id}`,
  methodology: () => "/app/methodology",
  profile: () => "/app/profile",
};

/** Click handler for in-app links that keeps modifier clicks (new tab) working. */
export function linkTo(url: string) {
  return (e: { preventDefault(): void; metaKey: boolean; ctrlKey: boolean; button: number }) => {
    if (e.metaKey || e.ctrlKey || e.button !== 0) return;
    e.preventDefault();
    go(url);
  };
}
