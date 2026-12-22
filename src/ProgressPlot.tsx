import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { formatBest } from "./comparison";
import { progressPath, progressPlotLayout, trialAtFraction, type ProgressCurve, type ProgressValues } from "./progressPlotLayout";
import { useChartTypeScale } from "./usePlotSize";

export type ProgressSeriesRole = "current" | "comparison" | "alternate";
export type ProgressLineStyle = "solid" | "dashed" | "dotted";

export type ProgressSeries = {
  id: string;
  role: ProgressSeriesRole;
  label: string;
  values: ProgressValues;
  colorToken: string;
  colorName: string;
  line: ProgressLineStyle;
  bestValues?: ProgressValues;
  feasibleCounts?: readonly number[];
  onSelect?: () => void;
};

const pointRadius: Record<ProgressSeriesRole, number> = { current: 3, comparison: 4, alternate: 4 };
const seriesStyle = ({ colorToken }: ProgressSeries) => ({ "--series-color": `var(${colorToken})` }) as CSSProperties;

const formatObjective = (value: number | null) => value === null || !Number.isFinite(value) ? "—" : Math.abs(value) >= 1000 ? value.toFixed(1) : formatBest(value);
const formatMetric = (value: number | null | undefined) => value === undefined || (value !== null && !Number.isFinite(value)) ? "—" : value === null ? "∞" : value === 0 ? "0" : value < 0.001 ? value.toExponential(1) : value >= 1000 ? value.toFixed(1) : value.toFixed(3);

