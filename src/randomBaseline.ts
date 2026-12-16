import { getObjective, type ObjectivePreset } from "./objectives";
import { oneParamProblem, trialLimit, type Trial } from "./oneParamProblem";
import { validateRandomSeed } from "./model/numpyRandom";
import { sampleUniformPoint } from "./model/validation";
import type { TwoParamConstraintPreset } from "./twoParamConstraints";
import { createTwoParamTrialEvaluator, twoParamProblemForConstraint, twoParamTrialLimit, type TwoParamObjectivePreset, type TwoParamTrial } from "./twoParamProblem";

export function randomOneParamTrials(seed: number, objectivePreset: ObjectivePreset): Trial[] {
  validateRandomSeed(seed);
  const { evaluate } = getObjective(objectivePreset);
  return Array.from({ length: trialLimit }, (_, i) => {
    const { x } = sampleUniformPoint(oneParamProblem, seed, i);
    return { id: i + 1, x, y: evaluate(x) };
  });
}

export function randomTwoParamTrials(seed: number, objectivePreset: TwoParamObjectivePreset, constraintPreset: TwoParamConstraintPreset): TwoParamTrial[] {
  validateRandomSeed(seed);
  const evaluate = createTwoParamTrialEvaluator(objectivePreset, constraintPreset);
  const problem = twoParamProblemForConstraint(constraintPreset);
  return Array.from({ length: twoParamTrialLimit }, (_, i) => {
    const { x1, x2 } = sampleUniformPoint(problem, seed, i);
    return evaluate({ x1, x2 }, i + 1);
  });
}
