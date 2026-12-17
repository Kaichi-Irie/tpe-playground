import { clamp, pointStyle, trialSubscript, type labLayout } from "./labLayout";
import type { placeObservationLabels, ProjectedObservation } from "./labObservationLayout";
import { labHintElementId } from "./LabHintBubble";
import type { LabStrum } from "./useLabStrum";

// Renders one density lane's observation dots in history order; the page owns lesson and audio decisions.
export default function LabObservations({
  observations, lane, labels, layout, p, stage, focused, guidedTrial, kernelPicking, animating, strum,
  onFocus, onActivate,
}: {
  observations: readonly ProjectedObservation[];
  lane: "good" | "bad";
  labels: ReturnType<typeof placeObservationLabels>;
  layout: Pick<ReturnType<typeof labLayout>, "left" | "bottom" | "screenScale">;
  p: number;
  stage: number;
  focused: number | null;
  guidedTrial: number | undefined;
  kernelPicking: boolean;
  animating: boolean;
  strum: Pick<LabStrum, "enabled" | "ripple" | "begin">;
  onFocus: (id: number | null) => void;
  onActivate: (id: number) => void;
}) {
  const { left, bottom, screenScale } = layout;
  return observations.map(({ trial, good, base, observed, x, y, visibleRadius }) => {
    if (good !== (lane === "good")) return null;
    const color = p < 1 ? "var(--acquisition)" : `color-mix(in srgb, var(--${good ? "good" : "bad"}) ${clamp(p - 1) * 100}%, var(--neutral-point))`;
    const label = labels.get(trial.id);
    const guided = guidedTrial === trial.id;
    const dimmed = !guided && focused !== null && focused !== trial.id;
    const opacity = observed === 0 ? 0 : dimmed ? 0.3 : 1;
    return <g key={trial.id} data-observation={trial.id} aria-hidden={observed === 0}
      style={{ ...pointStyle(x, y - base, color, opacity), pointerEvents: observed === 0 ? "none" : undefined }}>
      <g className="journey-observation-control" data-strummable={strum.enabled || undefined}
        data-guide-target={guided || undefined} aria-describedby={guided ? labHintElementId : undefined}
        tabIndex={observed === 0 ? -1 : 0} role="button" aria-label={`Observation at x ${trial.x.toFixed(1)}${p >= 1 ? `, f(x) ${trial.y.toFixed(1)}` : ""}`}
        onMouseEnter={() => onFocus(trial.id)} onMouseLeave={() => onFocus(null)} onFocus={() => onFocus(trial.id)} onBlur={() => onFocus(null)}
        onPointerDown={strum.enabled ? strum.begin : undefined}
        onClick={(event) => {
          // Pointer-down already plays the dot during a strum. Keep keyboard and assistive clicks.
          if (!animating && (!strum.enabled || event.detail === 0)) onActivate(trial.id);
        }}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onActivate(trial.id); } }}>
        {(kernelPicking || strum.enabled) && <circle className="journey-observation-hit" r={22 * screenScale} />}
        <circle r={visibleRadius} className="journey-observation" />
        <title>{p < 1 ? `x = ${trial.x.toFixed(1)}` : `x = ${trial.x.toFixed(1)}, f(x) = ${trial.y.toFixed(1)}`}</title>
      </g>
      {strum.ripple?.id === trial.id && <circle key={strum.ripple.key} className="journey-strum-ripple"
        r={visibleRadius} pointerEvents="none" aria-hidden="true" />}
      {label && <text className="journey-point-index" x={label.dx} y={label.dy} textAnchor={label.dx < 0 ? "end" : undefined}>{trial.id}</text>}
      {guided && <circle className="journey-guide-ring" r={visibleRadius + 6 * screenScale} aria-hidden="true" />}
      {((p < 1 && observed > 0 && observed < 1) || (stage === 1 && focused === trial.id)) && <g className="journey-query-result">
        <line x1="0" x2="0" y1="0" y2={bottom - y} />
        {observed > 0.65 && <>
          <line x1="0" x2={(left - x) * clamp((observed - 0.65) / 0.25)} y1="0" y2="0" />
          <text x={left - x + 8} y="-12">{`y${trialSubscript(trial.id)} = ${trial.y.toFixed(1)}`}</text>
        </>}
      </g>}
    </g>;
  });
}
