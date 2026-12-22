import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { formatBest, comparisonAxis, comparisonFloor, comparisonTrialAxis } from "./comparison";
import { getSampler, type SamplerId } from "./samplers";
import { useChartTypeScale } from "./usePlotSize";

type Series = readonly (number | null)[];

export function inspectionInvalidated(active: boolean, wasActive: boolean, pinnedTrial: number | null, step: number): boolean {
  return (!active && wasActive) || (pinnedTrial !== null && pinnedTrial > step);
}

export function trialAtFraction(fraction: number, upper: number, step: number): number | null {
  if (step <= 0 || upper <= 1 || !Number.isFinite(fraction)) return null;
  const clamped = Math.max(0, Math.min(1, fraction));
  const trial = Math.round(1 + clamped * (upper - 1));
  return Math.max(1, Math.min(step, trial));
}

export type ProgressSeries = {
  id: string;
  label: string;
  values: Series;
  colorToken: string;
  colorName: string;
  dashed?: boolean;
  bestValues?: readonly (number | null)[];
  feasibleCounts?: readonly number[];
  onSelect?: () => void;
};

const formatObjective = (value: number | null) => value === null || !Number.isFinite(value) ? "—" : Math.abs(value) >= 1000 ? value.toFixed(1) : formatBest(value);
const formatMetric = (value: number | null | undefined) => value === undefined || (value !== null && !Number.isFinite(value)) ? "—" : value === null ? "∞" : value === 0 ? "0" : value < 0.001 ? value.toExponential(1) : value >= 1000 ? value.toFixed(1) : value.toFixed(3);

