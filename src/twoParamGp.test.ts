import { expect, it, vi } from "vitest";
import * as linalg from "./model/gp/linalg";
import { gpDefaults } from "./gpSettings";
import { seekPlayback } from "./seekPlayback";
import { buildTwoParamGpView, prepareTwoParamGpView, emptyTwoParamGpPlayback, moveTwoParamGpPlayback, proposeTwoParamGp } from "./twoParamGp";
import { getTwoParamObjective, twoParamTrialLimit } from "./twoParamProblem";

const settings = { ...gpDefaults, startupTrials: 2 };

it("keeps GP traces aligned when moving forward, truncating, and replaying", () => {
  const empty = emptyTwoParamGpPlayback();
  const move = (state: typeof empty, step: number) => moveTwoParamGpPlayback(state, step, 42, settings, "quadratic");
  const run = move(empty, 5);
  expect(run.step).toBe(5);
  expect(run.proposals.map(({ method }) => method)).toEqual(["random", "random", "gp", "gp", "gp"]);
  expect(run.proposals[3].trace.inputTrialIds).toEqual([1, 2, 3]);
  const rewind = move(run, 2);
  expect(rewind.trials).toEqual(run.trials.slice(0, 2));
  expect(rewind.proposals).toEqual(run.proposals.slice(0, 2));
  expect(move(rewind, 5)).toEqual(run);
  const model = buildTwoParamGpView(rewind.trials, settings, "quadratic");
  expect(proposeTwoParamGp(rewind.trials, 42, settings, model.fitted)).toEqual(run.proposals[2]);
  for (const { id, x1, x2, value, constraints, violation } of run.trials) {
    expect([x1, x2]).toEqual([run.proposals[id - 1].x1, run.proposals[id - 1].x2]);
    expect(x1).toBeGreaterThanOrEqual(-5);
    expect(x1).toBeLessThanOrEqual(5);
    expect(x2).toBeGreaterThanOrEqual(-5);
    expect(x2).toBeLessThanOrEqual(5);
    expect(value).toBe(getTwoParamObjective("quadratic").evaluate(x1, x2));
    expect(constraints).toEqual([]);
    expect(violation).toBe(0);
  }
});

it("supplies objective values and safe default scales before the first observation", () => {
  const model = buildTwoParamGpView([], settings, "quadratic");
  expect(model.fitted).toBeNull();
  expect(model.hasModel).toBe(false);
  expect(model.resolvedLengthScale).toBe(settings.lengthScale);
  expect(model.evaluate(1.5, -1)).toEqual({ x1: 1.5, x2: -1, objective: 0, mean: 0, std: 0, acquisition: 0 });
  expect(model.grid).toEqual([]);
  expect(model.scales).toEqual({ mean: [0, 1], uncertainty: [0, 1], acquisition: [0, 1] });
});

it("samples 625 points with finite scales and less uncertainty near a trial", () => {
  const { trials } = moveTwoParamGpPlayback(emptyTwoParamGpPlayback(), 1, 42, settings);
  const model = buildTwoParamGpView(trials, settings);
  expect(model.hasModel).toBe(true);
  expect(model.resolvedLengthScale).toBe(model.fitted?.snapshot.resolvedLengthScale);
  expect(model.grid).toHaveLength(25);
  expect(model.grid.every((row) => row.length === 25)).toBe(true);
  expect(model.grid[0][0]).toEqual(model.evaluate(-5, -5));
  expect(model.grid[24][24]).toEqual(model.evaluate(5, 5));
  expect(model.grid).toBe(model.grid);
  expect(model.scales).toBe(model.scales);
  for (const [low, high] of Object.values(model.scales)) {
    expect(Number.isFinite(low) && Number.isFinite(high) && high > low).toBe(true);
  }
  expect(model.evaluate(trials[0].x1, trials[0].x2).std).toBeLessThan(model.scales.uncertainty[1] / 10);
});

it("matches an uninterrupted run when seeking and leaves the input unchanged when canceled", async () => {
  const start = moveTwoParamGpPlayback(emptyTwoParamGpPlayback(), 2, 42, settings);
  const move = (state: typeof start, step: number) => moveTwoParamGpPlayback(state, step, 42, settings);
  const controller = new AbortController();
  const seek = (yieldTask: () => Promise<void>) =>
    seekPlayback(start, (state) => state.step, 6, twoParamTrialLimit, move, controller.signal, yieldTask, () => 0);
  expect(await seek(async () => {})).toEqual(move(start, 6));
  expect(await seek(async () => controller.abort())).toBeNull();
  expect(start.trials).toHaveLength(2);
  expect(start.proposals).toHaveLength(2);
});

