import { useMemo, type CSSProperties } from "react";
import { acquisitionPlot, explanationGrid, type buildExplanation, type ExplanationSettings } from "./explanation";
import { clamp, ease, mix, pointStyle, type labLayout } from "./labLayout";
import type { Trial } from "./oneParamTpe";

type Props = {
  data: ReturnType<typeof buildExplanation>;
  settings: Pick<ExplanationSettings, "seed" | "candidates">;
  nextTrial: Trial;
  layout: ReturnType<typeof labLayout>;
  goodBase: number;
  densityScale: number;
  ui: number;
  sx: (x: number) => number;
  sy: (y: number) => number;
  stage: number;
  p: number;
  intro: boolean;
  visibleDrawn: number;
  inspected: number | null;
  acquisitionRevealed: boolean;
  animating: boolean;
  revealNewBest: boolean;
  onActivate: (index: number) => void;
  onInspect: (index: number | null) => void;
};

// The preview rolls the first three candidates individually, then the rest together.
function previewDrawProgress(p: number, index: number, count: number) {
  if (index < 3) return clamp((p - 5.25 - index * 0.18) / 0.18);
  return clamp((p - 5.79 - (index - 3) / Math.max(1, count - 3) * 0.12) / 0.09);
}

export default function LabCandidateLayer({
  data, settings, nextTrial, layout, goodBase, densityScale, ui, sx, sy, stage, p, intro, visibleDrawn,
  inspected, acquisitionRevealed, animating, revealNewBest, onActivate, onInspect,
}: Props) {
  const { width: W, left, right, bottom, lane, laneTitleOffset, curveHeight: ratioScale, screenScale } = layout;
  const sampleBase = bottom;
  const scoreVisibility = clamp(p - 6);
  const evaluation = clamp(p - 7);
  const ratioPlot = useMemo(() => acquisitionPlot(data.logRatios, data.candidates.map((candidate) => candidate.score)), [data]);
  const winnerLast = stage === 8 || (stage === 7 && acquisitionRevealed);
  const orderedCandidates = useMemo(() => {
    const candidates = data.candidates.map((candidate, index) => ({ candidate, index }));
    // Paint the winner on top without changing trial or keyboard identities.
    if (winnerLast) candidates.push(...candidates.splice(data.selectedIndex, 1));
    return candidates;
  }, [data, winnerLast]);
  const ratioPath = useMemo(() => acquisitionRevealed ? ratioPlot.curve.map((value, i) =>
    `${i ? "L" : "M"}${sx(explanationGrid[i]).toFixed(2)},${(sampleBase - value * (ratioScale * scoreVisibility)).toFixed(2)}`,
  ).join(" ") : null, [acquisitionRevealed, ratioPlot, sx, sampleBase, ratioScale, scoreVisibility]);
  return <>
    <g className="journey-score-axis" opacity={clamp((p - 5) / 0.25)} aria-hidden={stage < 6}>
      <line x1={left} x2={right} y1={sampleBase} y2={sampleBase} />
      <g opacity={1 - evaluation}>
        {ratioPath && <path data-ratio-curve="true" d={ratioPath} opacity={scoreVisibility} />}
        {(stage === 6 || acquisitionRevealed) && <text className="journey-acquisition-title" x={left} y={stage === 6 ? sampleBase - 40 : lane * 2 + laneTitleOffset}>{stage === 6 ? `Candidates zⱼ · M = ${settings.candidates}` : ratioPlot.logarithmic ? "Acquisition · log(1 + ℓ/g)" : "Acquisition r(x)"}</text>}
      </g>
      {[-5,-4,-3,-2,-1,0,1,2,3,4,5].map((x) => <g key={x}><line x1={sx(x)} x2={sx(x)} y1={sampleBase} y2={sampleBase + 6} /><text x={sx(x)} y={sampleBase + 23} textAnchor="middle">{x}</text></g>)}
      <text x={W - 4 * screenScale} y={sampleBase - 8 * ui} textAnchor="end">x</text>
    </g>
    <g aria-hidden={stage < 6 || stage === 8} style={{ pointerEvents: stage === 6 || stage === 7 ? "auto" : "none" }}>
      {orderedCandidates.map(({ candidate, index: i }) => {
        if (!intro && i >= visibleDrawn) return null;
        const isWinner = acquisitionRevealed && i === data.selectedIndex;
        const sampled = intro ? previewDrawProgress(p, i, data.candidates.length) : clamp((p - 5) * 4);
        const ratio = ratioPlot.candidates[i];
        const x = sx(candidate.params.x);
        let y = sampleBase;
        if (acquisitionRevealed) y -= ratio * ratioScale * scoreVisibility;
        if (evaluation > 0 && isWinner) {
          const startY = bottom - ratio * ratioScale;
          if (evaluation < 0.2) y = mix(startY, bottom, ease(evaluation / 0.2));
          else y = mix(bottom, sy(nextTrial.y), ease(clamp((evaluation - 0.35) / 0.5)));
        }
        const opacity = sampled * (isWinner ? 1 : (1 - clamp(evaluation / 0.25)));
        const sourceY = goodBase - Math.exp(candidate.logL) * densityScale;
        return <g key={`${settings.seed}-${i}`} data-candidate={i} style={{
          ...pointStyle(x, y, "var(--acquisition)", opacity),
          "--lab-choose-rise": stage === 7 && acquisitionRevealed ? `${sampleBase - y}px` : undefined,
        } as CSSProperties}>
          {stage === 6 && ((sampled > 0 && sampled < 1) || inspected === i || (!intro && i === visibleDrawn - 1)) && <g className="journey-draw-source">
            <circle cx="0" cy={sourceY - y} r="7" />
            <line x1="0" x2="0" y1={sampleBase - y} y2={sourceY - y} />
            <text x="10" y={sourceY - y - 12}>z<tspan dy="0.27em" fontSize="73%">{i + 1}</tspan></text>
          </g>}
          {stage === 7 && !acquisitionRevealed && inspected === i && <text className="journey-candidate-label" x="0" y="-14" textAnchor="middle">z<tspan dy="0.27em" fontSize="73%">{i + 1}</tspan></text>}
          {isWinner && p >= 7 && <g className="journey-winner-halo" aria-hidden="true"><circle r="13" /><path d="M0,-24 L-5,-32 L5,-32 Z" /></g>}
          {isWinner && revealNewBest && <circle className="lab-new-best-ring" r="17" aria-hidden="true" />}
          <circle style={{ "--draw-offset": `${sourceY - sampleBase}px` } as CSSProperties}
            className={`journey-candidate ${!intro && stage === 6 ? "journey-roll-in" : ""} ${isWinner && p >= 7 ? "winner" : ""}`}
            r={isWinner && p >= 7 ? 8 : 5} tabIndex={(stage === 6 || stage === 7) && !animating ? 0 : -1} role="button"
            aria-label={`Candidate z${i + 1} at x ${candidate.params.x.toFixed(1)}${acquisitionRevealed && stage >= 7 ? `, acquisition ${Math.exp(candidate.score).toPrecision(4)}${isWinner ? ", selected" : ""}` : ""}`}
            onClick={() => onActivate(i)} onFocus={() => onInspect(i)} onMouseEnter={() => onInspect(i)}
            onMouseLeave={(event) => { if (document.activeElement !== event.currentTarget) onInspect(null); }}
            onBlur={() => onInspect(null)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                if (!event.repeat) onActivate(i);
              }
            }} />
        </g>;
      })}
    </g>
    {acquisitionRevealed && p >= 7 && <g className="journey-next-input">
      <line x1={sx(nextTrial.x)} x2={sx(nextTrial.x)} y1={bottom} y2={stage === 8 ? sy(nextTrial.y) : bottom - ratioPlot.candidates[data.selectedIndex] * ratioScale} opacity={stage === 8 ? clamp((evaluation - 0.65) / 0.35) : 0.5} />
      {stage === 8 && evaluation > 0.85 && <g opacity={clamp((evaluation - 0.85) / 0.15)}>
        <line x1={sx(nextTrial.x)} x2={mix(sx(nextTrial.x), left, (evaluation - 0.85) / 0.15)} y1={sy(nextTrial.y)} y2={sy(nextTrial.y)} />
        <g className="journey-next-label journey-y-next-label" transform={`translate(${left + 8 * ui}, ${Math.max(40 * ui, sy(nextTrial.y))}) scale(${ui})`}>
          <text x="0" y="-14">y<tspan baselineShift="sub" fontSize="58%">next</tspan> = {nextTrial.y.toFixed(1)}</text>
        </g>
      </g>}
      <circle cx={sx(nextTrial.x)} cy={bottom} r="5" />
      <g className="journey-next-label" transform={`translate(${Math.max(left + 80 * ui, Math.min(right - 80 * ui, sx(nextTrial.x)))}, ${bottom}) scale(${ui})`}>
        <text x="0" y="38" textAnchor="middle">x<tspan baselineShift="sub" fontSize="58%">next</tspan> = {nextTrial.x.toFixed(1)}</text>
      </g>
    </g>}
  </>;
}