/** Draws `series` in legend order, with the first series painted on top. */
export function ProgressPlot({ title, definition, series, onSeek, curve = "step", metricLabel }: {
  title: string;
  definition: string;
  series: readonly ProgressSeries[];
  onSeek?: (trial: number) => void;
  curve?: ProgressCurve;
  metricLabel?: string;
}) {
  const id = useId();
  const chartRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const typeScale = useChartTypeScale(svgRef);
  const pendingFocusId = useRef<string | null>(null);
  const rowButtons = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [hoverFraction, setHoverFraction] = useState<number | null>(null);
  const [pinnedTrial, setPinnedTrial] = useState<number | null>(null);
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
  const { height, plot, centerX, step, trialAxis, trialX, scaleY, yTicks, hasInfeasiblePrefix } = progressPlotLayout({
    runs: series.map(({ values }) => values), width, typeScale,
  });
  if (pinnedTrial !== null && pinnedTrial > step) {
    setPinnedTrial(null);
    setHoverFraction(null);
  }
  const paintOrder = [...series].reverse();
  // After a swap, focus the row of the run that was in the main view, so the same key swaps back.
  const currentId = series.find(({ role }) => role === "current")?.id ?? series[0]?.id;
  useLayoutEffect(() => {
    if (pendingFocusId.current !== null) {
      rowButtons.current.get(pendingFocusId.current)?.focus();
      pendingFocusId.current = null;
    }
  }, [currentId]);
  const activePinned = pinnedTrial !== null && pinnedTrial >= 1 && pinnedTrial <= step ? pinnedTrial : null;
  const hoveredTrial = activePinned === null && hoverFraction !== null ? trialAtFraction(hoverFraction, trialAxis.upper, step) : null;
  const inspectedTrial = activePinned ?? hoveredTrial;
  const displayTrial = inspectedTrial ?? step;
  const seriesTitle = series.length === 0 ? ""
    : series.length === 1 ? series[0].label
    : series.length === 2 && !series.some(({ role }) => role === "alternate")
      ? `${series[0].label} versus ${series[1].label}`
    : series.map(({ label }) => label).join(", ");
  const showBest = series.some((item) => item.bestValues !== undefined);
  const showFeasible = series.some((item) => item.feasibleCounts !== undefined);
  const metricColumnLabel = metricLabel ?? (curve === "line" ? "Avg regret" : "Gap");
  const latestFinite = series.map(({ values }) => displayTrial > 0 ? values[displayTrial - 1] : undefined).filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const bestMetric = displayTrial > 0 && latestFinite.length >= 2 ? Math.min(...latestFinite) : undefined;
  const chartTitle = `${title}: ${seriesTitle}`;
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
  return <section className="progress-panel" aria-label={title}>
    <div className="comparison-values">
      <table className="comparison-scoreboard" aria-label={`${title} values`}>
        <thead><tr><th>Sampler</th>{showBest && <th>Best f(x)</th>}<th>{metricColumnLabel}</th>{showFeasible && <th>Feasible</th>}</tr></thead>
        <tbody>{series.map((item) => {
          const { values, bestValues, feasibleCounts, onSelect } = item;
          const metricVal = displayTrial > 0 ? values[displayTrial - 1] : undefined;
          const bestVal = displayTrial > 0 ? bestValues?.[displayTrial - 1] ?? null : null;
          const feasibleText = feasibleCounts ? displayTrial === 0 ? "0 / 0" : displayTrial <= feasibleCounts.length ? `${feasibleCounts[displayTrial - 1]} / ${displayTrial}` : "—" : undefined;
          const best = bestMetric !== undefined && typeof metricVal === "number" && Number.isFinite(metricVal) && Math.abs(metricVal - bestMetric) <= 1e-12;
          const label = <span className="comparison-series-label" data-line={item.line}><i aria-hidden="true" />{item.label}{item.role === "current" && <span className="comparison-viewing-tag">Viewing</span>}</span>;
          return <tr key={item.id} data-series-id={item.id} data-role={item.role} data-current={item.role === "current" ? "true" : undefined} data-best={best ? "true" : undefined} style={seriesStyle(item)}>
            <th scope="row">{onSelect ? <button type="button" className="comparison-focus-button" aria-describedby={`${id}-switch-hint`} title={`Switch main view to ${item.label}`}
              ref={(el) => { if (el) rowButtons.current.set(item.id, el); else rowButtons.current.delete(item.id); }}
              onClick={() => { pendingFocusId.current = currentId ?? null; onSelect(); }}>{label}<span className="comparison-focus-arrow" aria-hidden="true">⇄</span></button> : label}</th>
            {showBest && <td className="comparison-num">{formatObjective(bestVal)}</td>}
            <td className="comparison-num">{formatMetric(metricVal)}</td>
            {showFeasible && <td className="comparison-num">{feasibleText ?? "—"}</td>}
          </tr>;
        })}</tbody>
      </table>
      {series.some(({ onSelect }) => onSelect) && <span id={`${id}-switch-hint`} className="sr-only">Switch main view to this sampler</span>}
      {inspectedTrial === null ? <div className="comparison-status"><span className="comparison-direction">Lower is better ↓</span></div> : activePinned === null ? <div className="comparison-status is-inspecting"><span>Trial {inspectedTrial} / {step}</span><span className="comparison-status-hint">Click to pin</span></div> : <div className="comparison-status is-pinned"><span>Trial {activePinned} / {step}</span><span className="comparison-status-actions">{onSeek && activePinned < step && <button type="button" className="comparison-rewind" onClick={() => { setPinnedTrial(null); setHoverFraction(null); onSeek(activePinned); }}>Rewind to trial {activePinned}</button>}<button type="button" className="comparison-unpin" aria-label="Clear pinned trial" title="Clear pinned trial" onClick={() => { setPinnedTrial(null); setHoverFraction(null); }}>×</button></span></div>}
    </div>
    <div className="comparison-chart" ref={chartRef}>{step > 0 && <input type="range" className="comparison-scrub sr-only" min={1} max={step} value={inspectedTrial ?? step} aria-label="Inspect trial" aria-valuetext={`Trial ${inspectedTrial ?? step} of ${step}`} onChange={(event) => { setPinnedTrial(Number(event.target.value)); setHoverFraction(null); }} onKeyDown={(event) => { if (event.key === "Escape" && activePinned !== null) { event.preventDefault(); setPinnedTrial(null); setHoverFraction(null); } }} />}<svg ref={svgRef} className={step > 0 ? "is-interactive" : undefined} onPointerMove={(event) => { if (event.pointerType !== "touch" && activePinned === null) setHoverFraction(pointerFraction(event)); }} onPointerLeave={() => setHoverFraction(null)} onClick={(event) => { const fraction = pointerFraction(event); if (fraction === null) return; const trial = trialAtFraction(fraction, trialAxis.upper, step); if (trial === null) return; setPinnedTrial((current) => current === trial ? null : trial); setHoverFraction(null); }} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={chartTitle} aria-describedby={`${id}-description`}>
      <title>{chartTitle}</title>
      <desc id={`${id}-description`}>{definition} Shown through trial {step} on a logarithmic vertical axis. {hasInfeasiblePrefix ? "∞ marks trials before each run found its first feasible point. " : ""}The horizontal axis spans trials 1 to {trialAxis.upper} and adjusts in blocks of 10. {series.map(({ label, line, colorName }) => `${label} is ${line} ${colorName}.`).join(" ")}</desc>
      {yTicks.map(({ value, label }) => <g key={label}>
        <line className="grid" x1={plot.left} x2={plot.right} y1={scaleY(value)} y2={scaleY(value)} />
        <text x={plot.left - 10 * typeScale} y={scaleY(value) + 4 * typeScale} textAnchor="end">{label}</text>
      </g>)}
      {trialAxis.ticks.map((trial) => <text key={trial} x={trialX(trial)} y={height - 30 * typeScale} textAnchor="middle">{trial}</text>)}
      <text x={centerX} y={height - 8 * typeScale} textAnchor="middle" className="axis-title">Evaluations</text>
      {step === 0 ? <text x={centerX} y={(plot.top + plot.bottom) / 2} textAnchor="middle"><tspan x={centerX}>Play or step forward</tspan><tspan x={centerX} dy={18 * typeScale}>to compare progress.</tspan></text> : <>
        <line className="comparison-cursor" x1={trialX(step)} x2={trialX(step)} y1={plot.top} y2={plot.bottom} />
        {paintOrder.map((item) => item.values.length > 0 && <path key={item.id} d={progressPath(item.values, curve, trialX, scaleY)} className="progress-line" data-series-id={item.id} data-role={item.role} data-line={item.line} style={seriesStyle(item)} />)}
        {inspectedTrial !== null && <line className="comparison-inspect-line" x1={trialX(inspectedTrial)} x2={trialX(inspectedTrial)} y1={plot.top} y2={plot.bottom} />}
        {inspectedTrial !== null && paintOrder.map((item) => inspectedTrial <= item.values.length && <circle key={`inspect-${item.id}`} cx={trialX(inspectedTrial)} cy={scaleY(item.values[inspectedTrial - 1])} r={pointRadius[item.role] + 1.5} className="progress-point comparison-inspect-point" data-series-id={item.id} data-role={item.role} style={seriesStyle(item)} />)}
        {paintOrder.map((item) => {
          const value = item.values.at(-1);
          return value === undefined ? null : <circle key={item.id} cx={trialX(item.values.length)} cy={scaleY(value)} r={pointRadius[item.role]} className="progress-point" data-series-id={item.id} data-role={item.role} style={seriesStyle(item)} />;
        })}
      </>}
    </svg></div>
  </section>;
}
