import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from "react";
import { usePlotSize } from "./usePlotSize";
import { getObjective, type ObjectivePreset } from "./objectives";
import { explanationGrid } from "./explanation";
import type { Trial } from "./oneParamTpe";
import LabObjectivePicker from "./LabObjectivePicker";
import "./lab-intro.css";

const command = "python tpe.py";
const tickMs = 36;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

type LabIntroProps = {
  trials: readonly Trial[];
  nextX: number;
  objectivePreset: ObjectivePreset;
  onObjectiveChange?: (preset: ObjectivePreset) => void;
  onExplore: () => void;
};

export default function LabIntro({ onObjectiveChange, ...workbench }: LabIntroProps) {
  return <section className="lab-intro" aria-label="TPE experiment preview">
    <div className="lab-intro-heading">
      <div><h2>Find the x that minimizes y.</h2><p>Try x. Observe y = f(x). Let TPE choose where to try next.</p></div>
      {onObjectiveChange && <LabObjectivePicker value={workbench.objectivePreset} onChange={onObjectiveChange} />}
    </div>
    <LabIntroWorkbench key={workbench.objectivePreset} {...workbench} />
  </section>;
}

function LabIntroWorkbench({ trials, nextX, objectivePreset, onExplore }: Omit<LabIntroProps, "onObjectiveChange">) {
  const exploreRef = useRef<HTMLButtonElement>(null);
  const questionId = useId();
  const skipFocused = useRef(false);
  const logRef = useRef<HTMLDivElement>(null);
  const activeRowRef = useRef<HTMLDivElement>(null);
  const [tick, setTick] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hoveredTrial, setHoveredTrial] = useState<number | null>(null);
  const [focusedTrial, setFocusedTrial] = useState<number | null>(null);
  const [guideX, setGuideX] = useState<number | null>(null);
  const typed = Math.min(command.length, Math.max(0, tick - 5));
  const observed = Math.min(trials.length, Math.max(0, Math.floor((tick - 21) / 6)));
  const doneAt = 21 + trials.length * 6 + 8;
  const ready = tick >= doneAt;
  useEffect(() => {
    if (ready && skipFocused.current) {
      exploreRef.current?.focus({ preventScroll: true });
      skipFocused.current = false;
    }
  }, [ready]);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setTick(doneAt);
      return;
    }
    if (paused || ready) return;
    const timer = window.setInterval(() => setTick((value) => Math.min(value + 1, doneAt)), tickMs);
    return () => window.clearInterval(timer);
  }, [paused, ready, doneAt]);
  const objectiveValues = useMemo(() => explanationGrid.map((x) => getObjective(objectivePreset).evaluate(x)), [objectivePreset]);
  const revealed = trials.slice(0, observed);
  const activeTrial = revealed.find((trial) => trial.id === (hoveredTrial ?? focusedTrial));
  useEffect(() => {
    const log = logRef.current;
    if (!log || activeRowRef.current) return;
    log.scrollTop = log.scrollHeight;
  }, [observed, ready]);
  useEffect(() => {
    const log = logRef.current;
    const row = activeRowRef.current;
    if (!log || !row) return;
    const logBounds = log.getBoundingClientRect();
    const rowBounds = row.getBoundingClientRect();
    if (rowBounds.top < logBounds.top) log.scrollTop += rowBounds.top - logBounds.top;
    else if (rowBounds.bottom > logBounds.bottom) log.scrollTop += rowBounds.bottom - logBounds.bottom;
  }, [activeTrial]);
  const plot = usePlotSize();
  const width = Math.max(240, plot.width), height = Math.max(140, plot.height);
  // Margins and label offsets grow with the fluid chart text size.
  const u = plot.typeScale;
  const left = 30 * u, right = width - 20 * u, top = 26 * u, bottom = height - 28 * u;
  const sx = (x: number) => left + (x + 5) / 10 * (right - left);
  const sy = (y: number) => bottom - y / 8 * (bottom - top - 8);
  const proposalX = sx(nextX);
  const trialPillWidth = 116 * u;
  const trialPillHeight = 22 * u;
  const trialPillX = activeTrial && clamp(sx(activeTrial.x), left + trialPillWidth / 2 + 2, right - trialPillWidth / 2 - 2);
  const trialPillY = activeTrial && clamp(
    sy(activeTrial.y) - 32 * u < top + 2 ? sy(activeTrial.y) + 12 * u : sy(activeTrial.y) - 32 * u,
    top + 2,
    bottom - trialPillHeight - 2,
  );
  const guidePillWidth = 62 * u;
  const guidePillX = guideX === null ? null : clamp(sx(guideX), left + guidePillWidth / 2, right - guidePillWidth / 2);

  function moveGuide(event: PointerEvent<SVGSVGElement>) {
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix || event.pointerType === "touch") return;
    const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    setGuideX(x >= left && x <= right && y >= top && y <= bottom ? (x - left) / (right - left) * 10 - 5 : null);
  }

  function trialInspection(trial: Trial) {
    return {
      tabIndex: 0,
      role: "group",
      "aria-label": `Trial ${trial.id}: x = ${trial.x.toFixed(2)}, y = ${trial.y.toFixed(2)}`,
      "data-active": trial === activeTrial ? "" : undefined,
      onPointerMove: () => setHoveredTrial(trial.id),
      onPointerLeave: () => setHoveredTrial(null),
      onFocus: () => {
        setHoveredTrial(null);
        setFocusedTrial(trial.id);
      },
      onBlur: () => setFocusedTrial(null),
    };
  }

  return (
    <div className="lab-intro-workbench">
      <div className="lab-terminal" role="group" aria-label="Simulated Python terminal">
        <div className="lab-terminal-title"><span>tpe.py · experiment</span><div className="lab-terminal-actions">{!ready && <button className="lab-skip" onFocus={() => { skipFocused.current = true; }} onBlur={() => { skipFocused.current = false; }} onClick={() => setTick(doneAt)}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M3 3l7 5-7 5V3ZM11 3h2v10h-2z" /></svg>Skip</button>}<button onClick={() => setPaused((value) => !value)} disabled={ready}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d={paused ? "M4 2l9 6-9 6V2Z" : "M3 2h4v12H3zM9 2h4v12H9z"} /></svg>{paused ? "Resume" : "Pause"}</button></div></div>
        <div className="lab-command" role="group" aria-label={`Command: ${command}`}><span aria-hidden="true"><span className="lab-prompt">$ </span><span className="lab-executable">{command.slice(0, Math.min(typed, 6))}</span><span className="lab-filename">{command.slice(6, typed)}</span><span className={typed < command.length ? "lab-cursor" : "lab-cursor lab-cursor-rest"}>▍</span></span></div>
        <div ref={logRef} className="lab-log" role="group" aria-label={`${observed} completed observations`}>
          {revealed.map((trial, index) => <div key={trial.id} ref={trial === activeTrial ? activeRowRef : null} {...trialInspection(trial)} className={index === observed - 1 ? "lab-log-current" : undefined}><span aria-hidden="true">trial {String(trial.id).padStart(2, "0")}</span><span aria-hidden="true">x <b className="lab-log-x">{trial.x.toFixed(2)}</b></span><span aria-hidden="true">y <b className="lab-log-y">{trial.y.toFixed(2)}</b></span></div>)}
        </div>
        {ready && <div className="lab-proposal-log"><span className="lab-proposal-source">TPE suggests:</span><span className="lab-proposal-value">observe y at x = {nextX.toFixed(2)}</span></div>}
      </div>
      <div className="lab-intro-plot">
        <div className="lab-plot-caption"><span>Lower y is better ↓</span><span>{observed} observations</span></div>
        <div className="lab-curve-caption">{ready ? "Dashed curve: true y = f(x), revealed for illustration" : "The function is hidden. Each trial reveals one value."}</div>
        <div className="lab-plot-explore">
          <span id={questionId} className="lab-explore-question" aria-live="polite">{ready ? "Why here?" : null}</span>
          <button ref={exploreRef} className="journey-action journey-primary" aria-describedby={ready ? questionId : undefined} onClick={onExplore}>Explore →</button>
        </div>
        <svg ref={plot.ref} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={`Trial plot: ${observed} observations${ready ? `; next proposed x ${nextX.toFixed(2)}, not yet evaluated` : ""}`} onPointerMove={moveGuide} onPointerLeave={() => setGuideX(null)}>
          <g className="lab-axes" aria-hidden="true"><line x1={left} y1={top} x2={left} y2={bottom} /><line x1={left} y1={bottom} x2={right} y2={bottom} />{[-5, 0, 5].map((x) => <text key={x} x={sx(x)} y={height - 7 * u} textAnchor="middle">{x}</text>)}{[0, 4, 8].map((y) => <text key={y} x={20 * u} y={sy(y) + 5 * u} textAnchor="end">{y}</text>)}<text x={width - 9 * u} y={height - 7 * u}>x</text><text x={left + 6 * u} y={top + 4 * u}>y</text></g>
          {ready && <path className="lab-objective-curve" aria-hidden="true" d={objectiveValues.map((y, index) => `${index ? "L" : "M"}${sx(explanationGrid[index])},${sy(y)}`).join(" ")} />}
          {guideX !== null && guidePillX !== null && <g className="lab-plot-guide" aria-hidden="true">
            <line x1={sx(guideX)} x2={sx(guideX)} y1={top} y2={bottom} />
            <g className="lab-plot-readout" transform={`translate(${guidePillX}, ${bottom + 4 * u})`}>
              <rect x={-guidePillWidth / 2} width={guidePillWidth} height={20 * u} rx={4 * u} />
              <text y={10 * u} dominantBaseline="central" textAnchor="middle">x {guideX.toFixed(2)}</text>
            </g>
          </g>}
          {revealed.map((trial, index) => {
            const current = index === observed - 1;
            const x = sx(trial.x), y = sy(trial.y);
            return <g key={trial.id} {...trialInspection(trial)} className={current ? "lab-point lab-point-current" : "lab-point"}>
              <circle className="lab-point-hit" cx={x} cy={y} r={11} aria-hidden="true" />
              <circle className="lab-point-ring" cx={x} cy={y} r={8} aria-hidden="true" />
              <circle className="lab-point-dot" cx={x} cy={y} r={current ? 5 : 3.5} aria-hidden="true" />
              <text x={x} y={y + (current ? 19 : -10) * u} textAnchor="middle" aria-hidden="true">{trial.id}</text>
            </g>;
          })}
          {ready && <g className="lab-next" aria-hidden="true">
            <line x1={proposalX} x2={proposalX} y1={top} y2={bottom} />
            <text x={Math.max(70 * u, Math.min(width - 70 * u, proposalX))} y={top - 9 * u} textAnchor="middle">next x = {nextX.toFixed(2)}</text>
          </g>}
          {activeTrial && trialPillX !== undefined && trialPillY !== undefined && <g className="lab-plot-readout lab-trial-readout" aria-hidden="true" transform={`translate(${trialPillX}, ${trialPillY})`}>
            <rect x={-trialPillWidth / 2} width={trialPillWidth} height={trialPillHeight} rx={4 * u} />
            <text y={trialPillHeight / 2} dominantBaseline="central" textAnchor="middle">({activeTrial.x.toFixed(2)}, {activeTrial.y.toFixed(2)})</text>
          </g>}
        </svg>
      </div>
    </div>
  );
}
