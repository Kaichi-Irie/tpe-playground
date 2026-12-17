import type { ReactNode } from "react";
import { clamp, densityPriorLabelOffset, mix, trialSubscript, type labLayout } from "./labLayout";
import { overlaps, type PlotBounds } from "./labObservationLayout";
import type { useLabDensityPlot } from "./useLabDensityPlot";

type Props = {
  kind: "good" | "bad";
  laneBase: number;
  layout: ReturnType<typeof labLayout>;
  densityPlot: ReturnType<typeof useLabDensityPlot>;
  ui: number;
  stage: number;
  p: number;
  project: number;
  scoring: number;
  evaluation: number;
  sx: (x: number) => number;
  bandwidth: number;
  focused: number | null;
  fallbackKernelId: number | undefined;
  active: { params: Readonly<Record<string, number>>; logL: number; logG: number } | null;
  onFocus: (id: number | null) => void;
  onActivate: (id: number) => void;
  children: ReactNode;
};

export default function LabDensityLane({
  kind, laneBase, layout, densityPlot, ui, stage, p, project, scoring, evaluation,
  sx, bandwidth, focused, fallbackKernelId, active, onFocus, onActivate, children,
}: Props) {
  const { width: W, height: H, left, right, lane, laneTitleOffset, screenScale } = layout;
  const { densityScale, densityVisibility, weighting, stacking, sumVisibility, priorAddition, stackLift, lanes } = densityPlot;
  const kernelLabels: PlotBounds[] = [];
  const geometry = lanes?.[kind];
  const probe = stage === 7 && active ? {
    x: sx(active.params.x),
    y: -Math.exp(kind === "good" ? active.logL : active.logG) * densityScale,
  } : null;

  function placeLabel(peakX: number, peakY: number, indexLabel: string, labelOpacity: number) {
    let labelX = peakX;
    let labelY = Math.max(18 * ui - laneBase, peakY - 10 * ui);
    if (labelOpacity > 0) {
      // Keep labels close to their peaks, lifting only when two labels overlap.
      const halfWidth = (weighting > 0 ? 16 + 6 * indexLabel.length : 7 + 3 * indexLabel.length) * ui;
      const boundsAt = (x: number, y: number) => ({
        left: x - halfWidth, right: x + halfWidth, top: y - 12 * ui, bottom: y + 2 * ui,
      });
      labelX = Math.max(halfWidth, Math.min(W - halfWidth, peakX));
      let bounds = boundsAt(labelX, labelY);
      while (kernelLabels.some((label) => overlaps(label, bounds))) {
        const raisedY = labelY - 14 * ui;
        if (raisedY < 18 * ui - laneBase) {
          const nearbyX = [labelX - 2 * halfWidth, labelX + 2 * halfWidth].find((x) =>
            x >= halfWidth && x <= W - halfWidth && !kernelLabels.some((label) => overlaps(label, boundsAt(x, labelY))),
          );
          if (nearbyX !== undefined) {
            labelX = nearbyX;
            bounds = boundsAt(labelX, labelY);
          }
          break;
        }
        labelY = raisedY;
        bounds = boundsAt(labelX, labelY);
      }
      kernelLabels.push(bounds);
    }
    return { labelX, labelY };
  }
  return <g data-density-lane={kind} transform={`translate(0, ${laneBase})`}>
    <g className="journey-axis" opacity={(kind === "good" ? project : 1) * (1 - evaluation)} aria-hidden={evaluation === 1 || (kind === "good" && project === 0)}>
      <line data-lane-axis={kind} x1={left} x2={right} y1="0" y2="0" />
      {(kind === "bad" && (stage <= 2 || stage === 8) ? [-5,-4,-3,-2,-1,0,1,2,3,4,5] : [-5,0,5]).map((x) => <g key={x}>
        <line x1={sx(x)} x2={sx(x)} y1="0" y2="4" />
        <text x={sx(x)} y="23" textAnchor="middle">{x}</text>
      </g>)}
      {kind === "bad" && <text className="journey-axis-title" x={W - 4 * screenScale} y={-8 * ui} textAnchor="end">x</text>}
      <text x={left} y={mix(-H * 0.29, (kind === "good" ? lane + laneTitleOffset : laneTitleOffset) - laneBase, scoring)} className={`journey-${kind}`} opacity={project}>{p < 4.5 ? (kind === "good" ? "Good" : "Bad") : kind === "good" ? "ℓ(x)" : "g(x)"}</text>
    </g>
    <g className={`journey-${kind}`} opacity={densityVisibility} aria-hidden={stage < 4 || stage === 8}>
      {geometry?.kernels.map(({ kernel, id, growth, curve, area, peakX, peakY }) => {
        const indexLabel = trialSubscript(id);
        const labelOpacity = stage <= 5 ? growth * (1 - stacking) : 0;
        const { labelX, labelY } = placeLabel(peakX, peakY, indexLabel, labelOpacity);
        const bandwidthX = stage === 4 && id === (focused ?? fallbackKernelId)
          ? sx(Math.min(5, kernel.center.x + bandwidth)) : null;
        return <g key={id} className={stage === 4 ? "journey-kernel-reveal" : undefined}>
          {stackLift !== 0 && <path d={area} fill="currentColor" opacity={stackLift * 0.18} />}
          {(stage === 4 || stage === 5) && <path className="journey-kernel-hit" d={area}
            role="button" tabIndex={0} aria-label={`Play kernel for observation ${id}`}
            style={{ strokeWidth: 20 * screenScale }}
            onMouseEnter={() => onFocus(id)} onMouseLeave={() => onFocus(null)}
            onFocus={() => onFocus(id)} onBlur={() => onFocus(null)}
            onClick={(event) => { event.stopPropagation(); onActivate(id); }}
            onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); onActivate(id); } }} />}
          <path className="kernel" d={curve}
            style={{ opacity: focused === null ? mix(0.8, 0.55, sumVisibility) : focused === id ? 1 : 0.08, strokeWidth: focused === id ? 3 : 1.5 }} />
          <line className="journey-kernel-link" x1={peakX} x2={peakX} y1="0" y2={peakY} opacity={(1 - stackLift) * (focused === null || focused === id ? 0.5 : 0.08)} />
          {bandwidthX !== null && <g className="journey-bandwidth" opacity={growth}>
            <line x1={peakX} x2={bandwidthX} y1={-8 * screenScale} y2={-8 * screenScale} />
            <path d={`M${peakX},${-11 * screenScale}v${6 * screenScale} M${bandwidthX},${-11 * screenScale}v${6 * screenScale}`} />
            <text x={(peakX + bandwidthX) / 2} y={-16 * ui} textAnchor="middle">h</text>
          </g>}
          <text className="journey-kernel-label" x={labelX} y={labelY} textAnchor="middle" opacity={labelOpacity}>
            {weighting > 0 ? `w${indexLabel} ` : ""}k{indexLabel}
          </text>
        </g>;
      })}
      {geometry && <>
        <path d={`${geometry.sum} L${right},0 L${left},0 Z`} className="density-fill" opacity={sumVisibility * 0.1} />
        <path d={geometry.sum} className="density-line" opacity={sumVisibility} />
        {geometry.prior && <g className="journey-prior-addition" opacity={priorAddition}>
          <path d={geometry.prior.band} className="journey-prior-band" />
          <path d={geometry.prior.observed} className="journey-before-prior" />
          <path d={geometry.prior.curve} className="journey-prior-curve" />
          <text x={right - 8} y={densityPriorLabelOffset * ui} textAnchor="end">+ w₀ p₀(x)</text>
        </g>}
      </>}
      {probe && <g className="journey-inspection-probe" opacity={clamp(p - 6)}>
        <line x1={probe.x} x2={probe.x} y1="0" y2={probe.y} className="journey-probe" />
        <circle cx={probe.x} cy={probe.y} r="4" fill="currentColor" />
      </g>}
    </g>
    {children}
  </g>;
}
