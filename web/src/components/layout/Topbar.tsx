import { useState } from "react";
import type { PageId } from "../../lib/route.ts";
import Icon from "../ui/Icon.tsx";
import { Button, bareButton, C, MONO, trunc } from "../ui/Shared.tsx";
import AccountMenu from "./AccountMenu.tsx";
import { pageLabel } from "./nav.ts";

interface TopbarProps {
  page: PageId;
  /** Wallet of the analysis being viewed, if any. */
  wallet: string | null;
  analysing: { owner: string; seconds: number } | null;
  onAnalyse: (owner: string) => void;
  /** Phones have no room for the address box; the button opens Overview's instead. */
  onOpenOverview: () => void;
  isMobile: boolean;
  setMobileMenuOpen: (open: boolean) => void;
  notice: string | null;
  onOpenProfile: () => void;
}

export default function Topbar({
  page,
  wallet,
  analysing,
  onAnalyse,
  onOpenOverview,
  isMobile,
  setMobileMenuOpen,
  notice,
  onOpenProfile,
}: TopbarProps) {
  const [address, setAddress] = useState("");
  const submit = () => {
    if (address.trim()) {
      onAnalyse(address.trim());
      setAddress("");
    }
  };

  return (
    <header
      style={{
        height: 56,
        padding: isMobile ? "0 12px" : "0 24px",
        borderBottom: `1px solid ${C.border}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        flexShrink: 0,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
        {isMobile && (
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setMobileMenuOpen(true)}
            style={{ ...bareButton, color: C.muted, display: "flex" }}
          >
            <Icon name="menu" size={20} />
          </button>
        )}
        <h1 style={{ fontSize: 16, fontWeight: 600, color: C.text, whiteSpace: "nowrap" }}>
          {pageLabel(page)}
        </h1>
        {wallet && !isMobile && (
          <span
            title={wallet}
            style={{
              fontFamily: MONO,
              fontSize: 12,
              color: C.subtle,
              border: `1px solid ${C.border}`,
              borderRadius: 6,
              padding: "3px 8px",
              whiteSpace: "nowrap",
            }}
          >
            {trunc(wallet, 6)}
          </span>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
        {notice && !isMobile && (
          <span style={{ fontSize: 13, color: C.subtle, maxWidth: 280 }}>{notice}</span>
        )}

        {!isMobile && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              background: C.card,
              border: `1px solid ${C.border}`,
              borderRadius: 7,
              padding: "0 10px",
              height: 32,
              width: 280,
              color: C.faint,
            }}
          >
            <Icon name="search" size={15} />
            <input
              aria-label="Wallet address to analyse"
              style={{
                background: "none",
                border: "none",
                outline: "none",
                color: C.text,
                fontSize: 13,
                fontFamily: "inherit",
                flex: 1,
                minWidth: 0,
              }}
              placeholder="Paste a Solana wallet address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              disabled={analysing !== null}
              spellCheck={false}
            />
          </form>
        )}

        {!isMobile && (
          <span
            style={{
              display: "flex",
              alignItems: "center",
              gap: 7,
              fontSize: 13,
              color: C.subtle,
              whiteSpace: "nowrap",
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: "50%",
                background: analysing ? C.accent : C.green,
                animation: analysing ? "blink 1.2s infinite" : "none",
              }}
            />
            {analysing ? `Analysing ${trunc(analysing.owner, 4)} · ${analysing.seconds}s` : "Ready"}
          </span>
        )}

        <Button
          primary
          onClick={isMobile ? onOpenOverview : submit}
          disabled={analysing !== null || (!isMobile && !address.trim())}
        >
          <Icon name="play" size={13} />
          {analysing ? "Analysing…" : "Analyse"}
        </Button>
        <AccountMenu onOpenProfile={onOpenProfile} />
      </div>
    </header>
  );
}
