import { createContext, useContext, useEffect, useId, useState } from "react";
import { createShareUrl, type ShareExperiment } from "./shareSearch";
import { createReplayUrl, type ReplayRun } from "./replay";

export const ReplayRunsContext = createContext<readonly ReplayRun[]>([]);

type Props = { experiment: ShareExperiment; seed: number };
type Result = { settingsUrl: string; runs: readonly ReplayRun[]; url: string; copied: boolean; kind: "settings" | "replay" };

export function ShareSearchLink({ experiment, seed }: Props) {
  const runs = useContext(ReplayRunsContext);
  const descriptionId = useId();
  const [saved, setResult] = useState<Result | null>(null);
  const [copying, setCopying] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  const result = saved && saved.settingsUrl === createShareUrl(window.location.href, experiment, seed)
    && (saved.kind === "settings" || saved.runs === runs) ? saved : null;
  useEffect(() => { setUnavailable(false); }, [runs]);
  useEffect(() => {
    if (!result?.copied || result.kind === "replay") return;
    const timeout = window.setTimeout(() => setResult(null), 2000);
    return () => window.clearTimeout(timeout);
  }, [result]);

  async function copy(kind: Result["kind"]) {
    const settingsUrl = createShareUrl(window.location.href, experiment, seed);
    const url = kind === "settings" ? settingsUrl : createReplayUrl(settingsUrl, runs);
    setResult(null);
    setUnavailable(!url);
    if (!url) return;
    setCopying(true);
    try {
      await navigator.clipboard.writeText(url);
      setResult({ settingsUrl, runs, url, copied: true, kind });
    } catch {
      setResult({ settingsUrl, runs, url, copied: false, kind });
    } finally {
      setCopying(false);
    }
  }

  return <section className="share-links" aria-label="Share links" aria-describedby={descriptionId}>
    <p id={descriptionId}>Settings start at trial zero. Replay lets you inspect completed trials and selected comparisons.</p>
    <div className="share-links-actions">
      <button className="share-search-button" type="button" disabled={copying} onClick={() => copy("settings")}>Copy settings</button>
      <button className="share-search-button" type="button" disabled={copying || runs.length === 0} onClick={() => copy("replay")}>Copy replay</button>
    </div>
    <span role="status" className="share-search-status">{unavailable ? "Replay is unavailable for these trials." : result?.copied ? `${result.kind === "settings" ? "Settings" : "Replay"} link copied.` : result ? "Copy the link below." : ""}</span>
    {result?.kind === "replay" && <a href={result.url} target="_blank" rel="noopener noreferrer">View recorded trials in a new tab</a>}
    {result && !result.copied && <input className="share-search-url" aria-label={`${result.kind === "settings" ? "Settings" : "Replay"} link`} type="text" readOnly value={result.url} onFocus={(event) => event.currentTarget.select()} />}
  </section>;
}
