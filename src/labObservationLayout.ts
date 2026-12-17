import { clamp, ease, mix } from "./labLayout";
import type { buildExplanation } from "./explanation";
import type { Trial } from "./oneParamTpe";

export interface PlotBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export function overlaps(a: PlotBounds, b: PlotBounds) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

interface ObservationFact {
  trial: Trial;
  good: boolean;
  mixtureWeight: number;
}

export function getObservationFacts(
  history: readonly Trial[], group: ReturnType<typeof buildExplanation>["group"],
): ObservationFact[] {
  const kernels = new Map<number, { good: boolean; mixtureWeight: number }>();
  for (const good of [true, false]) {
    for (const kernel of group[good ? "good" : "bad"].kernels) {
      if (kernel.source.kind === "observation") {
        kernels.set(kernel.source.trialId, { good, mixtureWeight: kernel.mixtureWeight });
      }
    }
  }
  return history.map((trial) => {
    const { good, mixtureWeight } = kernels.get(trial.id)!;
    return { trial, good, mixtureWeight };
  });
}

interface ProjectionOptions {
  facts: readonly ObservationFact[];
  goodBase: number;
  badBase: number;
  observationProgress: (index: number) => number;
  sx: (x: number) => number;
  sy: (y: number) => number;
  p: number;
  bottom: number;
  project: number;
  evaluation: number;
  kernelPicking: boolean;
  screenScale: number;
}

export function projectObservations({
  facts, goodBase, badBase, observationProgress, sx, sy, p, bottom, project,
  evaluation, kernelPicking, screenScale,
}: ProjectionOptions) {
  return facts.map(({ trial, good, mixtureWeight }, i) => {
    const base = good ? goodBase : badBase;
    const observed = observationProgress(i);
    const x = sx(trial.x);
    let y = sy(trial.y);
    if (p < 1) y = mix(bottom, y, ease(clamp((observed - 0.15) / 0.5)));
    y = mix(y, base, project);
    const radius = mix(5.5, 3.5 + Math.sqrt(mixtureWeight) * 9, clamp(p - 4) * (1 - evaluation));
    const visibleRadius = kernelPicking ? Math.max(radius, 9 * screenScale) : radius;
    return { trial, good, base, observed, x, y, visibleRadius };
  });
}

export type ProjectedObservation = ReturnType<typeof projectObservations>[number];

export function placeObservationLabels(
  observations: readonly ProjectedObservation[], W: number, H: number, ui: number,
) {
  const visibleObservations = observations.filter(({ observed }) => observed > 0);
  // Use projected SVG positions and screen-scaled text bounds, including across density lanes.
  const occupied: PlotBounds[] = visibleObservations.map(({ x, y, visibleRadius }) => ({
    left: x - visibleRadius, right: x + visibleRadius, top: y - visibleRadius, bottom: y + visibleRadius,
  }));
  return new Map(visibleObservations.map(({ trial, x, y, visibleRadius }) => {
    const width = (7 * String(trial.id).length + 4) * ui;
    const gap = Math.max(10 * ui, visibleRadius + 4 * ui);
    const above = Math.max(9 * ui, visibleRadius + 3 * ui);
    const below = visibleRadius + 12 * ui;
    const positions = [
      [gap, -above], [-gap, -above], [gap, below], [-gap, below],
      [gap, -above - 14 * ui], [-gap, -above - 14 * ui],
      [gap, below + 14 * ui], [-gap, below + 14 * ui],
    ].map(([dx, dy]) => ({
      dx, dy, left: x + dx - (dx < 0 ? width : 0), right: x + dx + (dx > 0 ? width : 0),
      top: y + dy - 11 * ui, bottom: y + dy + 3 * ui,
    }));
    const inPlot = positions.filter((label) => label.left >= 0 && label.right <= W && label.top >= 0 && label.bottom <= H);
    const label = inPlot.find((position) => !occupied.some((bounds) => overlaps(position, bounds))) ?? inPlot[0] ?? positions[0];
    occupied.push(label);
    return [trial.id, label];
  }));
}
