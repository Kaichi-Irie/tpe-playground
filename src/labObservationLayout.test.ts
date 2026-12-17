import { describe, expect, it } from "vitest";
import { buildExplanation, explanationDefaults, fixedExample } from "./explanation";
import { getObservationFacts, overlaps, placeObservationLabels, projectObservations, type ProjectedObservation } from "./labObservationLayout";

const point = (id: number, x: number, y: number, observed = 1): ProjectedObservation => ({
  trial: { id, x, y }, good: true, base: 0, observed, x, y, visibleRadius: 5,
});

describe("observation layout", () => {
  it("collects facts in history order from observation kernels, excluding priors", () => {
    const { group } = buildExplanation(fixedExample, explanationDefaults);
    const history = [...fixedExample.trials].reverse();
    const facts = getObservationFacts(history, group);
    expect(group.good.kernels.some((kernel) => kernel.source.kind === "prior")).toBe(true);
    expect(group.bad.kernels.some((kernel) => kernel.source.kind === "prior")).toBe(true);
    expect(facts).toEqual(history.map((trial) => {
      const goodKernel = group.good.kernels.find((kernel) => kernel.source.kind === "observation" && kernel.source.trialId === trial.id);
      const badKernel = group.bad.kernels.find((kernel) => kernel.source.kind === "observation" && kernel.source.trialId === trial.id);
      expect(goodKernel ?? badKernel).toBeDefined();
      return { trial, good: goodKernel !== undefined, mixtureWeight: (goodKernel ?? badKernel)!.mixtureWeight };
    }));
    expect(facts).toHaveLength(history.length);
  });

  it("projects observations, interpolates their position and scales the picking radius", () => {
    const trials = [{ id: 1, x: 2, y: 4 }, { id: 2, x: 3, y: 6 }];
    const options = {
      facts: [
        { trial: trials[0], good: true, mixtureWeight: 0.25 },
        { trial: trials[1], good: false, mixtureWeight: 1 },
      ],
      goodBase: 20, badBase: 40, observationProgress: (i: number) => i === 0 ? 0.4 : 0,
      sx: (x: number) => x * 10, sy: (y: number) => y * 10,
      p: 0.5, bottom: 100, project: 0.5, evaluation: 0, kernelPicking: true, screenScale: 2,
    };
    expect(projectObservations(options)).toEqual([
      { trial: trials[0], good: true, base: 20, observed: 0.4, x: 20, y: 45, visibleRadius: 18 },
      { trial: trials[1], good: false, base: 40, observed: 0, x: 30, y: 70, visibleRadius: 18 },
    ]);
    expect(projectObservations({ ...options, p: 5, project: 1, kernelPicking: false })[0]).toMatchObject({ y: 20, visibleRadius: 8 });
  });

  it("clips candidates at the plot edge and scales text geometry", () => {
    expect(placeObservationLabels([point(1, 95, 50)], 100, 100, 1).get(1)).toEqual({ dx: -10, dy: -9, left: 74, right: 85, top: 30, bottom: 44 });
    expect(placeObservationLabels([point(12, 50, 50)], 200, 200, 2).get(12)).toEqual({ dx: 20, dy: -18, left: 70, right: 106, top: 10, bottom: 38 });
  });

  it("avoids visible points and earlier labels in order, ignoring hidden points", () => {
    const labels = placeObservationLabels([point(1, 50, 50), point(2, 65, 40), point(3, 35, 40, 0)], 100, 100, 1);
    expect(labels.get(1)).toEqual({ dx: -10, dy: -9, left: 29, right: 40, top: 30, bottom: 44 });
    expect(labels.has(3)).toBe(false);
    expect(placeObservationLabels([point(1, 50, 50), point(2, 50, 50)], 100, 100, 1).get(2)).toEqual({ dx: -10, dy: -9, left: 29, right: 40, top: 30, bottom: 44 });
  });

  it("falls back to the first in-plot position, or the first position if none fit", () => {
    const coincident = Array.from({ length: 9 }, (_, i) => point(i + 1, 50, 50));
    expect(placeObservationLabels(coincident, 100, 100, 1).get(9)).toEqual({ dx: 10, dy: -9, left: 60, right: 71, top: 30, bottom: 44 });
    expect(placeObservationLabels([point(1, 0, 0)], 1, 1, 1).get(1)).toEqual({ dx: 10, dy: -9, left: 10, right: 21, top: -20, bottom: -6 });
    expect(overlaps({ left: 0, right: 1, top: 0, bottom: 1 }, { left: 1, right: 2, top: 0, bottom: 1 })).toBe(false);
  });
});
