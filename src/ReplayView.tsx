import { useEffect, useMemo, useState } from "react";
import { formatBest } from "./comparison";
import { objectivePresets } from "./objectives";
import { playPageHrefs } from "./shareSearch";
import { getCompareSampler, type SamplerPage } from "./samplers";
import { createTwoParamObjectiveView } from "./twoParamObjectiveView";
import { twoParamObjectivePresets } from "./twoParamProblem";
import { twoParamConstraintPresets } from "./twoParamConstraints";
import { readReplay, type Replay, type ReplayRun } from "./replay";
import "./replay.css";

// Keyed by the navigation visit in App. Parsing never starts a sampler.
export function ReplayPage({ page, params }: { page: SamplerPage; params: URLSearchParams }) {
  const [replay] = useState(() => readReplay(page, params));
  if (!replay) return <section className="workspace error-panel" role="alert">
    <h2>Unable to open replay</h2>
    <p>The link is incomplete or uses an unsupported recording format.</p>
    <a href={playPageHrefs[page]}>Back to Play</a>
  </section>;
  const settings = new URLSearchParams(params);
  settings.delete("replay");
  return <ReplayView replay={replay} settingsHref={`${playPageHrefs[page]}?${settings}`} />;
}

type Point = { x1: number; x2: number };
const screenX = (x: number, width: number) => 40 + (x + 5) * width / 10;

// Use only the known objective to set the axes so scrubbing never reveals future trials.
function plotBackground(replay: Replay) {
  if (replay.page === "play-2d") {
    const objective = objectivePresets[replay.preset as keyof typeof objectivePresets];
    const xs = Array.from({ length: 321 }, (_, i) => i / 32 - 5);
    const ys = xs.map(objective.evaluate);
    const high = Math.ceil(Math.max(...ys) + 0.05);
    const project = (x: number, y: number) => ({ x: screenX(x, 320), y: 220 - y * 200 / high });
    const line = ys.map((y, i) => `${40 + i},${project(xs[i], y).y.toFixed(2)}`).join(" ");
    return { name: objective.label, width: 320, height: 200, low: 0, high, project,
      background: <polyline points={line} fill="none" stroke="var(--objective)" strokeWidth="1.2" /> };
  }

  const preset = replay.preset as keyof typeof twoParamObjectivePresets;
  const { contours, boundaries } = createTwoParamObjectiveView(preset, replay.constraint);
  const project = (x: number, y: number) => ({ x: screenX(x, 240), y: 260 - (y + 5) * 24 });
  const xy = ({ x1, x2 }: Point) => {
    const { x, y } = project(x1, x2);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  };
  const lines = contours.map(({ a, b }) => `M${xy(a)}L${xy(b)}`).join("");
  return { name: twoParamObjectivePresets[preset].label, width: 240, height: 240, low: -5, high: 5, project,
    background: <g fill="none">
      <path d={lines} stroke="var(--objective)" opacity=".28" strokeWidth=".6" />
      {boundaries.map((points, i) => <polyline key={i} points={points.map(xy).join(" ")} stroke="var(--accent)" strokeDasharray="4 2" />)}
    </g> };
}

type RecordedTrial = ReplayRun["trials"][number];
const score = (trial: RecordedTrial) => "y" in trial ? trial.y : trial.value;
const feasible = (trial: RecordedTrial) => !("violation" in trial) || trial.violation === 0;

function ReplaySummary({ run, primary, constrained }: { run: ReplayRun; primary: boolean; constrained: boolean }) {
  const latest = run.trials.at(-1);
  const best = Math.min(...run.trials.filter(feasible).map(score));
  const position = !latest ? "No trial yet" : "x" in latest ? `x = ${formatBest(latest.x)}`
    : `x₁ = ${formatBest(latest.x1)}, x₂ = ${formatBest(latest.x2)}`;
  return <article className="replay-run">
    <h3><span style={{ background: `var(--sampler-${run.id})` }} />{getCompareSampler(run.id).label}
      {primary && <small> Primary</small>}
    </h3>
    <p>{position}</p>
    <p>Trial value · {latest ? formatBest(score(latest)) : "—"}{latest && !feasible(latest) && " · Infeasible"}</p>
    <p>{constrained ? "Best feasible" : "Best so far"} · <strong>{Number.isFinite(best) ? formatBest(best) : "—"}</strong></p>
  </article>;
}

