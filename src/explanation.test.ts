import { describe, expect, it } from "vitest";
import { acquisitionPlot, completeInitialInputs, buildExplanation, exampleFor, explanationDefaults, explanationGrid, fixedExample, kernelContribution, kernelStackBases, splitAtThreshold } from "./explanation";
import { getObjective } from "./objectives";
import { splitTrials } from "./oneParamTpe";

describe("interactive explanation", () => {
  it("evaluates the same ten inputs for each objective preset", () => {
    const inputs = [-4.4, 3.0, -2.0, 0.8, 4.2, -0.5, 1.8, -3.0, 3.8, 0.3];
    for (const preset of ["multimodal", "quadratic", "narrow", "boundary"] as const) {
      const example = exampleFor(preset);
      expect(example.objectivePreset).toBe(preset);
      expect(example.trials.map((trial) => trial.x)).toEqual(inputs);
      for (const trial of example.trials) {
        expect(Number.isFinite(trial.y)).toBe(true);
        expect(trial.y).toBeGreaterThanOrEqual(0);
        expect(trial.y).toBeLessThanOrEqual(8);
        expect(trial.y).toBe(getObjective(preset).evaluate(trial.x));
      }
    }
    expect(exampleFor("multimodal")).toEqual(fixedExample);
    expect(fixedExample.label).toBe("10 observations · one decision");
  });

  it("keeps the candidate prefix and cannot lower the winning score when M grows", () => {
    const small = buildExplanation(fixedExample, { ...explanationDefaults, candidates: 3 });
    const large = buildExplanation(fixedExample, { ...explanationDefaults, candidates: 40 });
    expect(large.candidates.slice(0, 3)).toEqual(small.candidates);
    expect(large.candidates[large.selectedIndex].score).toBeGreaterThanOrEqual(small.candidates[small.selectedIndex].score);
    expect(buildExplanation(fixedExample, { ...explanationDefaults, seed: 51 }).candidates).not.toEqual(small.candidates);
  });

  it("shows weighted components that sum to the optimizer density, including the prior", () => {
    const edgeExample = { ...fixedExample, trials: completeInitialInputs([-5, 5], fixedExample.objectivePreset) };
    for (const weights of ["uniform", "recency", "ei"] as const) {
      const data = buildExplanation(edgeExample, { ...explanationDefaults, weights, priorWeight: 4 });
      for (const kind of ["good", "bad"] as const) {
        const kernels = data.group[kind].kernels;
        expect(kernels.reduce((sum, k) => sum + k.mixtureWeight, 0)).toBeCloseTo(1, 12);
        for (const x of [-5.01, 5.01]) {
          expect(kernels.every((kernel) => kernelContribution(kernel, x) === 0)).toBe(true);
        }
        explanationGrid.forEach((x, i) => {
          expect(kernels.reduce((sum, k) => sum + kernelContribution(k, x), 0)).toBeCloseTo((kind === "good" ? data.goodDensity : data.badDensity)[i], 12);
        });
      }
      data.candidates.forEach((candidate) => expect(candidate.score).toBeCloseTo(candidate.logL - candidate.logG, 12));
    }
  });

  it("propagates upstream edits while keeping the example observations unchanged", () => {
    const original = structuredClone(fixedExample);
    const initial = buildExplanation(fixedExample, explanationDefaults);
    const changed = buildExplanation(fixedExample, { ...explanationDefaults, gamma: 0.6, priorWeight: 0, bandwidth: 1.5 });
    expect(initial.partition.good).toHaveLength(3);
    expect(changed.partition.good).toHaveLength(6);
    expect(changed.group.good.kernels.every((k) => k.source.kind === "observation")).toBe(true);
    expect(changed.goodDensity).not.toEqual(initial.goodDensity);
    expect(changed.candidates).not.toEqual(initial.candidates);
    expect(fixedExample).toEqual(original);
  });
});

it("evaluates the chosen candidate and makes it usable in the next decision", async () => {
  const { evaluateExplanation } = await import("./explanation");
  const before = buildExplanation(fixedExample, explanationDefaults);
  const observation = evaluateExplanation(fixedExample, before);
  expect(observation.x).toBe(before.candidates[before.selectedIndex].params.x);
  expect(Number.isFinite(observation.y)).toBe(true);
  expect(observation.id).toBe(11);
  const after = buildExplanation({ ...fixedExample, trials: [...fixedExample.trials, observation] }, explanationDefaults);
  expect([...after.partition.good, ...after.partition.bad].map((trial) => trial.trialId)).toContain(observation.id);
  expect(after.candidates).not.toEqual(before.candidates);
  expect(fixedExample.trials).toHaveLength(10);
});

