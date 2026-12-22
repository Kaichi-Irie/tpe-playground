import type { Observation, Problem } from "./model/types";
import { getTwoParamConstraint, twoParamConstrainedOptima, type TwoParamConstraintPreset } from "./twoParamConstraints";
import { totalViolation } from "./model/tpe/partition";

export interface TwoParamTrial { id: number; x1: number; x2: number; value: number; constraints: number[]; violation: number }
export const twoParamTrialLimit = 200;
export const twoParamDefaultSeed = 42;

import { twoParamObjectivePresets, twoParamUnconstrainedOptima, type TwoParamObjectivePreset, type TwoParamOptimum } from "./twoParamObjectives";
export { twoParamObjectivePresets } from "./twoParamObjectives";
export type { TwoParamObjectivePreset } from "./twoParamObjectives";
export function getTwoParamObjective(preset: TwoParamObjectivePreset = "multimodal") {
  if (!Object.prototype.hasOwnProperty.call(twoParamObjectivePresets, preset)) throw new Error("Unknown two-parameter objective preset.");
  return twoParamObjectivePresets[preset];
}

export function createTwoParamTrialEvaluator(objectivePreset?: TwoParamObjectivePreset, constraintPreset?: TwoParamConstraintPreset) {
  const objective = getTwoParamObjective(objectivePreset);
  const constraint = getTwoParamConstraint(constraintPreset);
  return ({ x1, x2 }: { x1: number; x2: number }, id: number): TwoParamTrial => {
    const constraints = constraint.constraints.map((evaluate) => evaluate(x1, x2));
    return { id, x1, x2, value: objective.evaluate(x1, x2), constraints, violation: totalViolation(constraints) };
  };
}

export function findTwoParamObjectiveOptimum(preset: TwoParamObjectivePreset, constraintPreset: TwoParamConstraintPreset = "none"): TwoParamOptimum {
  getTwoParamObjective(preset);
  return constraintPreset === "none" ? twoParamUnconstrainedOptima[preset] : twoParamConstrainedOptima[constraintPreset][preset];
}

export function findTwoParamObjectiveMinimum(preset: TwoParamObjectivePreset, constraintPreset?: TwoParamConstraintPreset): number {
  return findTwoParamObjectiveOptimum(preset, constraintPreset).value;
}

export const twoParamProblem: Problem = { id: "two-param", parameters: [{ id: "x1", low: -5, high: 5 }, { id: "x2", low: -5, high: 5 }], directions: ["minimize"], constraintCount: 0 };
export function twoParamProblemForConstraint(preset: TwoParamConstraintPreset = "none"): Problem {
  return preset === "none" ? twoParamProblem : { ...twoParamProblem, id: `two-param-${preset}`, constraintCount: getTwoParamConstraint(preset).constraints.length };
}
export const twoParamObservations = (trials: readonly TwoParamTrial[]): Observation[] => trials.map((t) => ({ id: t.id, params: { x1: t.x1, x2: t.x2 }, objectives: [t.value], constraints: t.constraints }));
