import { expect, it } from "vitest";
import { compareOptionsForPage, defaultCompareForSampler, comparePickerOptionsForPage, getSampler, samplerList, samplers, samplersForPage, supportsConstraints, type SamplerId } from "./samplers";

it("lists samplers in display order for each supported page", () => {
  expect(comparePickerOptionsForPage("play-2d").map(({ id }) => id)).toEqual(["tpe", "gp", "random"]);
  expect(comparePickerOptionsForPage("play-3d").map(({ id }) => id)).toEqual(["tpe", "cmaes", "gp", "random"]);
  expect(samplerList).toEqual([samplers.tpe, samplers.cmaes, samplers.gp, samplers.random]);
  expect(samplersForPage("play-2d")).toEqual([samplers.tpe, samplers.gp, samplers.random]);
  expect(samplersForPage("play-3d")).toEqual([samplers.tpe, samplers.cmaes, samplers.gp, samplers.random]);
});

it.each([
  ["tpe", "TPE", "TPE", true, "blue"],
  ["cmaes", "CMA-ES", "CMA", false, "green"],
  ["gp", "GP", "GP", false, "purple"],
  ["random", "Random", "Rand", true, "gray"],
] as const)("provides the label, constraint support, and color for %s", (id, label, shortLabel, constraints, colorName) => {
  const samplerId: SamplerId = id;
  expect(getSampler(samplerId)).toMatchObject({ id, label, shortLabel, colorName, colorToken: `--sampler-${id}` });
  expect(supportsConstraints(samplerId)).toBe(constraints);
});

it("selects comparison options and defaults based on focus", () => {
  expect(compareOptionsForPage("play-2d", "random").map(({ id }) => id)).toEqual(["tpe", "gp"]);
  expect(compareOptionsForPage("play-3d", "tpe").map(({ id }) => id)).toEqual(["cmaes", "gp", "random"]);
  expect(defaultCompareForSampler("random")).toEqual(["tpe"]);
  expect(defaultCompareForSampler("gp")).toEqual(["random"]);
});
