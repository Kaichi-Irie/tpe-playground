import { comparisonAxis, comparisonFloor, comparisonTrialAxis } from "./comparison";

export type ProgressValues = readonly (number | null)[];
export type ProgressCurve = "step" | "line";
export type ProgressYTick = { value: number | null; label: string };
export type ProgressPlotLayout = {
  height: number;
  plot: { left: number; right: number; top: number; bottom: number };
  centerX: number;
  step: number;
  trialAxis: { upper: number; ticks: number[] };
  trialX: (trial: number) => number;
  scaleY: (value: number | null) => number;
  yTicks: ProgressYTick[];
  hasInfeasiblePrefix: boolean;
};

export function trialAtFraction(fraction: number, upper: number, step: number): number | null {
  if (step <= 0 || upper <= 1 || !Number.isFinite(fraction)) return null;
  const clamped = Math.max(0, Math.min(1, fraction));
  const trial = Math.round(1 + clamped * (upper - 1));
  return Math.max(1, Math.min(step, trial));
}

export function progressPlotLayout({ runs, width, typeScale }: {
  runs: readonly ProgressValues[];
  width: number;
  typeScale: number;
}): ProgressPlotLayout {
  const height = Math.max(runs.length > 1 ? 236 : 260, Math.min(420, width / 1.8));
  const plot = { left: 62 * typeScale, right: width - 20 * typeScale, top: 24 * typeScale, bottom: height - 52 * typeScale };
  const centerX = (plot.left + plot.right) / 2;
  const step = Math.max(0, ...runs.map((values) => values.length));
  const trialAxis = comparisonTrialAxis(step);
  const trialX = (trial: number) => plot.left + (trial - 1) / (trialAxis.upper - 1) * (plot.right - plot.left);
  const displayedValues = runs.flat();
  const hasInfeasiblePrefix = displayedValues.includes(null);
  const finiteValues = displayedValues.filter((value): value is number => value !== null);
  const smallestPositive = Math.min(...finiteValues.filter((value) => value > 0));
  const lowerExponent = Math.floor(Math.log10(smallestPositive));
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
  return { height, plot, centerX, step, trialAxis, trialX, scaleY, yTicks, hasInfeasiblePrefix };
}

export function progressPath(values: ProgressValues, curve: ProgressCurve, trialX: (trial: number) => number, scaleY: (value: number | null) => number): string {
  return values.map((value, index) => {
    const x = trialX(index + 1).toFixed(2), y = scaleY(value).toFixed(2);
    if (index === 0) return `M${x},${y}`;
    return curve === "step" ? `H${x} V${y}` : `L${x},${y}`;
  }).join(" ");
}
