import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import LabDensityLane from "./LabDensityLane";
import { labLayout } from "./labLayout";
import type { useLabDensityPlot } from "./useLabDensityPlot";

const kernel = (id: number) => ({
  kernel: { source: { kind: "observation" as const, trialId: id }, center: { x: 0 }, bandwidths: { x: 1 }, observationWeight: 1, mixtureWeight: 1 },
  id, growth: 1, curve: "M100,-30", area: "M100,-30 Z", peakX: 100, peakY: -30,
});
const plot: ReturnType<typeof useLabDensityPlot> = {
  densityScale: 10, densityVisibility: 1, weighting: 0, stacking: 0, sumVisibility: 0,
  priorAddition: 1, stackLift: 0,
  lanes: { good: { kernels: [kernel(1), kernel(2)], sum: "M0,0", prior: { band: "band", observed: "observed", curve: "prior" } },
    bad: { kernels: [kernel(3)], sum: "M0,0", prior: null } },
};
const props = {
  kind: "good" as const, laneBase: 200, layout: labLayout(900, 440), densityPlot: plot,
  ui: 1, stage: 4, p: 4, project: 1, scoring: 0, evaluation: 0,
  sx: (x: number) => 100 + x * 10, bandwidth: 1, focused: null, fallbackKernelId: 1, active: { params: { x: 2 }, logL: Math.log(2), logG: Math.log(3) },
  onFocus: vi.fn(), onActivate: vi.fn(), children: <circle data-observation="true" />,
};

function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children as ReactNode)];
}

it("keeps collision order, bandwidth, and observations within the translated lane", () => {
  const html = renderToStaticMarkup(<svg><LabDensityLane {...props} /></svg>);
  const labels = [...html.matchAll(/class="journey-kernel-label" x="([^"]+)" y="([^"]+)"/g)];
  expect(labels.map(([, x, y]) => [x, y])).toEqual([["100", "-40"], ["100", "-54"]]);
  expect(html).toContain('transform="translate(0, 200)"');
  expect(html).toContain('class="journey-bandwidth"');
  expect(html).toContain('class="density-line"');
  expect(html.indexOf('class="density-line"')).toBeLessThan(html.indexOf('data-observation="true"'));
});

it("moves a colliding label sideways when it cannot rise near the top", () => {
  const html = renderToStaticMarkup(<svg><LabDensityLane {...props} layout={labLayout(360, 440)} laneBase={30} /></svg>);
  const labels = [...html.matchAll(/class="journey-kernel-label" x="([^"]+)" y="([^"]+)"/g)];
  expect(labels.map(([, x, y]) => [x, y])).toEqual([["100", "-12"], ["80", "-12"]]);
});

it("skips the bandwidth endpoint and probe x coordinates outside their stages", () => {
  const sx = vi.fn((x: number) => 100 + x * 10);
  renderToStaticMarkup(<svg><LabDensityLane {...props} sx={sx} /></svg>);
  expect(sx.mock.calls.filter(([x]) => x === 1)).toHaveLength(1);
  expect(sx.mock.calls.filter(([x]) => x === 2)).toHaveLength(0);
  sx.mockClear();
  renderToStaticMarkup(<svg><LabDensityLane {...props} sx={sx} stage={7} /></svg>);
  expect(sx.mock.calls.filter(([x]) => x === 1)).toHaveLength(0);
  expect(sx.mock.calls.filter(([x]) => x === 2)).toHaveLength(1);
});

it("preserves focus, click and keyboard handling on kernel hit targets", () => {
  const onFocus = vi.fn(), onActivate = vi.fn();
  const hit = elements(LabDensityLane({ ...props, onFocus, onActivate })).find((element) => element.props.className === "journey-kernel-hit")!;
  const stopPropagation = vi.fn(), preventDefault = vi.fn();
  (hit.props.onFocus as () => void)();
  (hit.props.onMouseLeave as () => void)();
  (hit.props.onClick as (event: object) => void)({ stopPropagation });
  (hit.props.onKeyDown as (event: object) => void)({ key: " ", stopPropagation, preventDefault });
  (hit.props.onKeyDown as (event: object) => void)({ key: "Tab", stopPropagation, preventDefault });
  expect(onFocus.mock.calls).toEqual([[1], [null]]);
  expect(onActivate.mock.calls).toEqual([[1], [1]]);
  expect(stopPropagation).toHaveBeenCalledTimes(2);
  expect(preventDefault).toHaveBeenCalledTimes(1);
  expect(hit.props.tabIndex).toBe(0);
});

it.each([3, 4, 5, 7, 8])("retains stage %i visibility and targets", (stage) => {
  const html = renderToStaticMarkup(<svg><LabDensityLane {...props} stage={stage} /></svg>);
  expect(html.includes('class="journey-kernel-hit"')).toBe(stage === 4 || stage === 5);
  expect(html.includes('class="journey-bandwidth"')).toBe(stage === 4);
  expect(html.includes('class="journey-inspection-probe"')).toBe(stage === 7);
  expect(html).toContain(`<g class="journey-good" opacity="1" aria-hidden="${stage < 4 || stage === 8}"`);
});

it.each([["good", -20], ["bad", -30]] as const)("places the %s probe at its density", (kind, y) => {
  const html = renderToStaticMarkup(<svg><LabDensityLane {...props} kind={kind} stage={7} p={7} /></svg>);
  const lineY = html.match(/x1="120" x2="120" y1="0" y2="([^"]+)" class="journey-probe"/)?.[1];
  const circleY = html.match(/cx="120" cy="([^"]+)"/)?.[1];
  expect(Number(lineY)).toBeCloseTo(y);
  expect(Number(circleY)).toBeCloseTo(y);
});
