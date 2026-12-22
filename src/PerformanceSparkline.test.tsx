import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PerformanceSparkline, PerformanceSummary } from "./PerformanceSparkline";
import type { TwoParamTrial } from "./twoParamProblem";

const trial = (id: number, value: number, violation = 0): TwoParamTrial => ({ id, x1: 0, x2: 0, value, constraints: [], violation });
const render = (trials: TwoParamTrial[], comparedTrials: { id: "gp"; trials: TwoParamTrial[] }[] = [], randomTrials: TwoParamTrial[] = []) => renderToStaticMarkup(<PerformanceSparkline sampler="tpe" trials={trials} comparedTrials={comparedTrials} randomTrials={randomTrials} />);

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