it("reuses only a matching single-step preview and preserves fixed-seed playback", () => {
  const seed = 42;
  const objectivePreset = "quadratic" as const;
  const start = moveTwoParamGpPlayback(emptyTwoParamGpPlayback(), 3, seed, settings, objectivePreset);
  const proposal = proposeTwoParamGp(start.trials, seed, settings);
  const preview = { trials: start.trials, objectivePreset, proposal };
  const expected = moveTwoParamGpPlayback(start, 4, seed, settings, objectivePreset);
  const spy = vi.spyOn(linalg, "choleskyDecompose");
  try {
    expect(moveTwoParamGpPlayback(start, 4, seed, settings, objectivePreset, preview)).toEqual(expected);
    expect(spy).not.toHaveBeenCalled();
    const continued = moveTwoParamGpPlayback(expected, 5, seed, settings, objectivePreset);
    const nextPreview = { trials: expected.trials, objectivePreset, proposal: proposeTwoParamGp(expected.trials, seed, settings) };
    spy.mockClear();
    expect(moveTwoParamGpPlayback(expected, 5, seed, settings, objectivePreset, nextPreview)).toEqual(continued);
    expect(spy).not.toHaveBeenCalled();

    const stale = { ...preview, trials: start.trials.map((trial, index) => index === 0 ? { ...trial, value: trial.value + 1 } : trial) };
    const cases = [
      { seed, settings, preview: stale },
      { seed, settings, preview: { ...preview, trials: [...start.trials] } },
      { seed: seed + 1, settings, preview },
      { seed, settings: { ...settings, beta: settings.beta + 1 }, preview },
      { seed, settings: { ...settings, noise: settings.noise * 2 }, preview },
      { seed, settings: { ...settings, lengthScale: settings.lengthScale + 1 }, preview },
      { seed, settings: { ...settings, startupTrials: settings.startupTrials + 1 }, preview },
      { seed, settings, preview: { ...preview, objectivePreset: "multimodal" } },
    ];
    for (const test of cases) {
      const normal = moveTwoParamGpPlayback(start, 4, test.seed, test.settings, objectivePreset);
      spy.mockClear();
      expect(moveTwoParamGpPlayback(start, 4, test.seed, test.settings, objectivePreset, test.preview)).toEqual(normal);
      expect(spy).toHaveBeenCalled();
    }
    spy.mockClear();
    const multi = moveTwoParamGpPlayback(start, 5, seed, settings, objectivePreset);
    const count = spy.mock.calls.length;
    spy.mockClear();
    expect(moveTwoParamGpPlayback(start, 5, seed, settings, objectivePreset, preview)).toEqual(multi);
    expect(spy).toHaveBeenCalledTimes(count);
  } finally {
    spy.mockRestore();
  }
});

it("matches a fresh surface after rescoring the same fit", () => {
  const { trials } = moveTwoParamGpPlayback(emptyTwoParamGpPlayback(), 3, 42, settings, "quadratic");
  const spy = vi.spyOn(linalg, "solveLower");
  const score = prepareTwoParamGpView(trials, settings, "quadratic");
  const first = score(settings);
  const initial = spy.mock.calls.length;
  const firstGrid = first.grid;
  expect(spy).toHaveBeenCalledTimes(initial + 625);
  const edited = { ...settings, beta: 0 };
  const next = score(edited);
  expect(next.grid).not.toEqual(firstGrid);
  const ei = score({ ...edited, acquisition: "ei", xi: 0.4 });
  const eiGrid = ei.grid;
  expect(spy).toHaveBeenCalledTimes(initial + 625);
  next.evaluate(0.123, 0.456);
  expect(spy).toHaveBeenCalledTimes(initial + 626);
  spy.mockRestore();
  expect(eiGrid).toEqual(buildTwoParamGpView(trials, { ...edited, acquisition: "ei", xi: 0.4 }, "quadratic").grid);
  const fresh = buildTwoParamGpView(trials, edited, "quadratic");
  expect(next.grid).toEqual(fresh.grid);
  expect(next.scales).toEqual(fresh.scales);
  expect(next.fitted?.snapshot).toEqual(fresh.fitted?.snapshot);
  expect(next.fitted?.propose(42)).toEqual(fresh.fitted?.propose(42));
});

it.each(["ucb", "ei"] as const)("shares display conditioning with proposals in either order for %s", (acquisition) => {
  const { trials } = moveTwoParamGpPlayback(emptyTwoParamGpPlayback(), 3, 42, settings, "quadratic");
  const score = { ...settings, acquisition };
  const solve = vi.spyOn(linalg, "solveLower");
  try {
    const first = buildTwoParamGpView(trials, score, "quadratic");
    solve.mockClear();
    const proposal = first.fitted!.propose(42);
    const proposalCalls = solve.mock.calls.length;
    const grid = first.grid;
    expect(solve).toHaveBeenCalledTimes(proposalCalls);
    const second = buildTwoParamGpView(trials, score, "quadratic");
    solve.mockClear();
    const reverseGrid = second.grid;
    expect(solve).toHaveBeenCalledTimes(625);
    expect(second.fitted!.propose(42)).toEqual(proposal);
    expect(solve).toHaveBeenCalledTimes(proposalCalls);
    expect(reverseGrid).toEqual(grid);
    expect([grid[0][0].x1, grid[0][0].x2, grid[24][24].x1, grid[24][24].x2]).toEqual([-5, -5, 5, 5]);
    // The former display arithmetic can differ by a few ulps; compare values to 1e-10 absolute.
    for (let i = 0; i < 25; i++) for (let j = 0; j < 25; j++) {
      const x1 = -5 + 10 * i / 24, x2 = -5 + 10 * j / 24;
      const old = second.evaluate(x1, x2);
      for (const key of ["x1", "x2", "objective", "mean", "std", "acquisition"] as const) {
        expect(Math.abs(grid[i][j][key] - old[key])).toBeLessThan(1e-10);
      }
    }
  } finally {
    solve.mockRestore();
  }
});