export function ReplayView({ replay, settingsHref }: { replay: Replay; settingsHref: string }) {
  const total = replay.runs[0].trials.length;
  const [step, setStep] = useState(total);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      if (step + 1 >= total) setPlaying(false);
      setStep(Math.min(total, step + 1));
    }, 500);
    return () => window.clearTimeout(timer);
  }, [playing, step, total]);
  const runs = replay.runs.map((run) => ({ ...run, trials: run.trials.slice(0, step) }));
  const plot = useMemo(() => plotBackground(replay), [replay]);
  const { width, height, project } = plot;
  const oneInput = replay.page === "play-2d";
  const constrained = replay.constraint !== "none";
  function togglePlayback() {
    if (step === total) setStep(0);
    setPlaying(!playing);
  }
  return <section className="replay-view" aria-labelledby="replay-title">
    <header className="replay-heading">
      <div>
        <p>Recorded trials</p>
        <h2 id="replay-title">{plot.name}{constrained && ` · ${twoParamConstraintPresets[replay.constraint].label}`}</h2>
      </div>
      <a href={settingsHref}>Start fresh with these settings</a>
    </header>
    <div className="replay-content">
      <div className="replay-chart">
        <svg viewBox={`0 0 ${width + 60} ${height + 60}`} role="img"
          aria-label={oneInput ? "Recorded positions by objective value" : "Recorded positions, top-down"}>
          {plot.background}
          <path d={`M40 20v${height}h${width}`} fill="none" stroke="currentColor" opacity=".5" />
          <text x={40 + width / 2} y={height + 46} textAnchor="middle">{oneInput ? "x" : "x₁"}</text>
          <text x="10" y={20 + height / 2} textAnchor="middle"
            transform={`rotate(-90 10 ${20 + height / 2})`}>{oneInput ? "Objective" : "x₂"}</text>
          <text x="40" y={height + 36} textAnchor="middle">−5</text>
          <text x={40 + width} y={height + 36} textAnchor="middle">5</text>
          <text x="34" y="24" textAnchor="end">{plot.high}</text>
          <text x="34" y={height + 20} textAnchor="end">{plot.low}</text>
          {runs.map((run) => run.trials.map((trial, i) => {
            const p = "x" in trial ? project(trial.x, trial.y) : project(trial.x1, trial.x2);
            const current = i === step - 1;
            const color = `var(--sampler-${run.id})`;
            return <circle key={`${run.id}-${i}`} cx={p.x} cy={p.y} r={current ? 5 : 3}
              fill={feasible(trial) ? color : "var(--surface)"} stroke={feasible(trial) ? "var(--surface)" : color}
              strokeWidth={current ? 1.5 : 1} opacity={current ? 1 : .7}>
              <title>{getCompareSampler(run.id).label} trial {i + 1} · {formatBest(score(trial))}</title>
            </circle>;
          }))}
        </svg>
      </div>
      <div className="replay-runs">
        {runs.map((run, index) => <ReplaySummary key={run.id} run={run} primary={index === 0} constrained={constrained} />)}
      </div>
    </div>
    <div className="replay-controls">
      <button type="button" onClick={togglePlayback}>{playing ? "Pause" : step === total ? "Replay" : "Play"}</button>
      <label htmlFor="replay-timeline">Trial {step} of {total}</label>
      <input id="replay-timeline" type="range" min={0} max={total} value={step} aria-valuetext={`Trial ${step} of ${total}`}
        onChange={(event) => { setPlaying(false); setStep(Number(event.target.value)); }} />
    </div>
  </section>;
}
