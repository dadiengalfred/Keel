import { useMeta } from "../../lib/data.ts";
import Icon from "../ui/Icon.tsx";
import { bareButton, C } from "../ui/Shared.tsx";
import { NAV_GROUPS, type NavId } from "./nav.ts";

interface SidebarProps {
  page: NavId;
  setPage: (page: NavId) => void;
  /** Pages that need an analysis are disabled until a wallet has been analysed. */
  hasAnalysis: boolean;
  slim: boolean;
  setSlim: (slim: boolean) => void;
  isMobile: boolean;
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (open: boolean) => void;
  /** Null while the first health check is in flight. */
  apiUp: boolean | null;
  /** Collapsed by the window width; the manual toggle would do nothing, so it is hidden. */
  lockCompact: boolean;
}

export default function Sidebar({
  page,
  setPage,
  slim,
  setSlim,
  isMobile,
  mobileMenuOpen,
  setMobileMenuOpen,
  hasAnalysis,
  apiUp,
  lockCompact,
}: SidebarProps) {
  const meta = useMeta().data;
  const compact = slim && !isMobile;
  return (
    <>
      {isMobile && mobileMenuOpen && (
        <button
          type="button"
          aria-label="Close menu"
          onClick={() => setMobileMenuOpen(false)}
          style={{
            ...bareButton,
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.55)",
            zIndex: 99,
          }}
        />
      )}
      <aside
        style={{
          width: compact ? 60 : 220,
          transition: "width .2s ease, transform .2s ease",
          flexShrink: 0,
          background: C.side,
          borderRight: `1px solid ${C.border}`,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          position: isMobile ? "fixed" : "relative",
          top: 0,
          bottom: 0,
          left: 0,
          zIndex: 100,
          transform: isMobile && !mobileMenuOpen ? "translateX(-100%)" : "none",
        }}
      >
        <div
          style={{
            height: 56,
            padding: compact ? "0" : "0 16px",
            display: "flex",
            alignItems: "center",
            justifyContent: compact ? "center" : "space-between",
            borderBottom: `1px solid ${C.border}`,
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 26,
                height: 26,
                borderRadius: 7,
                background: C.accent,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 14,
                fontWeight: 600,
                color: "#fff",
              }}
            >
              K
            </div>
            {!compact && <span style={{ fontSize: 15, fontWeight: 600, color: C.text }}>Keel</span>}
          </div>
          {isMobile && (
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setMobileMenuOpen(false)}
              style={{ ...bareButton, color: C.subtle, display: "flex" }}
            >
              <Icon name="close" size={18} />
            </button>
          )}
        </div>

        <nav style={{ flex: 1, padding: "10px 8px", overflowY: "auto" }}>
          {NAV_GROUPS.map((group) => (
            <div key={group.title} style={{ marginBottom: 14 }}>
              {!compact && (
                <div
                  style={{
                    fontSize: 12,
                    color: C.faint,
                    padding: "4px 10px 6px",
                    fontWeight: 500,
                  }}
                >
                  {group.title}
                </div>
              )}
              {group.items.map((n) => {
                const active = page === n.id;
                const disabled = !!n.needsAnalysis && !hasAnalysis;
                return (
                  <button
                    type="button"
                    key={n.id}
                    onClick={() => setPage(n.id)}
                    disabled={disabled}
                    aria-current={active ? "page" : undefined}
                    title={disabled ? "Analyse a wallet first" : compact ? n.label : undefined}
                    style={{
                      ...bareButton,
                      position: "relative",
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      height: 34,
                      padding: compact ? 0 : "0 10px",
                      justifyContent: compact ? "center" : "flex-start",
                      borderRadius: 7,
                      background: active ? C.card2 : "transparent",
                      color: active ? C.text : C.subtle,
                      opacity: disabled ? 0.4 : 1,
                      cursor: disabled ? "not-allowed" : "pointer",
                      marginBottom: 2,
                    }}
                  >
                    <Icon
                      name={n.icon}
                      size={17}
                      style={{ color: active ? C.accent : "currentColor" }}
                    />
                    {!compact && (
                      <span style={{ fontSize: 13, fontWeight: active ? 500 : 400, flex: 1 }}>
                        {n.label}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div
          style={{
            borderTop: `1px solid ${C.border}`,
            padding: compact ? "12px 0" : "12px 16px",
            display: "flex",
            alignItems: "center",
            justifyContent: compact ? "center" : "space-between",
            gap: 8,
          }}
        >
          {!compact && (
            <div style={{ fontSize: 12, color: C.faint, lineHeight: 1.5 }}>
              <span style={{ color: apiUp ? C.green : apiUp === false ? C.red : C.faint }}>●</span>{" "}
              {meta?.network ?? "Connecting…"}
              <br />
              {apiUp === false
                ? "API unreachable"
                : (meta?.sources.map((s) => s.name.split(" ")[0]).join(" · ") ?? "")}
            </div>
          )}
          {!isMobile && !lockCompact && (
            <button
              type="button"
              onClick={() => setSlim(!slim)}
              aria-label={slim ? "Expand sidebar" : "Collapse sidebar"}
              title={slim ? "Expand sidebar" : "Collapse sidebar"}
              style={{ ...bareButton, color: C.faint, display: "flex", padding: 4 }}
            >
              <Icon name={slim ? "expand" : "collapse"} size={16} />
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
