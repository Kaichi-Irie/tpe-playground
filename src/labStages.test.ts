import { describe, expect, it } from "vitest";
import { journeyStops, labStageNames, prerequisitesFor, stageFromSlug, stageSlug, stepperStops } from "./labStages";

describe("Lab stages", () => {
  it("round-trips each navigable stage with case and whitespace normalization", () => {
    const slugs = ["intro", "observe", "split", "kernels", "density", "sample", "choose", "evaluate"];
    expect(journeyStops.map(stageSlug)).toEqual(slugs);
    expect(slugs.map((slug) => stageFromSlug(`  ${slug.toUpperCase()}  `))).toEqual(journeyStops);
    expect(stepperStops).toEqual(journeyStops.slice(1));
  });

  it("rejects stage 3 and invalid stages and slugs", () => {
    expect(labStageNames[3]).toBe("Model inputs");
    for (const stage of [3, -1, 9, 1.5, NaN, Infinity]) {
      expect(stageSlug(stage)).toBeNull();
    }
    for (const slug of [null, undefined, "", " ", "3", "model-inputs", "Model inputs", "unknown"]) {
      expect(stageFromSlug(slug)).toBeNull();
    }
  });

  it("defines direct-jump prerequisites for every stage", () => {
    const none = { completeInitial: false, revealAllKernels: false, revealAllCandidates: false, confirmSplit: false };
    const split = { ...none, completeInitial: true, confirmSplit: true };
    const kernels = { ...split, revealAllKernels: true };
    const candidates = { ...kernels, revealAllCandidates: true };
    expect(labStageNames.map((_, stage) => prerequisitesFor(stage))).toEqual([
      none, none, split, split, split, kernels, kernels, candidates, candidates,
    ]);
  });
});
