import { describe, expect, it } from "vitest";
import { defaults, runSearch, trialLimit } from "./oneParamTpe";
import { objectivePresets, type ObjectivePreset } from "./objectives";
import { emptyOneParamRandomPlayback, moveOneParamRandomPlayback, proposeOneParamRandom, emptyTwoParamRandomPlayback, moveTwoParamRandomPlayback, proposeTwoParamRandom } from "./randomBaseline";
import { twoParamConstraintPresets, type TwoParamConstraintPreset } from "./twoParamConstraints";
import { emptyTwoParamPlayback, moveTwoParamPlayback, twoParamObjectivePresets, twoParamTrialLimit, type TwoParamObjectivePreset } from "./twoParamTpe";

const fullOneParamTrials = (seed: number, preset: Parameters<typeof moveOneParamRandomPlayback>[3]) =>
  moveOneParamRandomPlayback(emptyOneParamRandomPlayback(), trialLimit, seed, preset).trials;
const fullTwoParamTrials = (seed: number, preset: Parameters<typeof moveTwoParamRandomPlayback>[3], constraint: Parameters<typeof moveTwoParamRandomPlayback>[4]) =>
  moveTwoParamRandomPlayback(emptyTwoParamRandomPlayback(), twoParamTrialLimit, seed, preset, constraint).trials;

describe("random baselines", () => {
  it("matches startup-only one-parameter playback for every objective", () => {
    for (const seed of [0, 42]) {
      for (const objectivePreset of Object.keys(objectivePresets) as ObjectivePreset[]) {
        const reference = runSearch(seed, trialLimit, 0, { ...defaults, startupTrials: trialLimit, objectivePreset });
        expect(fullOneParamTrials(seed, objectivePreset)).toEqual(reference.trials);
      }
    }
  });

  it("matches startup-only two-parameter playback for every objective and constraint", () => {
    for (const seed of [0, 42]) {
      for (const objectivePreset of Object.keys(twoParamObjectivePresets) as TwoParamObjectivePreset[]) {
        for (const constraintPreset of Object.keys(twoParamConstraintPresets) as TwoParamConstraintPreset[]) {
          const playback = moveTwoParamPlayback(emptyTwoParamPlayback(), twoParamTrialLimit, seed, "multivariate", { startupTrials: twoParamTrialLimit, objectivePreset, constraintPreset });
          expect(fullTwoParamTrials(seed, objectivePreset, constraintPreset)).toEqual(playback.trials);
        }
      }
    }
  });

  it("rejects invalid seeds and presets", () => {
    for (const seed of [-1, 1.5, NaN, Infinity, 0x100000000]) {
      expect(() => fullTwoParamTrials(seed, "multimodal", "none")).toThrow("Invalid seed.");
    }
    expect(() => fullTwoParamTrials(0, "invalid" as TwoParamObjectivePreset, "none")).toThrow();
    expect(() => fullTwoParamTrials(0, "multimodal", "invalid" as TwoParamConstraintPreset)).toThrow();
  });
});

it("moves random playback through deterministic prefixes and proposes the next point", () => {
  const one = fullOneParamTrials(42, "multimodal");
  let a = emptyOneParamRandomPlayback();
  for (const target of [1, 12, 4, 15]) {
    a = moveOneParamRandomPlayback(a, target, 42, "multimodal");
    expect(a.step).toBe(target);
    expect(a.trials).toEqual(one.slice(0, target));
    expect(proposeOneParamRandom(target, 42)).toEqual({ x: one[target].x });
  }
  expect(proposeOneParamRandom(trialLimit, 42)).toBeUndefined();
  const two = fullTwoParamTrials(42, "multimodal", "disk");
  let b = emptyTwoParamRandomPlayback();
  for (const target of [1, 12, 4, 15]) {
    b = moveTwoParamRandomPlayback(b, target, 42, "multimodal", "disk");
    expect(b.trials).toEqual(two.slice(0, target));
    expect(b.proposals).toEqual([]);
    expect(proposeTwoParamRandom(target, 42, "disk")).toEqual({ x1: two[target].x1, x2: two[target].x2 });
  }
  expect(proposeTwoParamRandom(twoParamTrialLimit, 42)).toBeNull();
  expect(two).toHaveLength(twoParamTrialLimit);
  expect(two).toEqual(fullTwoParamTrials(42, "multimodal", "none").map((trial, i) => ({ ...two[i], x1: trial.x1, x2: trial.x2 })));
});
