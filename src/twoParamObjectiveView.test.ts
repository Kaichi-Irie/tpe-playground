import { expect, it } from "vitest";
import { createTwoParamObjectiveView } from "./twoParamObjectiveView";
import { getTwoParamObjective } from "./twoParamTpe";

it("samples the actual minimum and resolves the innermost bowl contours", () => {
  for (const preset of ["quadratic", "multimodal"] as const) {
    const view = createTwoParamObjectiveView(preset);
    const objective = getTwoParamObjective(preset);
    const minimum = view.grid.flat().find((point) => point.x1 === view.optimum.x1 && point.x2 === view.optimum.x2);
    expect(minimum?.objective).toBe(view.low);
    for (const level of view.levels.slice(0, 3)) {
      const points = view.contours.filter((segment) => segment.level === level).flatMap((segment) => [segment.a, segment.b]);
      expect(points.length).toBeGreaterThan(12);
      expect(Math.min(...points.map((p) => p.x1))).toBeLessThan(view.optimum.x1);
      expect(Math.max(...points.map((p) => p.x1))).toBeGreaterThan(view.optimum.x1);
      expect(Math.min(...points.map((p) => p.x2))).toBeLessThan(view.optimum.x2);
      expect(Math.max(...points.map((p) => p.x2))).toBeGreaterThan(view.optimum.x2);
      // Check original values, not the interpolated level stored on each vertex.
      for (const point of points) {
        expect(Math.abs(objective.evaluate(point.x1, point.x2) - level) / (level - view.low)).toBeLessThan(0.2);
      }
    }
  }
});

it("resolves closed Rosenbrock contours around (1, 1) in original function values", () => {
  const view = createTwoParamObjectiveView("rosenbrock");
  expect(view.optimum).toMatchObject({ kind: "point", x1: 1, x2: 1, value: 0, exact: true });
  expect(view.levels[0]).toBe(0.0001);
  for (const segment of view.contours) for (const point of [segment.a, segment.b]) {
    expect(getTwoParamObjective("rosenbrock").evaluate(point.x1, point.x2)).toBeCloseTo(segment.level, 10);
    expect(Math.abs(point.x1)).toBeLessThanOrEqual(5);
    expect(Math.abs(point.x2)).toBeLessThanOrEqual(5);
  }
  const inner = view.contours.filter((segment) => segment.level === 0.0001).flatMap((segment) => [segment.a, segment.b]);
  expect(Math.min(...inner.map((point) => point.x1))).toBeLessThan(1);
  expect(Math.max(...inner.map((point) => point.x1))).toBeGreaterThan(1);
  expect(Math.min(...inner.map((point) => point.x2))).toBeLessThan(1);
  expect(Math.max(...inner.map((point) => point.x2))).toBeGreaterThan(1);
  for (const row of view.grid) {
    const valley = row[16];
    expect(valley.x2).toBe(Math.min(5, valley.x1 ** 2));
    expect(row[0].x2).toBe(-5);
    expect(row.at(-1)!.x2).toBe(5);
  }
});

it("keeps both height scales finite, ordered, and anchored at the same optimum", () => {
  for (const preset of ["rosenbrock", "quadratic", "multimodal"] as const) {
    const view = createTwoParamObjectiveView(preset);
    expect(getTwoParamObjective(preset).evaluate(view.optimum.x1, view.optimum.x2)).toBe(view.optimum.value);
    for (const scale of ["linear", "log"] as const) {
      expect(view.normalize(view.low, scale)).toBe(0);
      expect(view.normalize(view.high, scale)).toBeCloseTo(1, 12);
      const values = [view.low, ...view.levels, view.high].sort((a, b) => a - b).map((value) => view.normalize(value, scale));
      expect(values.every(Number.isFinite)).toBe(true);
      expect(values).toEqual([...values].sort((a, b) => a - b));
    }
    expect(view.normalize(view.low + (view.high - view.low) / 10, "linear")).toBeCloseTo(0.1, 12);
    expect(view.normalize(view.low + view.softening, "log")).toBeGreaterThan(view.normalize(view.low + view.softening, "linear"));
  }
});

it("normalizes every preset and resolves Branin minima and staircase geometry", async () => {
  const { twoParamObjectivePresets, twoParamUnconstrainedOptima } = await import("./twoParamObjectives");
  for (const preset of Object.keys(twoParamObjectivePresets) as (keyof typeof twoParamObjectivePresets)[]) {
    const view = createTwoParamObjectiveView(preset);
    expect(view.low).toBe(0);
    for (const scale of ["linear", "log"] as const) {
      expect(view.normalize(view.low, scale)).toBe(0);
      expect(view.normalize(view.high, scale)).toBeCloseTo(1, 12);
      const values = [view.low, (view.low + view.high) / 2, view.high].map((v) => view.normalize(v, scale));
      expect(values.every(Number.isFinite)).toBe(true);
      expect(values[1]).toBeGreaterThanOrEqual(values[0]);
      expect(values[2]).toBeGreaterThanOrEqual(values[1]);
    }
  }
  const branin = createTwoParamObjectiveView("branin");
  for (const p of twoParamUnconstrainedOptima.branin.points) expect(branin.grid.flat().some((v) => v.x1 === p.x1 && v.x2 === p.x2 && v.objective <= 1e-12)).toBe(true);
  for (const constraint of ["none", "disk", "band", "halfplane"] as const) {
    const view = createTwoParamObjectiveView("staircase", constraint);
    expect(view.stepped).toBe(true);
    expect(view.optimum.kind).toBe("region");
    expect(view.optimum.region!.length).toBeGreaterThan(2);
    expect(view.contours.every(({ a, b }) => a.x1 === b.x1 || a.x2 === b.x2)).toBe(true);
    for (const x of [-0.500001, -0.499999]) expect(view.grid.some((row) => row[0].x1 === x)).toBe(true);
    if (constraint !== "none") {
      expect(view.grid.length).toBeGreaterThan(createTwoParamObjectiveView("staircase").grid.length);
      for (const line of view.boundaries) for (let i = 1; i < line.length; i++) {
        if (line[i - 1].objective !== line[i].objective) {
          expect(Math.hypot(line[i].x1 - line[i - 1].x1, line[i].x2 - line[i - 1].x2)).toBeLessThan(1e-4);
        }
      }
    }
  }
});
