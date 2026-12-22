import { advanceHistory } from "./model/history";
import { getObjective, type ObjectivePreset } from "./objectives";
import { oneParamProblem, trialLimit, type Trial } from "./oneParamProblem";
import { validateRandomSeed } from "./model/numpyRandom";
import { sampleUniformPoint } from "./model/validation";
import type { TwoParamConstraintPreset } from "./twoParamConstraints";
import { createTwoParamTrialEvaluator, twoParamProblemForConstraint, twoParamTrialLimit, type TwoParamObjectivePreset, type TwoParamTrial } from "./twoParamProblem";

export interface OneParamRandomPlayback {
  readonly step: number;
  readonly trials: readonly Trial[];
}

export function emptyOneParamRandomPlayback(): OneParamRandomPlayback {
  return { step: 0, trials: [] };
}

export function proposeOneParamRandom(step: number, seed: number): { readonly x: number } | undefined {
  validateRandomSeed(seed);
  if (!Number.isInteger(step) || step < 0) throw new Error("Trial step must be a non-negative integer.");
  return step >= trialLimit ? undefined : { x: sampleUniformPoint(oneParamProblem, seed, step).x };
}

export function moveOneParamRandomPlayback(state: OneParamRandomPlayback, target: number, seed: number, objectivePreset: ObjectivePreset): OneParamRandomPlayback {
  validateRandomSeed(seed);
  const { evaluate } = getObjective(objectivePreset);
  const { trials } = advanceHistory(state.trials, [], target, trialLimit,
    (past) => proposeOneParamRandom(past.length, seed)!,
    ({ x }, id) => ({ id, x, y: evaluate(x) }));
  return { step: trials.length, trials };
}

export interface TwoParamRandomPlayback {
  readonly trials: readonly TwoParamTrial[];
  readonly proposals: readonly never[];
}

export function emptyTwoParamRandomPlayback(): TwoParamRandomPlayback {
  return { trials: [], proposals: [] };
}

export function proposeTwoParamRandom(step: number, seed: number, constraintPreset: TwoParamConstraintPreset = "none"): { readonly x1: number; readonly x2: number } | null {
  validateRandomSeed(seed);
  if (!Number.isInteger(step) || step < 0) throw new Error("Trial step must be a non-negative integer.");
  if (step >= twoParamTrialLimit) return null;
  const { x1, x2 } = sampleUniformPoint(twoParamProblemForConstraint(constraintPreset), seed, step);
  return { x1, x2 };
}

export function moveTwoParamRandomPlayback(state: TwoParamRandomPlayback, target: number, seed: number, objectivePreset: TwoParamObjectivePreset, constraintPreset: TwoParamConstraintPreset = "none"): TwoParamRandomPlayback {
  validateRandomSeed(seed);
  const evaluate = createTwoParamTrialEvaluator(objectivePreset, constraintPreset);
  const { trials } = advanceHistory(state.trials, [], target, twoParamTrialLimit,
    (past) => proposeTwoParamRandom(past.length, seed, constraintPreset)!, evaluate);
  return { trials, proposals: [] };
}

export function randomOneParamTrials(seed: number, objectivePreset: ObjectivePreset): Trial[] {
  return [...moveOneParamRandomPlayback(emptyOneParamRandomPlayback(), trialLimit, seed, objectivePreset).trials];
}

export function randomTwoParamTrials(seed: number, objectivePreset: TwoParamObjectivePreset, constraintPreset: TwoParamConstraintPreset): TwoParamTrial[] {
  return [...moveTwoParamRandomPlayback(emptyTwoParamRandomPlayback(), twoParamTrialLimit, seed, objectivePreset, constraintPreset).trials];
}
