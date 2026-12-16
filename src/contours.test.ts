import { expect, it } from "vitest";
import { objectiveContours, scalarContours } from "./contours";

it("preserves level, triangle, and edge order at half-open crossings", () => {
  const grid = [0, 1].map((x1) => [0, 1].map((x2) => ({ x1, x2, objective: x1 + x2 })));
  expect(scalarContours(grid, [1, 0.5, 2, 0], (point) => point.objective)).toEqual([
    { level: 1, a: { x1: 1, x2: 0 }, b: { x1: 0.5, x2: 0.5 } },
    { level: 1, a: { x1: 0.5, x2: 0.5 }, b: { x1: 0, x2: 1 } },
    { level: 0.5, a: { x1: 0.5, x2: 0 }, b: { x1: 0.25, x2: 0.25 } },
    { level: 0.5, a: { x1: 0.25, x2: 0.25 }, b: { x1: 0, x2: 0.5 } },
  ]);
  expect(objectiveContours(grid, [1])).toEqual([
    { level: 1, a: { x1: 1, x2: 0, objective: 1 }, b: { x1: 0.5, x2: 0.5, objective: 1 } },
    { level: 1, a: { x1: 0.5, x2: 0.5, objective: 1 }, b: { x1: 0, x2: 1, objective: 1 } },
  ]);
});

it("filters coincident crossings while retaining a contour edge at the level", () => {
  const grid = [
    [{ x1: 0, x2: 0, value: 0 }, { x1: 0, x2: 1, value: 1 }],
    [{ x1: 1, x2: 0, value: 1 }, { x1: 1, x2: 1, value: 1 }],
  ];
  expect(scalarContours(grid, [1], (point) => point.value)).toEqual([
    { level: 1, a: { x1: 1, x2: 0 }, b: { x1: 1, x2: 1 } },
    { level: 1, a: { x1: 1, x2: 1 }, b: { x1: 0, x2: 1 } },
  ]);
});

it("interpolates contour crossings on a plane without degenerate segments", () => {
  const grid = Array.from({ length: 3 }, (_, x1) => Array.from({ length: 3 }, (_, x2) => ({ x1, x2, objective: x1 + x2 })));
  const segments = objectiveContours(grid, [0, 0.5, 1, 2, 3.5, 4, 5]);
  expect(segments.length).toBeGreaterThan(0);
  for (const { level, a, b } of segments) {
    expect(a.x1 + a.x2).toBeCloseTo(level, 12);
    expect(b.x1 + b.x2).toBeCloseTo(level, 12);
    expect(a).not.toEqual(b);
    for (const point of [a, b]) expect(Object.values(point).every(Number.isFinite)).toBe(true);
  }
  expect(segments.some((segment) => segment.level === 5)).toBe(false);
});

it("handles constant cells and retains isolated contours inside a bowl", () => {
  const grid = Array.from({ length: 3 }, (_, i) => Array.from({ length: 3 }, (_, j) => ({ x1: i - 1, x2: j - 1, objective: (i - 1) ** 2 + (j - 1) ** 2 })));
  const segments = objectiveContours(grid, [0.5]);
  expect(segments.length).toBeGreaterThan(0);
  for (const { a, b } of segments) for (const point of [a, b]) {
    expect(Math.abs(point.x1)).toBeLessThan(1);
    expect(Math.abs(point.x2)).toBeLessThan(1);
  }
  expect(objectiveContours(grid.map((row) => row.map((point) => ({ ...point, objective: 1 }))), [1])).toEqual([]);
});

it("extracts contours from an arbitrary scalar field", () => {
  const grid = [0, 1].map((x1) => [0, 1].map((x2) => ({ x1, x2, density: 2 * x1 - x2 })));
  const segments = scalarContours(grid, [0.5, 1.5], (point) => point.density);
  expect(new Set(segments.map(({ level }) => level))).toEqual(new Set([0.5, 1.5]));
  for (const { level, a, b } of segments) {
    expect(2 * a.x1 - a.x2).toBeCloseTo(level);
    expect(2 * b.x1 - b.x2).toBeCloseTo(level);
  }
  expect(scalarContours(grid, [0, 1, 2], () => 1)).toEqual([]);
  expect(scalarContours([], [1], () => 1)).toEqual([]);
});