it("keeps acquisition geometry finite with narrow kernels and no prior", () => {
  const data = buildExplanation(fixedExample, { ...explanationDefaults, gamma: 0.9, bandwidth: 0.2, priorWeight: 0 });
  const plot = acquisitionPlot(data.logRatios, data.candidates.map((candidate) => candidate.score));
  expect(plot.logarithmic).toBe(true);
  for (const value of [...plot.curve, ...plot.candidates]) {
    expect(Number.isFinite(value)).toBe(true);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(1);
  }
  expect(plot.candidates.indexOf(Math.max(...plot.candidates))).toBe(data.selectedIndex);
});


it("preserves user inputs and fills gaps with seven reproducible observations", () => {
  const inputs = [-5, -4.9, 5];
  const trials = completeInitialInputs(inputs, "multimodal");
  expect(trials).toHaveLength(10);
  expect(trials.slice(0, 3).map((trial) => trial.x)).toEqual(inputs);
  expect(new Set(trials.map((trial) => trial.x)).size).toBe(10);
  expect(trials.every((trial) => trial.x >= -5 && trial.x <= 5 && Number.isFinite(trial.y))).toBe(true);
  expect(trials).toEqual(completeInitialInputs(inputs, "multimodal"));
  expect(inputs).toEqual([-5, -4.9, 5]);
  expect(() => completeInitialInputs([NaN], "multimodal")).toThrow();
  expect(() => completeInitialInputs([5.1], "multimodal")).toThrow();
  expect(() => completeInitialInputs(Array(11).fill(0), "multimodal")).toThrow();
});

it("maps tapped heights to the optimizer's good group across repeated rounds", () => {
  for (const length of [2, 10, 11, 25, 50]) {
    const trials = Array.from({ length }, (_, index) => ({ id: index + 1, x: -5 + index / length * 10, y: index }));
    for (let count = 1; count < length; count++) {
      const value = count - 0.5;
      const split = splitAtThreshold(trials, value);
      const model = buildExplanation({ ...fixedExample, trials }, { ...explanationDefaults, gamma: split.gamma });
      expect(model.partition.good).toHaveLength(count);
      expect(split.threshold).toBe(value);
      expect(split.threshold).toBe(model.partition.threshold);
    }
    for (const value of [-100, 100]) {
      const split = splitAtThreshold(trials, value);
      const model = buildExplanation({ ...fixedExample, trials }, { ...explanationDefaults, gamma: split.gamma });
      expect(model.partition.good).toHaveLength(value < 0 ? 1 : length - 1);
      expect(model.partition.bad.length).toBeGreaterThan(0);
    }
  }
});

it("matches direct split counts to explanation counts at rank boundaries, including ties", () => {
  for (const ys of [[0, 1, 2, 3, 4], [0, 1, 1, 1, 2]]) {
    const trials = ys.map((y, index) => ({ id: index + 1, x: index - 2, y }));
    for (let rank = 0; rank <= trials.length; rank++) {
      for (const offset of [-1e-8, 0, 1e-8]) {
        const gamma = rank / trials.length + offset;
        if (gamma <= 0 || gamma >= 1) continue;
        const direct = splitTrials(trials, gamma);
        const explanation = buildExplanation({ ...fixedExample, trials }, { ...explanationDefaults, gamma });
        expect(direct.good.length).toBe(explanation.partition.good.length);
      }
    }
  }
});

it("rejects invalid tapped splits", () => {
  expect(() => splitAtThreshold([], 1)).toThrow();
  expect(() => splitAtThreshold(fixedExample.trials, NaN)).toThrow();
  expect(() => splitAtThreshold([{ id: 1, x: 0, y: Infinity }, { id: 2, x: 1, y: 1 }], 1)).toThrow();
});

it("snaps taps to the same boundary used by improvement weights", () => {
  for (const y of [0, 2.4, 2.65, 4, 8]) {
    const split = splitAtThreshold(fixedExample.trials, y);
    const model = buildExplanation(fixedExample, { ...explanationDefaults, gamma: split.gamma, weights: "ei" });
    expect(split.threshold).toBe(model.partition.threshold);
  }
});

it.each([0, 0.375, 1])("matches direct observation sums at stack lift %s", (lift) => {
  const data = buildExplanation(fixedExample, { ...explanationDefaults, weights: "recency", seed: 42 });
  for (const kind of ["good", "bad"] as const) {
    // Put the prior first so an accidental contribution changes every following base.
    const components = [...data.group[kind].kernels].reverse().map((kernel) => ({
      kernel, values: explanationGrid.map((x) => kernelContribution(kernel, x)),
    }));
    const bases = kernelStackBases(components, lift);
    if (lift === 0) expect(bases).toBeNull();
    components.forEach(({ kernel }, i) => {
      if (kernel.source.kind === "prior") return;
      const expected = explanationGrid.map((_, j) => components.slice(0, i).reduce((total, component) =>
        total + (component.kernel.source.kind === "prior" ? 0 : component.values[j]), 0) * lift);
      expect(bases?.[i] ?? explanationGrid.map(() => 0)).toEqual(expected);
    });
  }
});
