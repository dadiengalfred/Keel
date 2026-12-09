import type { PageId } from "../../lib/route.ts";
import type { IconName } from "../ui/Icon.tsx";

/** Sidebar entries; a paper account's detail page highlights "Paper trading". */
export type NavId = Exclude<PageId, "paperAccount">;

export interface NavItem {
  id: NavId;
  label: string;
  icon: IconName;
  /** Needs a wallet analysis to show anything. */
  needsAnalysis?: boolean;
}

export const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: "Analyse",
    items: [
      { id: "overview", label: "Overview", icon: "overview" },
      { id: "portfolio", label: "Portfolio", icon: "wallet", needsAnalysis: true },
      { id: "exposure", label: "Exposure", icon: "network", needsAnalysis: true },
      { id: "stress", label: "Stress test", icon: "activity", needsAnalysis: true },
      { id: "response", label: "Response lab", icon: "scale", needsAnalysis: true },
    ],
  },
  {
    title: "Execute",
    items: [{ id: "paper", label: "Paper trading", icon: "ledger" }],
  },
  {
    title: "System",
    items: [{ id: "methodology", label: "Methodology", icon: "book" }],
  },
];

export const NAV: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

export const navIdOf = (page: PageId): NavId => (page === "paperAccount" ? "paper" : page);

/** Title for the top bar; Profile is reached from the account menu, not the sidebar. */
export const pageLabel = (page: PageId) =>
  page === "profile"
    ? "Profile"
    : page === "paperAccount"
      ? "Paper account"
      : (NAV.find((n) => n.id === page)?.label ?? "");
