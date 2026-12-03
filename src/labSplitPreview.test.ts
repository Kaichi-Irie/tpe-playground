import { expect, it } from "vitest";
import { computeSplitPreview, didSplitPreviewChange } from "./labSplitPreview";

const trials = [9, 2, 4, 0].map((y, id) => ({ id, x: id - 2, y }));

it("snaps to the nearest exact rank midpoint in unsorted trials", () => {
  expect(computeSplitPreview(trials, 3)).toEqual({ threshold: 3, gamma: 0.5, goodCount: 2, badCount: 2 });
  expect(computeSplitPreview(trials, 2)?.threshold).toBe(1);
  expect(computeSplitPreview(trials, 2.01)?.threshold).toBe(3);
  expect(computeSplitPreview(trials, 100)?.threshold).toBe(6.5);
});

it("preserves the exact good count even when the rank fraction rounds up", () => {
  const history = Array.from({ length: 25 }, (_, id) => ({ id, x: 0, y: id }));
  for (let count = 1; count < history.length; count++) {
    const preview = computeSplitPreview(history, count - 0.5)!;
    expect(preview.threshold).toBe(count - 0.5);
    expect(preview.goodCount).toBe(count);
    expect(preview.goodCount + preview.badCount).toBe(history.length);
  }
});

it("returns null for insufficient trials and non-finite heights or objectives", () => {
  expect(computeSplitPreview([], 1)).toBeNull();
  expect(computeSplitPreview(trials.slice(0, 1), 1)).toBeNull();
  for (const height of [NaN, Infinity, -Infinity]) {
    expect(computeSplitPreview(trials, height)).toBeNull();
  }
  expect(computeSplitPreview([{ id: 4, x: 0, y: NaN }, ...trials], 1)).toBeNull();
});

it("signals the first valid preview and each crossing, while ignoring movement within a rank", () => {
  const first = computeSplitPreview(trials, 1);
  const sameRank = computeSplitPreview(trials, 2);
  const nextRank = computeSplitPreview(trials, 2.01);
  expect(didSplitPreviewChange(null, null)).toBe(false);
  expect(didSplitPreviewChange(null, first)).toBe(true);
  expect(didSplitPreviewChange(first, sameRank)).toBe(false);
  expect(didSplitPreviewChange(sameRank, nextRank)).toBe(true);
  expect(didSplitPreviewChange(nextRank, first)).toBe(true);
  expect(didSplitPreviewChange(nextRank, null)).toBe(false);
});
