import { pointOptimum, twoParamObjectivePresets, type TwoParamObjectivePreset, type TwoParamOptimum, type TwoParamCoordinate } from "./twoParamObjectives";

type Coordinate = readonly [x1: number, x2: number];
type Constraint = (x1: number, x2: number) => number;
interface ConstraintDefinition {
  label: string;
  description: string;
  /** KaTeX source of the feasible region. */
  formula: string;
  feasibleShare: string;
  constraints: readonly Constraint[];
  boundaries: readonly (readonly Coordinate[])[];
}

const diagonal = (sum: number) => Array.from({ length: 97 }, (_, i): Coordinate => {
  const x1 = sum - 5 + (10 - sum) * i / 96;
  return [x1, sum - x1];
});
const diskBoundary = Array.from({ length: 97 }, (_, i): Coordinate => {
  const angle = 2 * Math.PI * (i % 96) / 96;
  return [3 + 0.7 * Math.cos(angle), 3 + 0.7 * Math.sin(angle)];
});

export const twoParamConstraintPresets = {
  none: { label: "None", description: "The whole search domain is feasible.", formula: "", feasibleShare: "100%", constraints: [], boundaries: [] },
  disk: {
    label: "Small disk", description: "A disk of radius 0.7 centered at (3, 3).",
    formula: String.raw`\sqrt{(x_1-3)^2+(x_2-3)^2}\le 0.7`, feasibleShare: "1.5%",
    constraints: [(x1, x2) => Math.hypot(x1 - 3, x2 - 3) - 0.7], boundaries: [diskBoundary],
  },
  band: {
    label: "Thin band", description: "The space between two parallel lines.",
    formula: String.raw`2.8\le x_1+x_2\le 3.2`, feasibleShare: "2.8%",
    constraints: [(x1, x2) => (x1 + x2 - 3.2) / Math.SQRT2, (x1, x2) => (2.8 - x1 - x2) / Math.SQRT2],
    boundaries: [diagonal(2.8), diagonal(3.2)],
  },
  halfplane: {
    label: "Half-plane", description: "One side of a diagonal line.",
    formula: String.raw`x_1+x_2\ge 3`, feasibleShare: "25%",
    constraints: [(x1, x2) => (3 - x1 - x2) / Math.SQRT2], boundaries: [diagonal(3)],
  },
} satisfies Record<string, ConstraintDefinition>;

export type TwoParamConstraintPreset = keyof typeof twoParamConstraintPresets;

export function getTwoParamConstraint(preset: TwoParamConstraintPreset = "none"): ConstraintDefinition {
  if (!Object.prototype.hasOwnProperty.call(twoParamConstraintPresets, preset)) throw new Error("Unknown two-parameter constraint preset.");
  return twoParamConstraintPresets[preset];
}

export function violation(x1: number, x2: number, preset: TwoParamConstraintPreset): number {
  return getTwoParamConstraint(preset).constraints.reduce((sum, constraint) => sum + Math.max(0, constraint(x1, x2)), 0);
}

// References use feasible-side rounding for floating-point boundary points.
function reference(preset: Exclude<TwoParamConstraintPreset, "none">, objective: TwoParamObjectivePreset, x: number, y: number, exact = false): TwoParamOptimum {
  if (violation(x, y, preset) > 0) {
    if (preset === "disk") { x += (3 - x) * 1e-12; y += (3 - y) * 1e-12; }
    else if (preset === "band" && x + y > 3.2) y -= 1e-13;
    else y += 1e-13;
  }
  return pointOptimum(x, y, twoParamObjectivePresets[objective].evaluate(x, y), exact);
}
function region(x: number, y: number, value: number, outline: readonly TwoParamCoordinate[]): TwoParamOptimum {
  return { ...pointOptimum(x, y, value, true), kind: "region", region: outline };
}
const angle = Math.asin(-0.5 / 0.7);
const cap: TwoParamCoordinate[] = Array.from({ length: 65 }, (_, i) => {
  const a = angle + (-Math.PI - 2 * angle) * i / 64;
  return [3 + 0.7 * Math.cos(a), 3 + 0.7 * Math.sin(a)];
});
function rotatedReference(preset: "band" | "halfplane"): TwoParamOptimum {
  const target = preset === "band" ? 2.8 : 3, t = target + 0.5;
  const z1 = 70 * t / 98.04, z2 = 0.2 * t / 98.04;
  const x = -1.5 + 0.8 * z1 - 0.6 * z2;
  return reference(preset, "rotated", x, target - x, true);
}
export const twoParamConstrainedOptima = {
  disk: {
    multimodal: reference("disk", "multimodal", 2.4252043205401903, 2.600487888951617),
    quadratic: reference("disk", "quadratic", 2.820727571618215, 2.3233454378916094),
    rosenbrock: reference("disk", "rosenbrock", 2.3157284909825426, 3.1475550810611805),
    rastrigin: reference("disk", "rastrigin", 2.9899172775745386, 2.4798244674205776),
    branin: reference("disk", "branin", 3.4622293577301035, 2.4743156642504784),
    rotated: reference("disk", "rotated", 2.468173082438185, 3.4551484700146733),
    narrow: reference("disk", "narrow", 2.360333902880728, 2.715698603246136),
    staircase: region(3, 2.4, 10, cap),
  },
  band: {
    multimodal: reference("band", "multimodal", 3.0648940372420475, -0.12322860717802576),
    quadratic: reference("band", "quadratic", 2.88, -0.08, true),
    rosenbrock: reference("band", "rosenbrock", 1.246223062465434, 1.5537769375345656),
    rastrigin: reference("band", "rastrigin", 2.8499999993788077, 0.3500000006211927),
    branin: reference("band", "branin", 4.980336826112865, -2.180336826112865),
    rotated: rotatedReference("band"),
    narrow: reference("band", "narrow", 2.890105463647769, -0.09010546364776958),
    staircase: region(3.44, -0.56, 4, [[3.3, -0.5], [3.5, -0.7], [3.5, -0.5]]),
  },
  halfplane: {
    multimodal: reference("halfplane", "multimodal", 3.089530940972267, -0.08953094097226688),
    quadratic: reference("halfplane", "quadratic", 3, 0, true),
    rosenbrock: reference("halfplane", "rosenbrock", 1.3025428673923, 1.6974571326077),
    rastrigin: reference("halfplane", "rastrigin", 2.989917277097702, 0.4899172759056096),
    branin: reference("halfplane", "branin", 5, -2, true),
    rotated: rotatedReference("halfplane"),
    narrow: reference("halfplane", "narrow", 2.987968200225402, 0.01203179977459783),
    staircase: region(4.15, -0.85, 5, [[3.5, -0.5], [4.5, -0.5], [4.5, -1.5]]),
  },
} satisfies Record<Exclude<TwoParamConstraintPreset, "none">, Record<TwoParamObjectivePreset, TwoParamOptimum>>;
