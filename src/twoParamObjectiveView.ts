import { getTwoParamConstraint, violation, type TwoParamConstraintPreset } from "./twoParamConstraints";
import { objectiveContours, type ContourPoint, type ContourSegment } from "./contours";
import type { TwoParamObjectiveDefinition } from "./twoParamObjectives";
import { findTwoParamObjectiveOptimum, getTwoParamObjective, type TwoParamObjectivePreset } from "./twoParamProblem";

export type ObjectiveHeightScale = "linear" | "log";

const sortedAxis = (values: readonly number[]) =>
  [...new Set(values)].filter((value) => value >= -5 && value <= 5).sort((a, b) => a - b);

// Preserve the domain-wide samples and resolve every global minimum locally. Merely
// interpolating the old mesh cannot recover the bottom of a log-scaled bowl.
function refineAxis(axis: readonly number[], targets: readonly number[]): number[] {
  const offsets = [0, 0.0125, 0.025, 0.0375, 0.05, 0.075, 0.1, 0.15, 0.2, 0.3, 0.4, 0.6, 0.8];
  return sortedAxis([...axis, ...targets.flatMap((target) => offsets.flatMap((offset) => [target - offset, target + offset]))]);
}

// Sampling both sides of each breakpoint gives flat plateaus and near-vertical cliffs.
// Under constraints, 0.25-spaced samples keep feasible-region triangle shading accurate.
const stepEpsilon = 1e-6;
const steppedAxis = (breakpoints: readonly number[], constrained: boolean) => sortedAxis([
  -5,
  5,
  ...(constrained ? Array.from({ length: 41 }, (_, i) => -5 + i / 4).filter((value) => !breakpoints.includes(value)) : []),
  ...breakpoints.flatMap((b) => [b - stepEpsilon, b + stepEpsilon]),
]);

type Evaluate = TwoParamObjectiveDefinition["evaluate"];

function rosenbrockGrid(evaluate: Evaluate): ContourPoint[][] {
  // Follow the valley rather than interpolating straight across its narrow
  // bottom. Both scales reuse the same original function samples.
  return Array.from({ length: 81 }, (_, i) => {
    const x1 = -5 + i / 8;
    const valley = Math.min(5, x1 ** 2);
    return Array.from({ length: 33 }, (_, j) => {
      const t = (j - 16) / 16;
      const x2 = valley + (t < 0 ? -5 - valley : 5 - valley) * t ** 2;
      return { x1, x2, objective: evaluate(x1, x2) };
    });
  });
}

export function createTwoParamObjectiveView(preset: TwoParamObjectivePreset, constraintPreset: TwoParamConstraintPreset = "none") {
  const objective: TwoParamObjectiveDefinition = getTwoParamObjective(preset);
  const unconstrainedOptimum = findTwoParamObjectiveOptimum(preset);
  const rosenbrock = objective.displayStyle === "rosenbrock";
  const stepped = objective.displayStyle === "stepped";
  const breakpoints = objective.breakpoints ?? { x1: [], x2: [] };
  const smoothAxis = Array.from({ length: 61 }, (_, i) => -5 + i / 6);
  const axis = (key: "x1" | "x2") => stepped ? steppedAxis(breakpoints[key], constraintPreset !== "none")
    : refineAxis(smoothAxis, unconstrainedOptimum.points.map((point) => point[key]));
  const x2Axis = axis("x2");
  const grid = rosenbrock ? rosenbrockGrid(objective.evaluate)
    : axis("x1").map((x1) => x2Axis.map((x2): ContourPoint => ({ x1, x2, objective: objective.evaluate(x1, x2) })));
  const low = unconstrainedOptimum.value;
  let high = -Infinity;
  for (const row of grid) for (const point of row) high = Math.max(high, point.objective);
  const range = Math.max(1e-12, high - low);
  const softening = rosenbrock ? 0.001 : range / 1000;
  const logRange = Math.log1p(range / softening);
  const normalize = (value: number, scale: ObjectiveHeightScale) => {
    const gap = Math.max(0, value - low);
    return scale === "linear" ? gap / range : Math.log1p(gap / softening) / logRange;
  };
  // Geometric levels reveal the bottom without changing the function or its height.
  // Stepped objectives have one level per plateau above the lowest one.
  const levels = stepped
    ? [...new Set(grid.flat().map((point) => point.objective))].filter((value) => value > low).sort((a, b) => a - b)
    : rosenbrock
    ? [0.0001, 0.0003, 0.001, 0.003, 0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30, 60]
    : [...[0.0001, 0.0003, 0.001].map((fraction) => low + fraction * range),
      ...Array.from({ length: 16 }, (_, i) => low + ((i + 1) / 17) ** 2 * range)];
  const rawContours = stepped ? steppedContours(objective.evaluate, breakpoints)
    : rosenbrock ? rosenbrockContours(levels) : objectiveContours(grid, levels);
  const feasible = constraintPreset === "none" ? undefined : (x1: number, x2: number) => violation(x1, x2, constraintPreset) === 0;
  const contours = rawContours.map((segment) => ({
    ...segment, muted: feasible && !feasible((segment.a.x1 + segment.b.x1) / 2, (segment.a.x2 + segment.b.x2) / 2),
  }));
  const boundaries = getTwoParamConstraint(constraintPreset).boundaries.map((line) => {
    const sampled = line.map(([x1, x2]) => ({ x1, x2, objective: objective.evaluate(x1, x2) }));
    return stepped ? steppedBoundary(sampled, objective.evaluate) : sampled;
  });
  return { grid, optimum: findTwoParamObjectiveOptimum(preset, constraintPreset), low, high, softening, levels, contours, boundaries, feasible, normalize, stepped };
}

