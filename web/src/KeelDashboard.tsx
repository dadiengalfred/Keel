import { useCallback, useEffect, useState } from "react";
import { type NavId, navIdOf } from "./components/layout/nav.ts";
import Sidebar from "./components/layout/Sidebar.tsx";
import Topbar from "./components/layout/Topbar.tsx";
import { C, FONT } from "./components/ui/Shared.tsx";
import { api } from "./lib/api.ts";
import {
  lastAnalysisId,
  rememberAnalysis,
  setLastAnalysis,
  useAnalysis,
  useMeta,
} from "./lib/data.ts";
import { go, paths, useQuery, useView } from "./lib/route.ts";
import Methodology from "./pages/Methodology.tsx";
import Overview from "./pages/Overview.tsx";
import { PaperAccountPage, PaperList } from "./pages/Paper.tsx";
import Plans from "./pages/Plans.tsx";
import Portfolio from "./pages/Portfolio.tsx";
import ProfilePage from "./pages/ProfilePage.tsx";
import Risk from "./pages/Risk.tsx";
import "./components/keel/styles.css";

const HEALTH_INTERVAL = 30_000;
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** What an analysis reads, in order. Shown as a list, not a fake progress bar: the API reports no phases. */
export const ANALYSIS_STAGES = [
  "Token accounts and SOL balance (Helius)",
  "Prices for every mint (CoinGecko onchain)",
  "DEX pools, filtered to trusted pairs",
  "Top holders resolved to wallets and programs",
  "Links between holdings and the default stress grid",
];

