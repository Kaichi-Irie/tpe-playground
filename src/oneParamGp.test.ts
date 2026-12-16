import { expect, it, vi } from "vitest";
import * as linalg from "./model/gp/linalg";
import { gpDefaults } from "./gpSettings";
import { buildOneParamGpView, prepareOneParamGpView, emptyOneParamGpPlayback, keepOneParamGpObservations, moveOneParamGpPlayback, proposeOneParamGp } from "./oneParamGp";

const grid = Array.from({ length: 501 }, (_, i) => -5 + i / 50);

it("returns an empty view before the first observation", () => {
  expect(buildOneParamGpView([], grid, gpDefaults, "multimodal")).toEqual({
    trials: [], fitted: null, resolvedLengthScale: 2, mean: [], std: [], acquisition: [],
    sampleGrid: [], posteriorSamples: [], evaluate: null,
  });
});

it("pins predictions near observations and draws four smooth deterministic posterior curves", () => {
  const trials = [{ id: 1, x: -2, y: 2 }, { id: 2, x: 0, y: 3 }, { id: 3, x: 2, y: 1 }];
  const settings = { ...gpDefaults, lengthScaleRule: "manual", noise: 0.001 } as const;
  const view = buildOneParamGpView(trials, grid, settings, "multimodal");
  expect(view.fitted?.snapshot.problem.id).toBe("multimodal");
  expect(view.mean).toHaveLength(501);
  expect(view.std).toHaveLength(501);
  expect(view.acquisition).toHaveLength(501);
  for (const { x, y } of trials) {
    const prediction = view.evaluate!(x);
    expect(prediction.mean).toBeCloseTo(y, 4);
    expect(prediction.std).toBeLessThan(0.002);
  }
  expect(view.sampleGrid).toHaveLength(101);
  expect(view.posteriorSamples).toHaveLength(4);
  expect(new Set(view.posteriorSamples.map((curve) => curve.join(","))).size).toBe(4);
  for (const curve of view.posteriorSamples) {
    expect(curve).toHaveLength(101);
    expect(Math.max(...curve.slice(1).map((y, i) => Math.abs(y - curve[i])))).toBeLessThan(0.4);
  }
  expect(buildOneParamGpView(trials, grid, { ...settings, beta: 0 }, "multimodal").posteriorSamples).toEqual(view.posteriorSamples);
  expect(buildOneParamGpView(trials, grid, settings, "multimodal", 8).posteriorSamples).not.toEqual(view.posteriorSamples);
});

it("advances, truncates and branches GP playback without rewriting observations", () => {
  const settings = { ...gpDefaults, startupTrials: 2 };
  const move = (state: ReturnType<typeof emptyOneParamGpPlayback>, step: number) => moveOneParamGpPlayback(state, step, 42, settings, "multimodal");
  const full = move(emptyOneParamGpPlayback(), 4);
  expect(full.proposals.map(({ method }) => method)).toEqual(["random", "random", "gp", "gp"]);
  expect(full.trials.map(({ x }) => x)).toEqual(full.proposals.map(({ x }) => x));
  const rewind = move(full, 2);
  expect(rewind.trials).toEqual(full.trials.slice(0, 2));
  expect(rewind.proposals).toEqual(full.proposals.slice(0, 2));
  expect(move(rewind, 4)).toEqual(full);
  expect(keepOneParamGpObservations({ ...full, step: 2 })).toEqual(rewind);

  const edited = { ...settings, beta: 0 };
  const view = buildOneParamGpView(rewind.trials, grid, edited, "multimodal");
  const preview = proposeOneParamGp(rewind.trials, 42, edited, "multimodal", view.fitted);
  const branch = moveOneParamGpPlayback(rewind, 3, 42, edited, "multimodal");
  expect(branch.trials.slice(0, 2)).toEqual(rewind.trials);
  expect(branch.proposals[2]).toEqual(preview);
  expect(preview.x).not.toBe(full.proposals[2].x);
});

