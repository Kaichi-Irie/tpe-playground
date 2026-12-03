import { describe, expect, it } from "vitest";
import { bestObservation, createProgressState, optimumProximity, reduceProgress } from "./labMissions";
import type { LabProgressState } from "./labMissions";

const trials = [{ id: 1, x: -1, y: 2 }, { id: 2, x: 2, y: 1.5 }, { id: 3, x: 3, y: 1.5 }];
const initial = createProgressState(trials);
const evaluate = (state: LabProgressState, y: number) =>
  reduceProgress(state, { type: "trialEvaluated", trial: { id: state.round + 4, x: 1, y } });

describe("Lab progress", () => {
  it("takes the minimum observation, retaining the first on ties", () => {
    expect(bestObservation(trials)).toEqual({ x: 2, y: 1.5 });
    expect(initial).toEqual({
      round: 0, bestY: 1.5, bestX: 2, initialBestY: 1.5,
      lastEvaluationDelta: null, isNewBest: false, completedMissions: [], recentMission: null,
    });
    expect(bestObservation([])).toEqual({ x: 0, y: Infinity });
  });

  it("normalizes proximity on the objective axis and clamps to its endpoints", () => {
    expect(optimumProximity(0.8)).toBe(1);
    expect(optimumProximity(1)).toBe(1);
    expect(optimumProximity(4.5)).toBe(0.5);
    expect(optimumProximity(8)).toBe(0);
    expect(optimumProximity(9)).toBe(0);
    expect(optimumProximity(Infinity)).toBe(0);
    expect(optimumProximity(NaN)).toBe(0);
    expect(optimumProximity(3, 2, 6)).toBe(0.75);
    expect(optimumProximity(5, 4, 4)).toBe(0);
  });

  it("tracks signed improvement, round and best coordinates while preserving the baseline", () => {
    const better = evaluate(initial, 1.25);
    expect(better).toMatchObject({ bestX: 1, bestY: 1.25, initialBestY: 1.5, round: 1, isNewBest: true, lastEvaluationDelta: 0.25 });
    const worse = evaluate(better, 1.5);
    expect(worse).toMatchObject({ bestX: 1, bestY: 1.25, round: 2, isNewBest: false, lastEvaluationDelta: -0.25 });
    expect(evaluate(worse, 1.25)).toMatchObject({ bestX: 1, bestY: 1.25, round: 3, isNewBest: false, lastEvaluationDelta: 0 });
    expect(evaluate(initial, 1.5 - 0.5e-6)).toMatchObject({ bestX: 1, bestY: 1.5 - 0.5e-6, isNewBest: false });
    expect(evaluate(initial, 1.5 - 1.5e-6).isNewBest).toBe(true);
    expect(initial.bestY).toBe(1.5);
  });

  it.each(["lessonStarted", "lessonReset"] as const)("rebuilds progress on %s and keeps missions unless restarting", (type) => {
    const state = evaluate(initial, 1.1);
    const event = { type, preset: "quadratic" } as const;
    const replacement = [{ id: 1, x: 3, y: 1.27 }];
    const reset = createProgressState(replacement);
    expect(reduceProgress(state, event, { trials: replacement })).toEqual({ ...reset, completedMissions: ["valleyFinder"] });
    expect(reduceProgress(state, event, { trials: replacement, resetReason: "restart" })).toEqual(reset);
  });

  it("keeps progress on unrelated events", () => {
    expect(reduceProgress(initial, { type: "stageEntered", stage: 7 })).toBe(initial);
    expect(reduceProgress(initial, { type: "candidateSampled", index: 2, x: 1 })).toBe(initial);
  });
});

describe("Lab missions", () => {
  it("unlocks Sharpshooter on a hit and records it once", () => {
    const miss = { type: "candidatePredicted", hit: false, streak: 0 } as const;
    const hit = { ...miss, hit: true, streak: 1 } as const;
    expect(reduceProgress(initial, miss)).toBe(initial);
    const complete = reduceProgress(initial, hit);
    expect(complete.completedMissions).toEqual(["sharpshooter"]);
    expect(complete.recentMission).toBe("sharpshooter");
    expect(reduceProgress(complete, hit)).toBe(complete);
  });

  it("unlocks Valley Finder for an improved best strictly below 1.15 by the third round", () => {
    const atLimit = evaluate(initial, 1.15);
    expect(atLimit.completedMissions).toEqual([]);
    const second = evaluate(atLimit, 1.2);
    expect(evaluate(second, 1.14)).toMatchObject({ round: 3, completedMissions: ["valleyFinder"], recentMission: "valleyFinder" });
    expect(evaluate(evaluate(second, 1.2), 1.14).completedMissions).toEqual([]);
    const alreadyBelow = createProgressState([{ id: 1, x: 0, y: 1.1 }]);
    expect(evaluate(alreadyBelow, 1.12).completedMissions).toEqual([]);
  });

  it("requires both a prior-weight edit and a winning x shift for Prior Explorer", () => {
    const changePrior = { type: "settingsChanged", patch: { priorWeight: 0 } } as const;
    expect(reduceProgress(initial, changePrior, { winnerShifted: false })).toBe(initial);
    expect(reduceProgress(initial, { type: "settingsChanged", patch: { bandwidth: 1 } }, { winnerShifted: true })).toBe(initial);
    expect(reduceProgress(initial, changePrior, { winnerShifted: true })).toMatchObject({
      completedMissions: ["priorExplorer"], recentMission: "priorExplorer",
    });
  });

  it("unlocks Candidate Scout at 20, tracks the latest unlock and leaves existing missions intact", () => {
    const state = reduceProgress(initial, { type: "candidatePredicted", hit: true, streak: 1 });
    const changeCount = (candidates: number) => ({ type: "settingsChanged", patch: { candidates } }) as const;
    expect(reduceProgress(state, changeCount(19))).toBe(state);
    const complete = reduceProgress(state, changeCount(20));
    expect(complete).toMatchObject({
      completedMissions: ["sharpshooter", "candidateScout"], recentMission: "candidateScout",
    });
    expect(reduceProgress(complete, changeCount(40))).toBe(complete);
    expect(state.completedMissions).toEqual(["sharpshooter"]);
  });
});
