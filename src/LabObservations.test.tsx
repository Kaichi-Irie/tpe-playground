import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import LabObservations from "./LabObservations";
import { labHintElementId } from "./LabHintBubble";
import { labLayout } from "./labLayout";
import { placeObservationLabels, projectObservations } from "./labObservationLayout";
import { useLabStrum, type LabStrum } from "./useLabStrum";
import type { Trial } from "./oneParamTpe";

const layout = labLayout(900, 470);
const trial = (id: number, x: number, y: number): Trial => ({ id, x, y });
const facts = [
  { trial: trial(1, -3, 1), good: true, mixtureWeight: 0.5 },
  { trial: trial(2, 2, 5), good: false, mixtureWeight: 0.25 },
  { trial: trial(3, 0, 0.5), good: true, mixtureWeight: 0.5 },
  { trial: trial(4, 4, 6), good: false, mixtureWeight: 0.25 },
];
const sx = (x: number) => layout.left + (x + 5) / 10 * (layout.right - layout.left);
const sy = (y: number) => layout.bottom - y / 8 * (layout.bottom - 35);
const project = (p: number, observationProgress = (_: number) => 1) => projectObservations({
  facts, goodBase: 200, badBase: 300, observationProgress, sx, sy, p, bottom: layout.bottom,
  project: 1, evaluation: 0, kernelPicking: p === 4, screenScale: 1,
});
const idleStrum = { enabled: false, ripple: null, begin: () => {} };
const render = (overrides: Partial<Parameters<typeof LabObservations>[0]> = {}) => {
  const observations = overrides.observations ?? project(overrides.p ?? 4);
  return renderToStaticMarkup(<svg><LabObservations observations={observations} lane="good"
    labels={placeObservationLabels(observations, layout.width, layout.height, 1)} layout={layout} p={4} stage={4}
    focused={null} guidedTrial={undefined} kernelPicking animating={false} strum={idleStrum}
    onFocus={() => {}} onActivate={() => {}} {...overrides} /></svg>);
};
const ids = (html: string) => Array.from(html.matchAll(/data-observation="(\d+)"/g), ([, id]) => Number(id));

it("renders only its lane's observations in history order with accessible labels", () => {
  expect(ids(render())).toEqual([1, 3]);
  const bad = render({ lane: "bad" });
  expect(ids(bad)).toEqual([2, 4]);
  expect(bad).toContain('aria-label="Observation at x 2.0, f(x) 5.0"');
  expect(bad).toMatch(/class="journey-point-index"[^>]*>2<\/text>/);
  expect(render({ p: 0.5 })).toContain('aria-label="Observation at x -3.0"');
});

it("hides unobserved dots from focus, pointers, and assistive technology", () => {
  const html = render({ observations: project(0.5, (index) => index === 0 ? 0 : 1), p: 0.5, stage: 1 });
  const hidden = html.match(/<g data-observation="1".*?<\/g><\/g>/)?.[0] ?? "";
  expect(hidden).toMatch(/aria-hidden="true"/);
  expect(hidden).toContain("pointer-events:none");
  expect(hidden).toContain('tabindex="-1"');
  expect(hidden).not.toContain("journey-point-index");
  expect(html).toMatch(/data-observation="3" aria-hidden="false"[^]*?tabindex="0"/);
});

it("marks the guided dot as a hint target and dims other dots around a focused one", () => {
  const html = render({ guidedTrial: 3, focused: 1 });
  expect(html.match(/data-guide-target="true"/g)).toHaveLength(1);
  expect(html).toMatch(new RegExp(`data-observation="3"[^]*?data-guide-target="true" aria-describedby="${labHintElementId}"`));
  expect(html).toContain('class="journey-guide-ring"');
  expect(html).not.toMatch(/opacity:0.3/);
  expect(render({ focused: 1 })).toMatch(/opacity:0.3/);
});

it("shows strum targets and the ripple only on the strummed dot", () => {
  const strum = { enabled: true, ripple: { id: 3, key: 2 }, begin: () => {} };
  const html = render({ stage: 5, p: 5, kernelPicking: false, strum });
  expect(html.match(/data-strummable="true"/g)).toHaveLength(2);
  expect(html.match(/journey-observation-hit/g)).toHaveLength(2);
  expect(html.match(/journey-strum-ripple/g)).toHaveLength(1);
  expect(html).toMatch(/data-observation="3"[^]*journey-strum-ripple/);
  const idle = render({ stage: 6, p: 6, kernelPicking: false });
  expect(idle).not.toMatch(/data-strummable|journey-observation-hit/);
});

it("shows the query result for the focused Observe dot", () => {
  expect(render({ stage: 1, p: 1, focused: 3, kernelPicking: false })).toContain("y₃ = 0.5");
  expect(render({ stage: 1, p: 1, focused: null, kernelPicking: false })).not.toContain("journey-query-result");
});

function captureStrum(options: Omit<Parameters<typeof useLabStrum>[0], "stage">) {
  let strum: LabStrum | undefined;
  function Probe() {
    strum = useLabStrum({ ...options, stage: 4 });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return strum!;
}
const pointer = (pointerId: number, clientX: number, clientY = 0, button = 0) => ({
  pointerId, clientX, clientY, button, preventDefault: vi.fn(),
  currentTarget: { setPointerCapture: vi.fn() },
});

it("tracks one pointer across dots in both lanes and releases it on finish", () => {
  const onStrum = vi.fn();
  const dots = [{ id: 1, x: 0, y: 0 }, { id: 2, x: 100, y: 100 }];
  const strum = captureStrum({ enabled: true, dots, hitRadius: 24, toPlot: (x, y) => ({ x, y }), onStrum });
  const down = pointer(7, 0);
  strum.begin(down);
  expect(down.preventDefault).toHaveBeenCalled();
  expect(down.currentTarget.setPointerCapture).toHaveBeenCalledWith(7);
  strum.begin(pointer(8, 100, 100));
  strum.move(pointer(8, 100, 100));
  strum.move(pointer(7, 10));
  strum.move(pointer(7, 100, 100));
  expect(onStrum.mock.calls).toEqual([[1], [2]]);
  strum.finish(pointer(7, 100, 100));
  strum.move(pointer(7, 0));
  expect(onStrum).toHaveBeenCalledTimes(2);
});

it("ignores strums while disabled or from non-primary buttons", () => {
  const onStrum = vi.fn();
  const options = { dots: [{ id: 1, x: 0, y: 0 }], hitRadius: 24, toPlot: (x: number, y: number) => ({ x, y }), onStrum };
  const disabled = captureStrum({ ...options, enabled: false });
  disabled.begin(pointer(1, 0));
  disabled.move(pointer(1, 0));
  const enabled = captureStrum({ ...options, enabled: true });
  enabled.begin(pointer(2, 0, 0, 2));
  enabled.move(pointer(2, 0));
  expect(onStrum).not.toHaveBeenCalled();
  expect(disabled.ripple).toBeNull();
});
