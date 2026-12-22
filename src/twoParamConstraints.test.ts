import { expect, it } from "vitest";
import { twoParamConstrainedOptima, violation } from "./twoParamConstraints";
import { findTwoParamObjectiveOptimum, getTwoParamObjective, twoParamObjectivePresets, type TwoParamObjectivePreset } from "./twoParamTpe";

for (const preset of Object.keys(twoParamConstrainedOptima) as (keyof typeof twoParamConstrainedOptima)[]) {
  it(`matches the objective formulas and bounds feasible grid minima for ${preset}`, () => {
    const feasibleGrid: [number, number][] = [];
    for (let i = 0; i <= 400; i++) for (let j = 0; j <= 400; j++) {
      const x1 = -5 + i / 40, x2 = -5 + j / 40;
      if (violation(x1, x2, preset) === 0) feasibleGrid.push([x1, x2]);
    }
    expect(feasibleGrid.length).toBeGreaterThan(0);
    for (const objective of Object.keys(twoParamObjectivePresets) as TwoParamObjectivePreset[]) {
      const { evaluate } = getTwoParamObjective(objective);
      const optimum = findTwoParamObjectiveOptimum(objective, preset);
      expect(violation(optimum.x1, optimum.x2, preset)).toBe(0);
      const value = evaluate(optimum.x1, optimum.x2);
      expect(Math.abs(value - optimum.value) / Math.max(1, Math.abs(optimum.value))).toBeLessThan(1e-9);
      const gridMinimum = feasibleGrid.reduce((best, [x1, x2]) => Math.min(best, evaluate(x1, x2)), Infinity);
      expect(optimum.value).toBeLessThanOrEqual(gridMinimum + 1e-12);
    }
  });
}

it("classifies references and checks fixed-seed feasible trials", async () => {
  const { emptyTwoParamPlayback, moveTwoParamPlayback } = await import("./twoParamTpe");
  for (const constraint of ["disk", "band", "halfplane"] as const) for (const objective of Object.keys(twoParamObjectivePresets) as TwoParamObjectivePreset[]) {
    const optimum = twoParamConstrainedOptima[constraint][objective];
    const exact = objective === "staircase" || (constraint !== "disk" && (objective === "quadratic" || objective === "rotated")) || (constraint === "halfplane" && objective === "branin");
    expect(optimum.exact).toBe(exact);
    const trials = moveTwoParamPlayback(emptyTwoParamPlayback(), 60, 42, "multivariate", { objectivePreset: objective, constraintPreset: constraint }).trials;
    for (const trial of trials.filter((trial) => trial.violation === 0)) expect(trial.value).toBeGreaterThanOrEqual(optimum.value - (exact ? 1e-14 : 1e-10));
    if (objective === "staircase") {
      expect(optimum.kind).toBe("region");
      expect(optimum.region!.length).toBeGreaterThan(2);
      expect(twoParamObjectivePresets.staircase.evaluate(optimum.x1, optimum.x2)).toBe(optimum.value);
      const levels = new Set<number>();
      for (let i = 0; i <= 100; i++) for (let j = 0; j <= 100; j++) {
        const x = -5 + i / 10, y = -5 + j / 10;
        if (violation(x, y, constraint) === 0) levels.add(twoParamObjectivePresets.staircase.evaluate(x, y));
      }
      expect(levels.size).toBeGreaterThan(1);
    }
  }
});