export function ProgressPlot({ title, definition, tpe, random, third, currentLabel, currentSampler = "tpe", extraSeries = [], tpeBest, tpeFeasible, randomBest, randomFeasible, onSeek, active = true, curve = "step", metricLabel }: {
  title: string;
  definition: string;
  tpe: Series;
  random?: Series;
  tpeBest?: readonly (number | null)[];
  tpeFeasible?: readonly number[];
  randomBest?: readonly (number | null)[];
  randomFeasible?: readonly number[];
  third?: { label: string; values: Series; bestValues?: readonly (number | null)[]; feasibleCounts?: readonly number[] };
  onSeek?: (trial: number) => void;
  active?: boolean;
  curve?: "step" | "line";
  metricLabel?: string;
  currentLabel: string;
  currentSampler?: SamplerId;
  extraSeries?: readonly ProgressSeries[];
}) {
  const sampler = getSampler(currentSampler);
  const id = useId();
  const chartRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const typeScale = useChartTypeScale(svgRef);
  const pendingFocusIndex = useRef<number | null>(null);
  const rowButtons = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [hoverFraction, setHoverFraction] = useState<number | null>(null);
  const [pinnedTrial, setPinnedTrial] = useState<number | null>(null);
  const [wasActive, setWasActive] = useState(active);
  if (active !== wasActive) {
    setWasActive(active);
  }
  const [width, setWidth] = useState(720);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(chart);
    return () => observer.disconnect();
  }, []);
  const height = Math.max(third || extraSeries.length > 0 ? 236 : 260, Math.min(420, width / 1.8));
  const plot = { left: 62 * typeScale, right: width - 20 * typeScale, top: 24 * typeScale, bottom: height - 52 * typeScale };
  const centerX = (plot.left + plot.right) / 2;
  // Random renders through the separate prop only when it is neither focused nor already compared.
  const randomValues = random !== undefined && currentSampler !== "random" && !extraSeries.some(({ id }) => id === "random") ? random : undefined;
  const step = Math.max(tpe.length, randomValues?.length ?? 0, third?.values.length ?? 0, ...extraSeries.map(({ values }) => values.length));
  if (inspectionInvalidated(active, wasActive, pinnedTrial, step)) {
    setPinnedTrial(null);
    setHoverFraction(null);
  }
  const trialAxis = comparisonTrialAxis(step);
  const trialX = (trial: number) => plot.left + (trial - 1) / (trialAxis.upper - 1) * (plot.right - plot.left);
  const randomSampler = getSampler("random");
  const series: { name: string; label: string; values: Series; radius: number; colorName: string; line: string; style?: CSSProperties; bestValues?: readonly (number | null)[]; feasibleCounts?: readonly number[]; onSelect?: () => void }[] = [
    ...(randomValues !== undefined ? [{ name: "random", label: randomSampler.label, values: randomValues, bestValues: randomBest, feasibleCounts: randomFeasible, radius: 5, colorName: randomSampler.colorName, line: "dashed" }] : []),
    ...[...extraSeries].reverse().map(({ id, label, values, colorName, colorToken, dashed, bestValues, feasibleCounts, onSelect }) => ({
      name: `extra-${id}`, label, values, bestValues, feasibleCounts, onSelect, radius: 4, colorName, line: dashed ? "dashed" : "solid",
      style: { "--series-color": `var(${colorToken})`, "--series-dash": dashed ? "7 5" : "none" } as CSSProperties,
    })),
    // The current run's alternate setting stays next to it in the legend.
    ...(third ? [{ name: "third", ...third, radius: 4, colorName: "purple", line: "dotted" }] : []),
    { name: "tpe", label: currentLabel, values: tpe, bestValues: tpeBest, feasibleCounts: tpeFeasible, radius: 3, colorName: sampler.colorName, line: "solid" },
  ];
  const legend = [...series].reverse();
  useLayoutEffect(() => {
    if (pendingFocusIndex.current !== null) {
      const row = legend[pendingFocusIndex.current];
      if (row) rowButtons.current.get(row.name)?.focus();
      pendingFocusIndex.current = null;
    }
  }, [currentSampler]);
  const activePinned = pinnedTrial !== null && pinnedTrial >= 1 && pinnedTrial <= step ? pinnedTrial : null;
  const hoveredTrial = activePinned === null && hoverFraction !== null ? trialAtFraction(hoverFraction, trialAxis.upper, step) : null;
  const inspectedTrial = activePinned ?? hoveredTrial;
  const displayTrial = inspectedTrial ?? step;
  const seriesTitle = legend.length === 1 ? legend[0].label
    : legend.length === 2 && !third ? `${legend[0].label} versus ${legend[1].label}`
    : legend.map(({ label }) => label).join(", ");
  const showBest = legend.some((item) => item.bestValues !== undefined);
  const showFeasible = legend.some((item) => item.feasibleCounts !== undefined);
  const metricColumnLabel = metricLabel ?? (curve === "line" ? "Avg regret" : "Gap");
  const latestFinite = legend.map(({ values }) => displayTrial > 0 ? values[displayTrial - 1] : undefined).filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const bestMetric = displayTrial > 0 && latestFinite.length >= 2 ? Math.min(...latestFinite) : undefined;
  const chartTitle = `${title}: ${seriesTitle}`;
  const displayedValues = series.flatMap(({ values }) => values);
  const hasInfeasiblePrefix = displayedValues.includes(null);
  const finiteValues = displayedValues.filter((value) => value !== null);
  const smallestPositive = Math.min(...finiteValues.filter((value) => value > 0));
  const lowerExponent = Math.floor(Math.log10(smallestPositive));
  // Reserve a lower decade for zero when there is room above the log floor.
  const floor = Number.isFinite(smallestPositive)
    ? Math.max(comparisonFloor, 10 ** (lowerExponent - Number(finiteValues.includes(0))))
    : comparisonFloor;
  const axis = comparisonAxis(Math.max(floor, ...finiteValues), floor);
  const finiteTop = plot.top + (hasInfeasiblePrefix ? 22 * typeScale : 0);
  const scaleY = (value: number | null) => value === null
    ? plot.top
    : plot.bottom - axis.normalize(value) * (plot.bottom - finiteTop);
  const clipsLowValues = finiteValues.some((value) => value < floor);
  const yTicks = [
    ...(hasInfeasiblePrefix ? [{ value: null, label: "∞" }] : []),
    ...(hasInfeasiblePrefix && !finiteValues.length ? [] : axis.ticks.map((value, index) => ({
      value,
      label: `${index === 0 && clipsLowValues ? "≤ " : ""}${value.toExponential(0)}`,
    }))),
  ];
  const staircase = (values: Series) => values.map((value, index) => {
    const x = trialX(index + 1).toFixed(2), y = scaleY(value).toFixed(2);
    return index === 0 ? `M${x},${y}` : `H${x} V${y}`;
  }).join(" ");
  const polyline = (values: Series) => values.map((value, index) => {
    const x = trialX(index + 1).toFixed(2), y = scaleY(value).toFixed(2);
    return `${index === 0 ? "M" : "L"}${x},${y}`;
  }).join(" ");
  const pointerFraction = (event: { clientX: number; clientY: number; currentTarget: SVGSVGElement }): number | null => {
    if (step <= 0) return null;
    const svg = event.currentTarget;
    const matrix = svg.getScreenCTM()?.inverse();
    let x: number, y: number;
    if (matrix) {
      const point = svg.createSVGPoint();
      point.x = event.clientX;
      point.y = event.clientY;
      ({ x, y } = point.matrixTransform(matrix));
    } else {
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      x = (event.clientX - rect.left) * width / rect.width;
      y = (event.clientY - rect.top) * height / rect.height;
    }
    if (x < plot.left - 8 || x > plot.right + 8 || y < plot.top - 8 || y > plot.bottom + 8) return null;
    return Math.max(0, Math.min(1, (x - plot.left) / (plot.right - plot.left)));
  };
  return <section className="progress-panel" data-sampler={sampler.id} style={{ "--comparison-current": `var(${sampler.colorToken})` } as CSSProperties} aria-label={title}>
    <div className={third ? "comparison-values constrained-values" : "comparison-values"}>
      <table className="comparison-scoreboard" aria-label={`${title} values`}>
        <thead><tr><th>Sampler</th>{showBest && <th>Best f(x)</th>}<th>{metricColumnLabel}</th>{showFeasible && <th>Feasible</th>}</tr></thead>
        <tbody>{legend.map(({ name, label, style, line, values, bestValues, feasibleCounts, onSelect }, rowIndex) => {
          const metricVal = displayTrial > 0 ? values[displayTrial - 1] : undefined;
          const bestVal = displayTrial > 0 ? bestValues?.[displayTrial - 1] ?? null : null;
          const feasibleText = feasibleCounts ? displayTrial === 0 ? "0 / 0" : displayTrial <= feasibleCounts.length ? `${feasibleCounts[displayTrial - 1]} / ${displayTrial}` : "—" : undefined;
          const best = bestMetric !== undefined && typeof metricVal === "number" && Number.isFinite(metricVal) && Math.abs(metricVal - bestMetric) <= 1e-12;
          return <tr key={name} data-current={name === "tpe" ? "true" : undefined} data-best={best ? "true" : undefined}>
            <th scope="row">{onSelect ? <button type="button" className="comparison-focus-button" aria-describedby={`${id}-switch-hint`} title={`Switch main view to ${label}`} ref={(el) => { if (el) rowButtons.current.set(name, el); else rowButtons.current.delete(name); }} onClick={() => { pendingFocusIndex.current = rowIndex; onSelect(); }}><span className="comparison-extra" style={style} data-dashed={line === "dashed" ? true : undefined}><i aria-hidden="true" />{label}</span><span className="comparison-focus-arrow" aria-hidden="true">⇄</span></button> : <span className={style ? "comparison-extra" : `comparison-${name}`} style={style} data-dashed={style && line === "dashed" ? true : undefined} data-current={name === "tpe" ? "true" : undefined}><i aria-hidden="true" />{label}{name === "tpe" && <span className="comparison-viewing-tag">Viewing</span>}</span>}</th>
            {showBest && <td className="comparison-num">{formatObjective(bestVal)}</td>}
            <td className="comparison-num">{formatMetric(metricVal)}</td>
            {showFeasible && <td className="comparison-num">{feasibleText ?? "—"}</td>}
          </tr>;
        })}</tbody>
      </table>
      {legend.some(({ onSelect }) => onSelect) && <span id={`${id}-switch-hint`} className="sr-only">Switch main view to this sampler</span>}
      {inspectedTrial === null ? <div className="comparison-status"><span className="comparison-direction">Lower is better ↓</span></div> : activePinned === null ? <div className="comparison-status is-inspecting"><span>Trial {inspectedTrial} / {step}</span><span className="comparison-status-hint">Click to pin</span></div> : <div className="comparison-status is-pinned"><span>Trial {activePinned} / {step}</span><span className="comparison-status-actions">{onSeek && activePinned < step && <button type="button" className="comparison-rewind" onClick={() => { setPinnedTrial(null); setHoverFraction(null); onSeek(activePinned); }}>Rewind to trial {activePinned}</button>}<button type="button" className="comparison-unpin" aria-label="Clear pinned trial" title="Clear pinned trial" onClick={() => { setPinnedTrial(null); setHoverFraction(null); }}>×</button></span></div>}
    </div>
    <div className="comparison-chart" ref={chartRef}>{step > 0 && <input type="range" className="comparison-scrub sr-only" min={1} max={step} value={inspectedTrial ?? step} aria-label="Inspect trial" aria-valuetext={`Trial ${inspectedTrial ?? step} of ${step}`} onChange={(event) => { setPinnedTrial(Number(event.target.value)); setHoverFraction(null); }} onKeyDown={(event) => { if (event.key === "Escape" && activePinned !== null) { event.preventDefault(); setPinnedTrial(null); setHoverFraction(null); } }} />}<svg ref={svgRef} className={step > 0 ? "is-interactive" : undefined} onPointerMove={(event) => { if (event.pointerType !== "touch" && activePinned === null) setHoverFraction(pointerFraction(event)); }} onPointerLeave={() => setHoverFraction(null)} onClick={(event) => { const fraction = pointerFraction(event); if (fraction === null) return; const trial = trialAtFraction(fraction, trialAxis.upper, step); if (trial === null) return; setPinnedTrial((current) => current === trial ? null : trial); setHoverFraction(null); }} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={chartTitle} aria-describedby={`${id}-description`}>
      <title>{chartTitle}</title>
      <desc id={`${id}-description`}>{definition} Shown through trial {step} on a logarithmic vertical axis. {hasInfeasiblePrefix ? "∞ marks trials before each run found its first feasible point. " : ""}The horizontal axis spans trials 1 to {trialAxis.upper} and adjusts in blocks of 10. {legend.map(({ label, line, colorName }) => `${label} is ${line} ${colorName}.`).join(" ")}</desc>
      {yTicks.map(({ value, label }) => <g key={label}>
        <line className="grid" x1={plot.left} x2={plot.right} y1={scaleY(value)} y2={scaleY(value)} />
        <text x={plot.left - 10 * typeScale} y={scaleY(value) + 4 * typeScale} textAnchor="end">{label}</text>
      </g>)}
      {trialAxis.ticks.map((trial) => <text key={trial} x={trialX(trial)} y={height - 30 * typeScale} textAnchor="middle">{trial}</text>)}
      <text x={centerX} y={height - 8 * typeScale} textAnchor="middle" className="axis-title">Evaluations</text>
      {step === 0 ? <text x={centerX} y={(plot.top + plot.bottom) / 2} textAnchor="middle"><tspan x={centerX}>Play or step forward</tspan><tspan x={centerX} dy={18 * typeScale}>to compare progress.</tspan></text> : <>
        <line className="comparison-cursor" x1={trialX(step)} x2={trialX(step)} y1={plot.top} y2={plot.bottom} />
        {series.map(({ name, values, style }) => values.length > 0 && <path key={name} d={curve === "line" ? polyline(values) : staircase(values)} style={style} className={style ? "extra-progress-line" : `${name}-progress-line`} />)}
        {inspectedTrial !== null && <line className="comparison-inspect-line" x1={trialX(inspectedTrial)} x2={trialX(inspectedTrial)} y1={plot.top} y2={plot.bottom} />}
        {inspectedTrial !== null && series.map(({ name, values, radius, style }) => inspectedTrial <= values.length && <circle key={`inspect-${name}`} cx={trialX(inspectedTrial)} cy={scaleY(values[inspectedTrial - 1])} r={radius + 1.5} style={style} className={style ? "extra-progress-point comparison-inspect-point" : `${name}-progress-point comparison-inspect-point`} />)}
        {series.map(({ name, values, radius, style }) => {
          const value = values.at(-1);
          return value === undefined ? null : <circle key={name} cx={trialX(values.length)} cy={scaleY(value)} r={radius} style={style} className={style ? "extra-progress-point" : `${name}-progress-point`} />;
        })}
      </>}
    </svg></div>
  </section>;
}
