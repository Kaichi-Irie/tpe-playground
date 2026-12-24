import { expect, it } from "vitest";
import { createPotentialNormalizer, tpePotential } from "./tpePotential";

it("negates log-ratio values without producing negative zero", () => {
  expect(tpePotential(2.5)).toBe(-2.5);
  expect(tpePotential(-1.25)).toBe(1.25);
  expect(Object.is(tpePotential(0), 0)).toBe(true);
});

it("normalizes potential symmetrically around zero on a signed log1p scale", () => {
  const normalize = createPotentialNormalizer(-4, 4);
  expect(normalize(0)).toBe(0);
  expect(normalize(4)).toBeCloseTo(-1);
  expect(normalize(-4)).toBeCloseTo(1);
  expect(normalize(1)).toBeCloseTo(-normalize(-1));
  expect(normalize(2)).toBeLessThan(normalize(1));
  expect(normalize(-2)).toBeGreaterThan(normalize(-1));
});

it("preserves visibility of the smaller side without exaggerating tiny noise", () => {
  const skewed = createPotentialNormalizer(-40, 3);
  // log1p(3) / log1p(40) ≈ 0.373, keeping the attractive well well above contour thresholds.
  expect(skewed(3)).toBeCloseTo(-Math.log1p(3) / Math.log1p(40));
  expect(skewed(-40)).toBeCloseTo(1);

  const mostlyAttractive = createPotentialNormalizer(-0.05, 5);
  expect(mostlyAttractive(-0.05)).toBeLessThan(0.03);
  expect(mostlyAttractive(5)).toBeCloseTo(-1);
});

it("handles flat-zero and non-finite inputs safely", () => {
  const flat = createPotentialNormalizer(0, 0);
  expect(flat(0)).toBe(0);
  expect(flat(Infinity)).toBe(-1);
  expect(flat(-Infinity)).toBe(1);
  expect(flat(Number.NaN)).toBe(0);
});
