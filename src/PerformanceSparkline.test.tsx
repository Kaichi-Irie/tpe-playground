import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PerformanceSparkline, PerformanceSummary } from "./PerformanceSparkline";
import type { SamplerId } from "./samplers";
import type { TwoParamTrial } from "./twoParamProblem";

const trial = (id: number, value: number, violation = 0): TwoParamTrial => ({ id, x1: 0, x2: 0, value, constraints: [], violation });
const render = (trials: TwoParamTrial[], comparedTrials: { id: SamplerId; trials: TwoParamTrial[] }[] = [], randomTrials: TwoParamTrial[] = [], sampler: SamplerId = "tpe") => renderToStaticMarkup(<PerformanceSparkline sampler={sampler} trials={trials} comparedTrials={comparedTrials} randomTrials={randomTrials} />);
const strokes = (html: string) => [...html.matchAll(/stroke="var\((--sampler-[a-z]+)\)"/g)].map(([, token]) => token);

describe("PerformanceSparkline", () => {
  it("starts at the first feasible trial and keeps best values through gaps", () => {
    const html = render([trial(1, 1, 1), trial(2, 4), trial(3, 0, 1), trial(4, 2)]);
    expect(html).toContain('d="M 26 2 H 50 V 2 H 74 V 24"');
  });
  it("clamps comparison and random histories to the active count", () => {
    const html = render([trial(1, 4), trial(2, 3)], [{ id: "gp", trials: [trial(1, 5), trial(2, 2), trial(3, -100)] }], [trial(1, 6), trial(2, 1), trial(3, -200)]);
    expect(html).toContain('stroke-dasharray="3 2"');
    expect(html).toContain('d="M 2 2 H 74 V 24"');
    expect(html.indexOf("--sampler-random")).toBeLessThan(html.indexOf("--sampler-tpe"));
  });
  it("dashes Random passed as a compared run and paints it before the focused sampler", () => {
    const random = [trial(1, 6), trial(2, 1), trial(3, -200)];
    const html = render([trial(1, 4), trial(2, 3)], [{ id: "gp", trials: [trial(1, 5), trial(2, 2)] }, { id: "random", trials: random }]);
    expect(strokes(html)).toEqual(["--sampler-gp", "--sampler-random", "--sampler-tpe"]);
    expect(html.match(/stroke-dasharray="3 2"/g)).toHaveLength(1);
    expect(html).toMatch(/d="M 2 2 H 74 V 24" fill="none" stroke="var\(--sampler-random\)"[^>]*stroke-dasharray="3 2"/);
    // The legacy prop never duplicates a compared Random run.
    expect(strokes(render([trial(1, 4), trial(2, 3)], [{ id: "random", trials: random }], random))).toEqual(["--sampler-random", "--sampler-tpe"]);
  });
  it("draws a focused Random run solid without a duplicate baseline", () => {
    const random = [trial(1, 6), trial(2, 1)];
    const html = render(random, [{ id: "tpe", trials: [trial(1, 4), trial(2, 3)] }], random, "random");
    expect(strokes(html)).toEqual(["--sampler-tpe", "--sampler-random"]);
    expect(html).not.toContain("stroke-dasharray");
  });
  it("renders empty, infeasible, single and constant runs safely on the server", () => {
    expect(render([])).not.toContain("<path");
    expect(render([trial(1, 1, 1)])).not.toContain("<path");
    expect(render([trial(1, 7)])).toContain('d="M 38 13 h 0.01"');
    expect(render([trial(1, 7), trial(2, 7)])).toContain('d="M 2 13 H 74 V 13"');
    expect(render([])).toContain('aria-hidden="true"');
  });
});

it("names the focus and comparison runs and hides an empty sparkline", () => {
  const props = { bestValue: "—", sampler: "gp", comparedTrials: [], compare: ["tpe", "random"] } as const;
  const html = renderToStaticMarkup(<PerformanceSummary {...props} trials={[]} />);
  expect(html).toContain("Viewing GP · Comparing with TPE, Random");
  expect(html).toContain("Performance");
  expect(html).not.toContain("· vs");
  expect(html).toContain("performance-chevron");
  expect(html).not.toContain("<svg");
  const run = renderToStaticMarkup(<PerformanceSummary {...props} trials={[{ id: 1, x: 0, y: 1 }]} />);
  expect(run).toContain("--sampler-gp");
});

it("names a focused Random run compared with TPE", () => {
  const html = renderToStaticMarkup(<PerformanceSummary bestValue="1.000" sampler="random" compare={["tpe"]} trials={[{ id: 1, x: 0, y: 1 }]} comparedTrials={[{ id: "tpe", trials: [{ id: 1, x: 0, y: 2 }] }]} />);
  expect(html).toContain("Viewing Random · Comparing with TPE");
  expect(strokes(html)).toEqual(["--sampler-tpe", "--sampler-random"]);
  expect(html).not.toContain("stroke-dasharray");
});
