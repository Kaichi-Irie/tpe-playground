import { describe, expect, it } from "vitest";
import { confidenceBandPath, plotLine, posteriorPath } from "./play2dPaths";

const identity = (value: number) => value;

describe("Play 2D paths", () => {
  it("formats line points in order with scaled and rounded endpoints", () => {
    expect(plotLine([0, 1, 2], [1, 2, 3], (x) => x + 0.125, (y) => y * 2))
      .toBe("M0.13,2.00 L1.13,4.00 L2.13,6.00");
    expect(plotLine([], [], identity, identity)).toBe("");
    expect(plotLine([1], [2], identity, identity)).toBe("M1.00,2.00");
  });

  it("uses local tangents through posterior points, including endpoints", () => {
    expect(posteriorPath([0, 3, 6], [0, 3, 0], identity, identity))
      .toBe("M0.00,0.00 C1.00,0.50 2.00,3.00 3.00,3.00 C4.00,3.00 5.00,0.50 6.00,0.00");
    expect(posteriorPath([], [], identity, identity)).toBe("");
    expect(posteriorPath([1], [2], identity, identity)).toBe("M1.00,2.00");
    expect(posteriorPath([0, 3], [0, 6], identity, identity))
      .toBe("M0.00,0.00 C1.00,1.00 2.00,5.00 3.00,6.00");
  });

  it("traces the upper and reversed lower bounds and closes the band", () => {
    expect(confidenceBandPath([0, 1, 2], [3, 4, 5], [0, 1, 2], identity, identity))
      .toBe("M0.00,3.00 L1.00,4.00 L2.00,5.00 L2.00,2.00 L1.00,1.00 L0.00,0.00 Z");
    expect(confidenceBandPath([], [], [], identity, identity)).toBe("");
    expect(confidenceBandPath([1], [2], [0], identity, identity)).toBe("M1.00,2.00 L1.00,0.00 Z");
  });
});