it("reuses only a matching single-step preview and preserves fixed-seed playback", () => {
  const settings = { ...gpDefaults, startupTrials: 2 };
  const seed = 42;
  const objectivePreset = "multimodal" as const;
  const start = moveOneParamGpPlayback(emptyOneParamGpPlayback(), 3, seed, settings, objectivePreset);
  const proposal = proposeOneParamGp(start.trials, seed, settings, objectivePreset);
  const preview = { trials: start.trials, objectivePreset, proposal };
  const expected = moveOneParamGpPlayback(start, 4, seed, settings, objectivePreset);
  const spy = vi.spyOn(linalg, "choleskyDecompose");
  try {
    expect(moveOneParamGpPlayback(start, 4, seed, settings, objectivePreset, preview)).toEqual(expected);
    expect(spy).not.toHaveBeenCalled();
    const continued = moveOneParamGpPlayback(expected, 5, seed, settings, objectivePreset);
    const nextPreview = { trials: expected.trials, objectivePreset, proposal: proposeOneParamGp(expected.trials, seed, settings, objectivePreset) };
    spy.mockClear();
    expect(moveOneParamGpPlayback(expected, 5, seed, settings, objectivePreset, nextPreview)).toEqual(continued);
    expect(spy).not.toHaveBeenCalled();

    const stale = { ...preview, trials: start.trials.map((trial, index) => index === 0 ? { ...trial, y: trial.y + 1 } : trial) };
    const cases = [
      { seed, settings, preview: stale },
      { seed, settings, preview: { ...preview, trials: [...start.trials] } },
      { seed: seed + 1, settings, preview },
      { seed, settings: { ...settings, beta: settings.beta + 1 }, preview },
      { seed, settings: { ...settings, noise: settings.noise * 2 }, preview },
      { seed, settings: { ...settings, lengthScale: settings.lengthScale + 1 }, preview },
      { seed, settings: { ...settings, startupTrials: settings.startupTrials + 1 }, preview },
      { seed, settings, preview: { ...preview, objectivePreset: "quadratic" } },
    ];
    for (const test of cases) {
      const normal = moveOneParamGpPlayback(start, 4, test.seed, test.settings, objectivePreset);
      spy.mockClear();
      expect(moveOneParamGpPlayback(start, 4, test.seed, test.settings, objectivePreset, test.preview)).toEqual(normal);
      expect(spy).toHaveBeenCalled();
    }
    spy.mockClear();
    const multi = moveOneParamGpPlayback(start, 5, seed, settings, objectivePreset);
    const count = spy.mock.calls.length;
    spy.mockClear();
    expect(moveOneParamGpPlayback(start, 5, seed, settings, objectivePreset, preview)).toEqual(multi);
    expect(spy).toHaveBeenCalledTimes(count);
  } finally {
    spy.mockRestore();
  }
});

it("preserves posterior draws and matches a fresh view after rescoring", () => {
  const run = moveOneParamGpPlayback(emptyOneParamGpPlayback(), 5, 42, gpDefaults, "narrow");
  expect(keepOneParamGpObservations(run)).toBe(run);
  const spy = vi.spyOn(linalg, "solveLower");
  const score = prepareOneParamGpView(run.trials, grid, gpDefaults, "narrow");
  const first = score(gpDefaults);
  const edited = { ...gpDefaults, acquisition: "ei", xi: 0.2 } as const;
  const count = spy.mock.calls.length;
  const next = score(edited);
  score({ ...edited, beta: 9, acquisition: "ucb" });
  expect(spy).toHaveBeenCalledTimes(count);
  next.evaluate!(0.123);
  expect(spy).toHaveBeenCalledTimes(count + 1);
  spy.mockRestore();
  const fresh = buildOneParamGpView(run.trials, grid, edited, "narrow");
  expect(next.posteriorSamples).toBe(first.posteriorSamples);
  expect(next.mean).toEqual(fresh.mean);
  expect(next.std).toEqual(fresh.std);
  expect(next.acquisition).toEqual(fresh.acquisition);
  expect(next.fitted?.propose(42)).toEqual(fresh.fitted?.propose(42));
  expect(next.fitted?.snapshot).toEqual(fresh.fitted?.snapshot);
});
