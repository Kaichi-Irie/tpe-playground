import { describe, expect, it } from "vitest";
import { comparisonFloor } from "./comparison";
import { progressPath, progressPlotLayout, trialAtFraction } from "./progressPlotLayout";

const layout = (runs: readonly (readonly (number | null)[])[], width = 300) => progressPlotLayout({ runs, width, typeScale: 1 });

describe("trialAtFraction", () => {
  it("rounds and clamps to the available trials", () => {
    expect(trialAtFraction(0.5, 11, 11)).toBe(6);
    expect(trialAtFraction(-1, 11, 11)).toBe(1);
    expect(trialAtFraction(2, 11, 4)).toBe(4);
    expect(trialAtFraction(1, 11, 11)).toBe(11);
  });
  it("rejects invalid inputs", () => {
    expect(trialAtFraction(0.5, 10, 0)).toBeNull();
    expect(trialAtFraction(0.5, 1, 10)).toBeNull();
    expect(trialAtFraction(NaN, 10, 10)).toBeNull();
    expect(trialAtFraction(Infinity, 10, 10)).toBeNull();
    expect(trialAtFraction(-Infinity, 10, 10)).toBeNull();
  });
});

describe("progressPlotLayout", () => {
  it("sizes single and multiple runs and caps height", () => {
    expect(layout([[1]]).height).toBe(260);
    expect(layout([[1], [2]]).height).toBe(236);
    expect(layout([[1]], 1000).height).toBe(420);
  });
  it("provides default axes for empty runs", () => {
    const result = layout([]);
    expect(result.step).toBe(0);
    expect(result.trialAxis).toEqual({ upper: 10, ticks: [1, 5, 10] });
    expect(result.yTicks).toEqual([{ value: comparisonFloor, label: "1e-12" }, { value: 1e-11, label: "1e-11" }]);
    expect(result.trialX(1)).toBe(result.plot.left);
    expect(result.centerX).toBe((result.plot.left + result.plot.right) / 2);
  });
  it("chooses a dynamic floor and reserves a decade for zero", () => {
    expect(layout([[0.025]]).yTicks[0]).toEqual({ value: 0.01, label: "1e-2" });
    expect(layout([[0, 0.025]]).yTicks[0]).toEqual({ value: 0.001, label: "≤ 1e-3" });
  });
  it("marks values clipped below the minimum floor", () => {
    expect(layout([[1e-15]]).yTicks[0]).toEqual({ value: comparisonFloor, label: "≤ 1e-12" });
  });
  it("reserves the top for infeasible values and omits finite ticks when all are null", () => {
    const mixed = layout([[null, 0.5]]);
    expect(mixed.hasInfeasiblePrefix).toBe(true);
    expect(mixed.yTicks[0]).toEqual({ value: null, label: "∞" });
    expect(mixed.yTicks.length).toBeGreaterThan(1);
    expect(mixed.scaleY(null)).toBe(mixed.plot.top);
    expect(mixed.scaleY(1)).toBe(mixed.plot.top + 22);
    expect(layout([[null, null]]).yTicks).toEqual([{ value: null, label: "∞" }]);
  });
});

describe("progressPath", () => {
  it("formats step and line paths including null coordinates", () => {
    const x = (trial: number) => trial + 0.234;
    const y = (value: number | null) => value === null ? 0.126 : value;
    expect(progressPath([null, 2.345], "step", x, y)).toBe("M1.23,0.13 H2.23 V2.35");
    expect(progressPath([null, 2.345], "line", x, y)).toBe("M1.23,0.13 L2.23,2.35");
    expect(progressPath([], "step", x, y)).toBe("");
    expect(progressPath([], "line", x, y)).toBe("");
  });
});
