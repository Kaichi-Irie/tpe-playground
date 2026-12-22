import { expect, it } from "vitest";
import { twoParamObjectivePresets, twoParamUnconstrainedOptima, type TwoParamObjectivePreset } from "./twoParamObjectives";

const presets = Object.keys(twoParamObjectivePresets) as TwoParamObjectivePreset[];

it.each(presets)("keeps %s finite and nonnegative across the domain", (preset) => {
  const objective = twoParamObjectivePresets[preset];
  expect(objective.description.trim()).not.toBe("");
  expect(objective.formula.trim()).not.toBe("");
  for (let i = 0; i <= 100; i++) for (let j = 0; j <= 100; j++) {
    const value = objective.evaluate(-5 + i / 10, -5 + j / 10);
    expect(Number.isFinite(value)).toBe(true);
    expect(value).toBeGreaterThanOrEqual(-1e-12);
  }
  const optimum = twoParamUnconstrainedOptima[preset];
  for (const point of optimum.points) expect(objective.evaluate(point.x1, point.x2)).toBeCloseTo(0, 13);
});

it("describes exact and approximate optima", () => {
  for (const preset of ["quadratic", "rosenbrock", "rastrigin", "branin", "rotated", "staircase"] as const) expect(twoParamUnconstrainedOptima[preset].exact).toBe(true);
  for (const preset of ["multimodal", "narrow"] as const) expect(twoParamUnconstrainedOptima[preset].exact).toBe(false);
  expect(twoParamUnconstrainedOptima.quadratic).toMatchObject({ x1: 1.5, x2: -1, value: 0 });
  expect(twoParamUnconstrainedOptima.rosenbrock).toMatchObject({ x1: 1, x2: 1, value: 0 });
  expect(twoParamUnconstrainedOptima.rastrigin).toMatchObject({ x1: 1, x2: -1.5, value: 0 });
  expect(twoParamUnconstrainedOptima.rotated).toMatchObject({ x1: -1.5, x2: 1, value: 0 });
  expect(twoParamUnconstrainedOptima.branin.points).toHaveLength(3);
  expect(twoParamUnconstrainedOptima.branin.points[0].x1).toBeCloseTo((-Math.PI - 2.5) / 1.5, 12);
  expect(twoParamUnconstrainedOptima.branin.points[0].x2).toBeCloseTo((12.275 - 7.5) / 1.5, 12);
  expect(twoParamUnconstrainedOptima.branin.points[1].x1).toBeCloseTo((Math.PI - 2.5) / 1.5, 12);
  expect(twoParamUnconstrainedOptima.branin.points[1].x2).toBeCloseTo((2.275 - 7.5) / 1.5, 12);
  expect(twoParamUnconstrainedOptima.branin.points[2].x1).toBeCloseTo((3 * Math.PI - 2.5) / 1.5, 12);
  expect(twoParamUnconstrainedOptima.branin.points[2].x2).toBeCloseTo((2.475 - 7.5) / 1.5, 12);
  expect(twoParamUnconstrainedOptima.staircase.kind).toBe("region");
  expect(twoParamUnconstrainedOptima.staircase.region).toEqual([[-2.5, -2.5], [-0.5, -2.5], [-0.5, -0.5], [-2.5, -0.5]]);
  expect(twoParamUnconstrainedOptima.narrow.x1).toBeCloseTo(2.4879, 3);
  expect(twoParamUnconstrainedOptima.narrow.x2).toBeCloseTo(-0.4954, 3);
});

it("preserves characteristic Rastrigin, rotated and staircase values", () => {
  expect(twoParamObjectivePresets.quadratic.evaluate(-5, -5)).toBeCloseTo(0.12 * 6.5 ** 2 + 0.18 * 4 ** 2, 12);
  expect(twoParamObjectivePresets.rosenbrock.evaluate(-5, -5)).toBeCloseTo((36 + 100 * 900) / 1000, 12);
  expect(twoParamObjectivePresets.rastrigin.evaluate(3, -1.5)).toBe(1);
  expect(twoParamObjectivePresets.rastrigin.evaluate(-5, 5)).toBeCloseTo(9 + 3.25 ** 2 + 10, 12);
  expect(twoParamObjectivePresets.rotated.evaluate(-0.7, 1.6)).toBeCloseTo(0.02, 14);
  expect(twoParamObjectivePresets.rotated.evaluate(-2.1, 1.8)).toBeCloseTo(1, 14);
  const f = twoParamObjectivePresets.staircase.evaluate;
  expect(f(-5, -5)).toBe(3 + 2 * 3);
  expect(f(5, 5)).toBe(6 + 2 * 6);
  expect(f(-0.500001, -1.5)).toBe(0);
  expect(f(-0.5, -1.5)).toBe(1);
  expect(f(-1.5, -0.500001)).toBe(0);
  expect(f(-1.5, -0.5)).toBe(2);
});

it("checks formulas, corners, separability and multiple minima", async () => {
  const katex = await import("katex");
  for (const preset of presets) {
    const o = twoParamObjectivePresets[preset];
    expect(() => katex.renderToString(o.formula, { throwOnError: true })).not.toThrow();
    for (const x of [-5, 5]) for (const y of [-5, 5]) expect(Number.isFinite(o.evaluate(x, y))).toBe(true);
  }
  const r = twoParamObjectivePresets.rastrigin.evaluate;
  expect(r(0.2, 0.7) + r(2.3, -3.1)).toBeCloseTo(r(0.2, -3.1) + r(2.3, 0.7), 12);
  const b = twoParamObjectivePresets.branin.evaluate;
  for (const p of twoParamUnconstrainedOptima.branin.points) expect(Math.abs(b(p.x1, p.x2))).toBeLessThan(1e-14);
  expect(b(-2.5 / 1.5, -1.5 / 1.5)).toBeCloseTo(10 * (1 - 1 / (8 * Math.PI)) + 10 - 5 / (4 * Math.PI), 13);
  expect(twoParamObjectivePresets.narrow.evaluate(-1.5, 1)).toBeGreaterThan(0);
  for (const [x, y] of [[-2, -2], [-1, -1], [-1.5, -1.5]]) expect(twoParamObjectivePresets.staircase.evaluate(x, y)).toBe(0);
});