// Insert vertical step vertices where a constraint boundary crosses a discontinuous jump.
function steppedBoundary(points: readonly ContourPoint[], evaluate: Evaluate): ContourPoint[] {
  const result: ContourPoint[] = [];
  const subdivide = (a: ContourPoint, b: ContourPoint, depth: number) => {
    if (a.objective === b.objective || depth === 0) {
      result.push(b);
      return;
    }
    const x1 = (a.x1 + b.x1) / 2, x2 = (a.x2 + b.x2) / 2;
    const mid = { x1, x2, objective: evaluate(x1, x2) };
    subdivide(a, mid, depth - 1);
    subdivide(mid, b, depth - 1);
  };
  if (points.length) result.push(points[0]);
  for (let i = 1; i < points.length; i++) subdivide(points[i - 1], points[i], 20);
  return result;
}

// Trace each jump along its breakpoint, at the height of the upper plateau. Short
// pieces let constraint muting follow the feasible boundary.
function steppedContours(evaluate: Evaluate, breakpoints: { readonly x1: readonly number[]; readonly x2: readonly number[] }): ContourSegment[] {
  const segments: ContourSegment[] = [];
  const pieces = 40, side = 1e-4;
  const trace = (breaks: readonly number[], pointAt: (across: number, along: number) => readonly [x1: number, x2: number]) => {
    for (const b of breaks) for (let i = 0; i < pieces; i++) {
      const start = -5 + i * 10 / pieces, end = -5 + (i + 1) * 10 / pieces, middle = (start + end) / 2;
      const before = evaluate(...pointAt(b - side, middle)), after = evaluate(...pointAt(b + side, middle));
      if (before === after) continue;
      const level = Math.max(before, after);
      const point = (along: number): ContourPoint => {
        const [x1, x2] = pointAt(b, along);
        return { x1, x2, objective: level };
      };
      segments.push({ level, a: point(start), b: point(end) });
    }
  };
  trace(breakpoints.x1, (across, along) => [across, along]);
  trace(breakpoints.x2, (across, along) => [along, across]);
  return segments;
}

// Exact level curves: x₂ = x₁² ± sqrt((1000 f − (1 − x₁)²) / 100).
// Sampling these branches avoids losing tiny closed contours to a coarse grid.
function rosenbrockContours(levels: readonly number[]): ContourSegment[] {
  const segments: ContourSegment[] = [];
  for (const level of levels) {
    if (!Number.isFinite(level) || level <= 0) continue;
    const radius = Math.sqrt(1000 * level);
    const low = Math.max(-5, 1 - radius), high = Math.min(5, 1 + radius);
    for (const sign of [-1, 1]) {
      let previous: ContourPoint | null = null;
      for (let i = 0; i <= 160; i++) {
        // Cosine spacing also resolves the ends where the two branches meet.
        const x1 = low + (high - low) * (1 - Math.cos(Math.PI * i / 160)) / 2;
        const x2 = x1 ** 2 + sign * Math.sqrt(Math.max(0, (1000 * level - (1 - x1) ** 2) / 100));
        const point = { x1, x2, objective: level };
        if (x2 >= -5 && x2 <= 5) {
          if (previous) segments.push({ level, a: previous, b: point });
          previous = point;
        } else previous = null;
      }
    }
  }
  return segments;
}
