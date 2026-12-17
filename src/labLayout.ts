export const clamp = (v: number) => Math.min(1, Math.max(0, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * clamp(t);
export const ease = (t: number) => t * t * (3 - 2 * t);

const minWidth = 900;
const minHeight = 440;

export const densityPriorLabelOffset = 36;

export function trialSubscript(id: number) {
  return Array.from(String(id), (digit) => "₀₁₂₃₄₅₆₇₈₉"[Number(digit)]).join("");
}

export function labBottomInset(position: number, typeScale: number) {
  const priorInset = densityPriorLabelOffset + 12;
  const sampleInset = 34;
  const nextInputInset = 54;
  const clamped = Math.min(8, Math.max(0, position));
  const base = clamped <= 4 ? 28
    : clamped <= 5 ? 28 + (priorInset - 28) * (clamped - 4)
    : clamped <= 6 ? priorInset + (sampleInset - priorInset) * (clamped - 5)
    : clamped <= 7 ? sampleInset + (nextInputInset - sampleInset) * (clamped - 6)
    : nextInputInset;
  return base * Math.max(1, typeScale);
}

// Each scoring lane owns its title, curve, axis, and tick labels. Wide screens
// use pixel-sized coordinates; narrow screens scale the minimum logical width.
export function labLayout(measuredWidth: number, measuredHeight: number, bottomInset = 70, { fitWidth = false, typeScale = 1 } = {}) {
  // Short viewports need the same logical height for the lanes. Widen the
  // viewBox to match their aspect ratio so SVG scaling fills the plot.
  const widthForAspect = fitWidth && measuredHeight > 0 ? measuredWidth * minHeight / measuredHeight : 0;
  const width = Math.max(minWidth, measuredWidth, widthForAspect);
  const height = Math.max(minHeight, width * measuredHeight / Math.max(1, measuredWidth));
  const minimumPlotHeight = Math.max(260, Math.min(minHeight, measuredWidth * minHeight / minWidth));
  // Reserve physical pixels for axis labels, or the scoring x_next annotation.
  const bottom = height - bottomInset * width / Math.max(1, measuredWidth);
  const lane = bottom / 3;
  const screenScale = Math.max(1, width / Math.max(1, measuredWidth));
  const ui = screenScale * Math.max(0.5, typeScale);
  const laneTitleOffset = Math.min(lane - 32, Math.max(50, 26 + 22 * ui));
  const curveHeight = Math.max(20, lane - Math.max(64, laneTitleOffset + 14));
  return { width, height, minimumPlotHeight, left: 40, right: width - 32, bottom, lane, laneTitleOffset, curveHeight, screenScale };
}

export const pointStyle = (x: number, y: number, color: string, opacity = 1) => ({
  transform: `translate(${x}px, ${y}px)`, color, opacity,
  transition: "color 350ms ease, opacity 200ms ease",
});
