import { describe, expect, it } from "vitest";
import { defaults, runSearch, trialLimit } from "./oneParamTpe";
import { objectivePresets, type ObjectivePreset } from "./objectives";
import { randomOneParamTrials, randomTwoParamTrials } from "./randomBaseline";
import { twoParamConstraintPresets, type TwoParamConstraintPreset } from "./twoParamConstraints";
import { emptyTwoParamPlayback, moveTwoParamPlayback, twoParamObjectivePresets, twoParamTrialLimit, type TwoParamObjectivePreset } from "./twoParamTpe";

describe("random baselines", () => {
  it("matches startup-only one-parameter playback for every objective", () => {
    for (const seed of [0, 42]) {
      for (const objectivePreset of Object.keys(objectivePresets) as ObjectivePreset[]) {
        const reference = runSearch(seed, trialLimit, 0, { ...defaults, startupTrials: trialLimit, objectivePreset });
        expect(randomOneParamTrials(seed, objectivePreset)).toEqual(reference.trials);
      }
    }
  });

  it("matches startup-only two-parameter playback for every objective and constraint", () => {
    for (const seed of [0, 42]) {
      for (const objectivePreset of Object.keys(twoParamObjectivePresets) as TwoParamObjectivePreset[]) {
        for (const constraintPreset of Object.keys(twoParamConstraintPresets) as TwoParamConstraintPreset[]) {
          const playback = moveTwoParamPlayback(emptyTwoParamPlayback(), twoParamTrialLimit, seed, "multivariate", { startupTrials: twoParamTrialLimit, objectivePreset, constraintPreset });
          expect(randomTwoParamTrials(seed, objectivePreset, constraintPreset)).toEqual(playback.trials);
        }
      }
    }
  });

  it("rejects invalid seeds and presets", () => {
    for (const seed of [-1, 1.5, NaN, Infinity, 0x100000000]) {
      expect(() => randomTwoParamTrials(seed, "multimodal", "none")).toThrow("Invalid seed.");
    }
    expect(() => randomTwoParamTrials(0, "invalid" as TwoParamObjectivePreset, "none")).toThrow();
    expect(() => randomTwoParamTrials(0, "multimodal", "invalid" as TwoParamConstraintPreset)).toThrow();
  });
});
