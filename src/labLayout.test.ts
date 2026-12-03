import { expect, it } from "vitest";
import { densityPriorLabelOffset, labBottomInset, labLayout } from "./labLayout";

const phonePlotFloor = labLayout(375, 0).minimumPlotHeight;

it("keeps the minimum plot height at 260 px on a small phone", () => {
  expect(labLayout(375, 550).minimumPlotHeight).toBe(260);
});

it.each([[1280, 504, 1], [1440, 675, 1.083], [390, 550, 0.833], [844, 230, 0.812]])(
  "clears the Density prior, Sample ticks, and x_next at %i × %i",
  (width, height, typeScale) => {
    for (const [stage, labelBottom] of [[5, densityPriorLabelOffset + 6], [6, 29], [7, 46], [8, 46]]) {
      const layout = labLayout(width, height, labBottomInset(stage, typeScale), { fitWidth: true });
      const ui = layout.width / width * typeScale;
      expect(layout.bottom + labelBottom * ui).toBeLessThan(layout.height);
    }
  },
);

it("uses the width of a short landscape plot while keeping three scoring lanes", () => {
  const width = 820;
  const height = 240;
  const typeScale = 0.812;
  const layout = labLayout(width, height, labBottomInset(7, typeScale), { fitWidth: true, typeScale });
  const scale = width / layout.width;
  expect(layout.height * scale).toBeCloseTo(height);
  expect(layout.curveHeight * scale).toBeGreaterThan(20);
  expect((layout.height - layout.bottom) * scale).toBeCloseTo(54);
});

it.each([[1280, 530, 1], [1440, 710, 1.08], [390, 610, 0.833], [844, 240, 0.812], [844, 180, 0.812]])(
  "clears the lane titles and curve peaks in Density and Sample at %i × %i",
  (width, height, typeScale) => {
    for (const stage of [5, 6]) {
      const layout = labLayout(width, height, labBottomInset(stage, typeScale), { fitWidth: true, typeScale });
      const ui = Math.max(1, layout.width / width) * typeScale;
      const peak = layout.lane - layout.curveHeight;
      expect(layout.laneTitleOffset).toBeGreaterThanOrEqual(Math.max(50, 26 + 22 * ui));
      expect(peak - layout.laneTitleOffset).toBeGreaterThanOrEqual(14 - 1e-9);
      expect(layout.curveHeight).toBeGreaterThan(20);
    }
  },
);

it("reclaims Sample space and interpolates into the larger x_next inset", () => {
  expect(labBottomInset(6, 1)).toBe(34);
  expect(labBottomInset(6.5, 1)).toBe(44);
  expect(labBottomInset(7, 1)).toBe(54);
  expect(labBottomInset(8, 1)).toBe(54);
});

it.each([[1939, 300], [1440, 420], [900, 440], [390, 320], [844, 180], [375, phonePlotFloor]])(
  "reserves room for all three scoring lanes at %i × %i",
  (width, height) => {
    const layout = labLayout(width, height);
    expect(layout.height).toBeGreaterThanOrEqual(440);
    expect((layout.height - layout.bottom) * width / layout.width).toBeCloseTo(70, 10);
    for (let row = 0; row < 3; row++) {
      const title = row * layout.lane + layout.laneTitleOffset;
      const baseline = (row + 1) * layout.lane;
      const peak = baseline - layout.curveHeight;
      expect(title - 26).toBeGreaterThanOrEqual(row * layout.lane + 23);
      expect(peak - title).toBeCloseTo(14, 10);
      expect(baseline + 49).toBeLessThan(layout.height);
    }
  },
);
