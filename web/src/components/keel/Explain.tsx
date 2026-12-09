import { useState } from "react";
import { api } from "../../lib/api.ts";
import type { ExplainResult, Grid, Policy } from "../../lib/schemas.ts";

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; result: ExplainResult }
  | { kind: "error"; message: string };

/**
 * A plain-English reading of the numbers on the page, on request. The API checks every sentence
 * against the facts it cites; this panel shows the citations so the reader can check them too.
 * Key it by the scenario so a new grid starts from a fresh, unexplained state.
 */
export function Explain(props: {
  analysisId: string;
  view: "stress" | "response";
  grid: Grid;
  policy?: Policy;
}) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [hovered, setHovered] = useState<string | null>(null);

  const run = async () => {
    setState({ kind: "loading" });
    try {
      const result = await api.explain(props.analysisId, props.view, props.grid, props.policy);
      setState({ kind: "done", result });
    } catch (e) {
      setState({ kind: "error", message: e instanceof Error ? e.message : "Request failed" });
    }
  };

  const result = state.kind === "done" && state.result.available ? state.result : null;
  const cited = new Set(result ? [result.summary, ...result.points].flatMap((s) => s.facts) : []);

  return (
    <section className="k-panel k-explain" aria-live="polite">
      <div className="k-panel-head">
        <div>
          <h3>
            Explain this result <span className="k-tag ai">AI · fact-checked</span>
          </h3>
          <p>
            {result
              ? result.label
              : "A plain-English reading of the numbers on this page. Every sentence must cite the facts it uses, and anything they don't support is removed."}
          </p>
        </div>
        {state.kind !== "loading" && (
          <button type="button" className={`k-btn sm${result ? "" : " primary"}`} onClick={run}>
            {result ? "Write again" : state.kind === "idle" ? "Explain" : "Try again"}
          </button>
        )}
      </div>

      {state.kind === "loading" && (
        <div className="k-panel-body k-explain-wait">
          <span className="k-spinner" /> Writing and checking against the model's facts…
        </div>
      )}

      {state.kind === "error" && <div className="k-panel-body k-explain-note">{state.message}</div>}
      {state.kind === "done" && !state.result.available && (
        <div className="k-panel-body k-explain-note">
          No explanation shown: {state.result.reason.toLowerCase()}. The numbers above are
          unaffected.
        </div>
      )}

      {result && (
        <div className="k-panel-body k-explain-body">
          <p className="k-explain-summary">
            {result.summary.text} <Cites ids={result.summary.facts} onHover={setHovered} />
          </p>
          <ul>
            {result.points.map((p) => (
              <li key={p.text}>
                {p.text} <Cites ids={p.facts} onHover={setHovered} />
              </li>
            ))}
          </ul>
          <details className="k-explain-facts">
            <summary>
              Facts from the model ({result.facts.length}) · written by {result.model}
              {result.dropped > 0 &&
                ` · ${result.dropped} unsupported sentence${result.dropped === 1 ? "" : "s"} removed`}
            </summary>
            <ol>
              {result.facts.map((f) => (
                <li
                  key={f.id}
                  className={`${cited.has(f.id) ? "cited" : ""}${hovered === f.id ? " hot" : ""}`}
                >
                  <span className="num">{f.id}</span> {f.text}
                </li>
              ))}
            </ol>
          </details>
        </div>
      )}
    </section>
  );
}

function Cites({ ids, onHover }: { ids: string[]; onHover: (id: string | null) => void }) {
  return (
    <span className="k-cites">
      {ids.map((id) => (
        // A button so the fact highlight also works from the keyboard.
        <button
          type="button"
          key={id}
          className="k-cite num"
          title="Highlight this fact in the list below"
          onMouseEnter={() => onHover(id)}
          onMouseLeave={() => onHover(null)}
          onFocus={() => onHover(id)}
          onBlur={() => onHover(null)}
        >
          {id}
        </button>
      ))}
    </span>
  );
}
