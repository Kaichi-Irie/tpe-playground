import { expect, it } from "vitest";
import { buildExplanation, explanationDefaults, fixedExample } from "./explanation";
import {
  createPredictionState, describeSettingDelta, enterPredictionStage, explainPrediction, getCandidateMetrics,
  resetPredictions, skipPrediction, startChoosePrediction, submitPrediction,
} from "./labPrediction";

it("keeps candidate indices while ranking by descending log score", () => {
  const data = buildExplanation(fixedExample, explanationDefaults);
  const metrics = getCandidateMetrics(data);
  const ranked = [...data.candidates].map(({ score }) => score).sort((a, b) => b - a);
  expect(metrics).toEqual(data.candidates.map(({ params, logL, logG, score }, index) => ({
    index, x: params.x, l: Math.exp(logL), g: Math.exp(logG), ratio: Math.exp(score),
    rank: ranked.indexOf(score) + 1, isWinner: index === data.selectedIndex,
  })));
  expect(metrics[data.selectedIndex].rank).toBe(1);
});

it("keeps first-drawn precedence on ties even if linear ratios overflow", () => {
  const [candidate] = buildExplanation(fixedExample, explanationDefaults).candidates;
  const first = { ...candidate, logL: 0, logG: -750, score: 750 };
  const second = { ...first, logG: -760, score: 760 };
  const metrics = getCandidateMetrics({ candidates: [first, second, second], selectedIndex: 1 });
  expect(metrics.map(({ ratio }) => ratio)).toEqual([Infinity, Infinity, Infinity]);
  expect(metrics.map(({ rank, isWinner }) => [rank, isWinner])).toEqual([[3, false], [1, true], [2, false]]);
});

it("creates a fresh prediction and resets the whole record", () => {
  const initial = { phase: "predicting", guessedIndex: null, streak: 0, bestStreak: 0, attempts: 0, hits: 0 };
  expect(createPredictionState()).toEqual(initial);
  expect(resetPredictions()).toEqual(initial);
  expect(resetPredictions()).not.toBe(resetPredictions());
});

it("tracks repeat hits, a miss and a new streak without mutating previous predictions", () => {
  const first = submitPrediction(Object.freeze(createPredictionState()), 2, 2);
  expect(first).toEqual({ phase: "revealed", guessedIndex: 2, streak: 1, bestStreak: 1, attempts: 1, hits: 1 });
  const fresh = startChoosePrediction(Object.freeze(first));
  expect(fresh).toEqual({ ...first, phase: "predicting", guessedIndex: null });
  const second = submitPrediction(fresh, 3, 3);
  expect(second).toEqual({ phase: "revealed", guessedIndex: 3, streak: 2, bestStreak: 2, attempts: 2, hits: 2 });
  const miss = submitPrediction(startChoosePrediction(second), 1, 2);
  expect(miss).toEqual({ phase: "revealed", guessedIndex: 1, streak: 0, bestStreak: 2, attempts: 3, hits: 2 });
  expect(submitPrediction(startChoosePrediction(miss), 0, 0)).toEqual({
    phase: "revealed", guessedIndex: 0, streak: 1, bestStreak: 2, attempts: 4, hits: 3,
  });
  expect(submitPrediction(second, 0, 1)).toBe(second);
  expect(skipPrediction(second)).toBe(second);
});

it("reveals on skip without affecting any prediction statistics", () => {
  const hit = submitPrediction(createPredictionState(), 2, 2);
  const fresh = startChoosePrediction(hit);
  const skipped = skipPrediction(Object.freeze(fresh));
  expect(skipped).toEqual({ ...fresh, phase: "revealed" });
  expect(startChoosePrediction(skipped)).toEqual(fresh);
});

it("commits Evaluate as a skip for the current batch and preserves real verdicts", () => {
  const initial = createPredictionState();
  const direct = enterPredictionStage(initial, false, 8);
  expect(direct).toEqual({ ...initial, phase: "revealed" });
  expect(enterPredictionStage(direct, true, 7)).toBe(direct);
  expect(submitPrediction(direct, 0, 0)).toBe(direct);

  const choose = enterPredictionStage(initial, false, 7);
  const evaluated = enterPredictionStage(choose, true, 8);
  expect(enterPredictionStage(evaluated, true, 7)).toBe(evaluated);
  expect(submitPrediction(evaluated, 0, 0)).toBe(evaluated);

  const hit = submitPrediction(initial, 1, 1);
  expect(enterPredictionStage(hit, true, 8)).toBe(hit);
  const nextBatch = enterPredictionStage(hit, false, 7);
  expect(nextBatch).toEqual({ ...hit, phase: "predicting", guessedIndex: null });
  expect(submitPrediction(nextBatch, 0, 0).attempts).toBe(2);
  expect(enterPredictionStage(hit, false, 8)).toEqual({ ...hit, phase: "revealed", guessedIndex: null });
});

it("explains hits and both ways another candidate can beat a guess", () => {
  const winner = { index: 0, x: 1, l: 0.4, g: 0.1, ratio: 4, rank: 1, isWinner: true };
  const guess = { index: 1, x: 2, l: 0.5, g: 0.25, ratio: 2, rank: 2, isWinner: false };
  expect(explainPrediction(winner, winner)).toContain("Exact hit! Your pick had the highest ℓ/g ratio");
  expect(explainPrediction(guess, winner)).toContain("z2 had high ℓ(x), but g(x) was higher too");
  expect(explainPrediction({ ...guess, l: winner.l }, winner)).toContain("g(x) was higher too");
  expect(explainPrediction({ ...guess, l: 0.3 }, winner)).toBe("Ranked #2 — z1 beat it with a higher ℓ/g ratio and higher ℓ(x).");
});

it("prioritizes Good split changes and reports signed winner shifts at the threshold", () => {
  const prev = { goodCount: 3, totalCount: 10, candidateCount: 8, winner: { x: -0.68, ratio: 1.4 } };
  const next = { ...prev, winner: { x: 1.95, ratio: 2 } };
  expect(describeSettingDelta(prev, next)).toBe("Winner shifted: x = -0.68 → +1.95");
  expect(describeSettingDelta(prev, { ...next, goodCount: 5 })).toBe("Good split: 3 → 5 of 10");
  const zero = { ...prev, winner: { x: 0, ratio: 1.4 } };
  expect(describeSettingDelta(zero, { ...zero, winner: { x: 0.05, ratio: 1.4 } })).toBe("Winner shifted: x = +0.00 → +0.05");
  expect(describeSettingDelta(zero, { ...zero, winner: { x: 0.049, ratio: 1.4 } })).toBeNull();
});

it("reports visible ratio changes and candidate counts when the winner is hidden", () => {
  const prev = { goodCount: 3, totalCount: 10, candidateCount: 8, winner: { x: 1, ratio: 1.4 } };
  expect(describeSettingDelta(prev, prev)).toBeNull();
  expect(describeSettingDelta(prev, { ...prev, winner: { x: 1, ratio: 1.4001 } })).toBeNull();
  expect(describeSettingDelta(prev, { ...prev, winner: { x: 1, ratio: 2 } })).toBe("Winner ℓ/g: 1.40 → 2.00");
  const hidden = { ...prev, winner: undefined };
  expect(describeSettingDelta(hidden, { ...hidden, candidateCount: 12 })).toBe("Candidate pool: 8 → 12");
  expect(describeSettingDelta(hidden, hidden)).toBeNull();
});