export default function KeelDashboard() {
  const view = useView();
  const query = useQuery();
  const [slim, setSlim] = useState(false);
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 1100);
  // Below this the sidebar becomes a drawer; between this and isMobile it collapses to icons.
  const [isDrawer, setIsDrawer] = useState(window.innerWidth <= 768);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [apiUp, setApiUp] = useState<boolean | null>(null);
  const [analysing, setAnalysing] = useState<{ owner: string; start: number } | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [analyseError, setAnalyseError] = useState<string | null>(null);

  const analysisId = "id" in view && view.page !== "paperAccount" ? view.id : lastAnalysisId();
  useEffect(() => {
    if ("id" in view && view.page !== "paperAccount") setLastAnalysis(view.id);
  }, [view]);
  const current = useAnalysis(analysisId);
  const meta = useMeta().data;

  useEffect(() => {
    const handleResize = () => {
      const drawer = window.innerWidth <= 768;
      setIsMobile(window.innerWidth <= 1100);
      setIsDrawer(drawer);
      if (!drawer) setMobileMenuOpen(false);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    const check = () =>
      api.health().then(
        () => setApiUp(true),
        () => setApiUp(false),
      );
    void check();
    const t = setInterval(check, HEALTH_INTERVAL);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!analysing) return;
    const t = setInterval(() => setSeconds(Math.floor((Date.now() - analysing.start) / 1000)), 250);
    return () => clearInterval(t);
  }, [analysing]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  const analyse = useCallback(
    async (owner: string, fresh = false) => {
      if (analysing) return;
      if (!BASE58.test(owner)) {
        setAnalyseError(
          "That is not a Solana address. Paste a public wallet address (base58, 32–44 characters).",
        );
        if (view.page !== "overview") go(paths.overview());
        return;
      }
      setAnalyseError(null);
      setSeconds(0);
      setAnalysing({ owner, start: Date.now() });
      try {
        const analysis = await api.analyze(owner, fresh);
        rememberAnalysis(analysis);
        setNotice(`Analysed ${owner.slice(0, 4)}…${owner.slice(-4)}`);
        go(paths.portfolio(analysis.id), { replace: fresh });
      } catch (e) {
        setAnalyseError(e instanceof Error ? e.message : "Analysis failed");
        if (!fresh) go(paths.overview());
      } finally {
        setAnalysing(null);
      }
    },
    [analysing, view.page],
  );

  const setPage = (id: NavId) => {
    setMobileMenuOpen(false);
    // Stress and Response share one scenario grid, so moving between them keeps it.
    const grid = new URLSearchParams(
      [...query].filter(([k]) => k === "origin" || k === "shock" || k === "w"),
    ).toString();
    const a = analysisId;
    if (id === "overview") go(paths.overview());
    else if (id === "paper") go(paths.paper());
    else if (id === "methodology") go(paths.methodology());
    else if (id === "profile") go(paths.profile());
    else if (a && id === "portfolio") go(paths.portfolio(a));
    else if (a && id === "exposure") go(paths.exposure(a));
    else if (a && id === "stress") go(paths.stress(a, grid));
    else if (a && id === "response") go(paths.response(a, grid));
  };

  return (
    <div
      style={{
        display: "flex",
        height: "100vh",
        overflow: "hidden",
        background: C.bg,
        color: C.text,
        fontFamily: FONT,
        fontVariantNumeric: "tabular-nums",
      }}
    >
      <style>{`
        *{box-sizing:border-box;margin:0;padding:0;}
        ::-webkit-scrollbar{width:8px;height:8px}
        ::-webkit-scrollbar-track{background:transparent}
        ::-webkit-scrollbar-thumb{background:${C.border};border-radius:4px}
        @keyframes blink{0%,100%{opacity:1}50%{opacity:0.3}}
        @keyframes fadein{from{opacity:0}to{opacity:1}}
        @keyframes slide{from{transform:translateX(-100%)}to{transform:translateX(250%)}}
        button:not(:disabled):hover{filter:brightness(1.12);}
        tr:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible{outline:2px solid ${C.accent};outline-offset:-2px;}
        a{color:inherit}
      `}</style>

      <Sidebar
        page={navIdOf(view.page)}
        setPage={setPage}
        hasAnalysis={analysisId !== null}
        slim={slim || (isMobile && !isDrawer)}
        setSlim={setSlim}
        isMobile={isDrawer}
        mobileMenuOpen={mobileMenuOpen}
        setMobileMenuOpen={setMobileMenuOpen}
        apiUp={apiUp}
        lockCompact={isMobile && !isDrawer}
      />

      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          position: "relative",
        }}
      >
        <Topbar
          page={view.page}
          wallet={
            view.page === "overview" ||
            view.page === "paper" ||
            view.page === "methodology" ||
            view.page === "profile"
              ? null
              : (current.data?.owner ?? null)
          }
          analysing={analysing ? { owner: analysing.owner, seconds } : null}
          onAnalyse={(owner) => void analyse(owner)}
          onOpenOverview={() => setPage("overview")}
          isMobile={isDrawer}
          setMobileMenuOpen={setMobileMenuOpen}
          notice={notice}
          onOpenProfile={() => go(paths.profile())}
        />

        <div
          id="k-scroll"
          style={{
            flex: 1,
            overflowY: "auto",
            overflowX: "hidden",
            padding: isDrawer ? "16px 12px" : "20px 24px",
          }}
        >
          {apiUp === false && (
            <div
              style={{
                background: `${C.red}14`,
                border: `1px solid ${C.red}44`,
                borderRadius: 8,
                padding: "10px 16px",
                marginBottom: 16,
                fontSize: 13,
                color: C.red,
              }}
            >
              Keel API unreachable. Retrying every 30 seconds.
            </div>
          )}

          {analysing && (
            <div
              style={{
                background: C.card,
                border: `1px solid ${C.border}`,
                borderRadius: 10,
                padding: "12px 16px",
                marginBottom: 16,
                animation: "fadein 0.2s ease",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 12,
                  fontSize: 13,
                  marginBottom: 10,
                  flexWrap: "wrap",
                }}
              >
                <span style={{ color: C.text, fontWeight: 500 }}>
                  Analysing {analysing.owner.slice(0, 6)}…{analysing.owner.slice(-4)}
                </span>
                <span style={{ color: C.subtle }}>
                  {seconds}s · usually 20 to 60 seconds, every holding is read live
                </span>
              </div>
              <div style={{ height: 4, borderRadius: 2, background: C.dimmer, overflow: "hidden" }}>
                <div
                  style={{
                    width: "40%",
                    height: "100%",
                    borderRadius: 2,
                    background: C.accent,
                    animation: "slide 1.4s ease-in-out infinite",
                  }}
                />
              </div>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "4px 16px",
                  marginTop: 10,
                  fontSize: 12,
                  color: C.faint,
                }}
              >
                {ANALYSIS_STAGES.map((s) => (
                  <span key={s}>· {s}</span>
                ))}
              </div>
            </div>
          )}

          {view.page === "overview" && (
            <Overview
              analyse={(owner) => void analyse(owner)}
              analysing={analysing !== null}
              error={analyseError}
              current={current.data}
            />
          )}
          {view.page === "portfolio" && (
            <Portfolio
              key={view.id}
              id={view.id}
              mode="portfolio"
              reread={(o) => void analyse(o, true)}
              rereading={analysing !== null}
            />
          )}
          {view.page === "exposure" && (
            <Portfolio
              key={view.id}
              id={view.id}
              mode="exposure"
              reread={(o) => void analyse(o, true)}
              rereading={analysing !== null}
            />
          )}
          {view.page === "stress" && <Risk key={view.id} id={view.id} />}
          {view.page === "response" && <Plans key={view.id} id={view.id} />}
          {view.page === "paper" && <PaperList />}
          {view.page === "paperAccount" && <PaperAccountPage key={view.id} id={view.id} />}
          {view.page === "methodology" && <Methodology />}
          {view.page === "profile" && <ProfilePage isMobile={isMobile} />}
        </div>

        {/* Outside the scroll area so it stays on screen, like the top bar. */}
        <footer
          style={{
            flexShrink: 0,
            padding: isDrawer ? "8px 12px" : "10px 24px",
            borderTop: `1px solid ${C.border2}`,
            background: C.bg,
            fontSize: 12,
            color: C.faint,
            display: "flex",
            gap: isDrawer ? 4 : 16,
            flexWrap: "wrap",
            justifyContent: "space-between",
          }}
        >
          <span>
            Data provided by{" "}
            <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer">
              CoinGecko
            </a>{" "}
            · On-chain data provided by{" "}
            <a href="https://www.geckoterminal.com" target="_blank" rel="noopener noreferrer">
              GeckoTerminal
            </a>{" "}
            · holders from Helius · quotes from Jupiter
            {(current.data?.model ?? meta?.model) && ` · ${current.data?.model ?? meta?.model}`}
          </span>
          <span>Conditional scenarios, not forecasts or financial advice.</span>
        </footer>
      </div>
    </div>
  );
}
