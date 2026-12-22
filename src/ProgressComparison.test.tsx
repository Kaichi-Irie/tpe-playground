import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import * as objectives from "./objectives";
import { defaults, runSearch } from "./oneParamTpe";
import { ComparisonPanel, ProgressComparison } from "./ProgressComparison";
import { ProgressPlot } from "./ProgressPlot";
import { emptyOneParamRandomPlayback, moveOneParamRandomPlayback } from "./randomBaseline";
import { clickButton, findElements, propsOf, renderStatefully } from "./testRender";

vi.mock("react", { spy: true });

type PanelProps = Parameters<typeof ComparisonPanel>[0];

const objectivePreset = "multimodal";
const tpeTrials = runSearch(42, 5, 0, { ...defaults, objectivePreset }).trials;
const randomTrials = moveOneParamRandomPlayback(emptyOneParamRandomPlayback(), 5, 42, objectivePreset).trials;
const panelProps: PanelProps = { trials: tpeTrials, currentLabel: "TPE", currentSampler: "tpe", comparedTrials: [{ id: "random", trials: randomTrials }], minimum: 1 };
const comparisonProps = {
  trials: tpeTrials, objectivePreset, currentSampler: "tpe", currentLabel: "TPE",
  comparedTrials: [{ id: "random", trials: randomTrials }], compare: ["random"], onCompareChange: () => {},
} as const;

const plotOf = (props: Partial<PanelProps> = {}) =>
  propsOf(renderStatefully(() => ComparisonPanel({ ...panelProps, ...props }))(), ProgressPlot);
const row = (html: string, id: string) => html.match(new RegExp(`<tr data-series-id="${id}".*?</tr>`))?.[0];
const focusButton = (label: string) => `title="Switch main view to ${label}"`;

it("orders the current, alternate and compared runs in one series list", () => {
  const { series } = plotOf({
    alternate: { label: "Filling off", trials: tpeTrials },
    comparedTrials: [{ id: "gp", trials: tpeTrials }, { id: "random", trials: randomTrials }, { id: "cmaes", trials: tpeTrials }],
  });
  expect(series.map(({ id, role, label, colorToken, colorName, line }) => [id, role, label, colorToken, colorName, line])).toEqual([
    ["tpe", "current", "TPE", "--sampler-tpe", "blue", "solid"],
    ["alternate-filling", "alternate", "Filling off", "--acquisition", "purple", "dotted"],
    ["gp", "comparison", "GP", "--sampler-gp", "purple", "solid"],
    ["random", "comparison", "Random", "--sampler-random", "gray", "dashed"],
    ["cmaes", "comparison", "CMA-ES", "--sampler-cmaes", "green", "solid"],
  ]);
});

it("derives each series from its own trials, up to the current run's length", () => {
  const values = (...ys: number[]) => ys.map((y, index) => ({ id: index + 1, x: 0, y }));
  const props = { trials: values(4, 3), comparedTrials: [{ id: "gp" as const, trials: values(2, 3, 1) }], minimum: 1 };
  expect(plotOf(props)).toMatchObject({ curve: "step", metricLabel: "Rel. gap", series: [
    { values: [3, 2], bestValues: [4, 3] },
    { values: [1, 1], bestValues: [2, 2] },
  ] });
  expect(plotOf({ ...props, minimum: 2, relative: false })).toMatchObject({ metricLabel: "Gap", series: [{ values: [2, 1] }, { values: [0, 0] }] });
});

it.each([
  ["Random only", "tpe", "blue"],
  ["Random only", "gp", "purple"],
  ["CMA-ES", "cmaes", "green"],
  ["Random", "random", "gray"],
] as const)("colors the current %s run from the %s sampler", (currentLabel, currentSampler, color) => {
  const html = renderToStaticMarkup(<ComparisonPanel {...panelProps} currentLabel={currentLabel} currentSampler={currentSampler} comparedTrials={[]} />);
  expect(row(html, currentSampler)).toContain(`data-role="current" data-current="true" style="--series-color:var(--sampler-${currentSampler})"`);
  expect(html).toContain(`Best so far: ${currentLabel}`);
  // The main view stays solid even for Random, which is dashed when compared.
  expect(html).toContain(`${currentLabel} is solid ${color}.`);
});

it("shows only the current objective and gap when nothing is compared", () => {
  const html = renderToStaticMarkup(<ComparisonPanel {...panelProps} trials={[{ id: 1, x: 0, y: 3 }]} comparedTrials={[]} />);
  expect(html.match(/<tr data-series-id/g)).toHaveLength(1);
  expect(html).not.toContain("Random");
  expect(html).toContain("Best f(x)");
  expect(html).toContain("Rel. gap");
  expect(row(html, "tpe")).toContain('<td class="comparison-num">3.000</td><td class="comparison-num">2.000</td>');
});

it("places comparison controls inside the panel when supplied", () => {
  const html = renderToStaticMarkup(<ProgressComparison {...comparisonProps} />);
  expect(html).toContain('aria-label="Samplers shown"');
  expect(html).toMatch(/aria-pressed="true" aria-disabled="true" data-current="true" style="--compare-color:var\(--sampler-tpe\)" title="Shown in main view">/);
  expect(html).toMatch(/class="compare-chip" aria-pressed="true"><i aria-hidden="true" class="compare-swatch is-dashed"[^>]*><\/i>Random<\/button>/);
  expect(html).toMatch(/class="compare-chip" aria-pressed="false"><i aria-hidden="true" class="compare-swatch"[^>]*><\/i>GP<\/button>/);
  expect(renderToStaticMarkup(<ComparisonPanel {...panelProps} />)).not.toContain("compare-chip");
});

it("renders a synchronized comparison with no results before evaluation", () => {
  const html = renderToStaticMarkup(<ProgressComparison {...comparisonProps} trials={[]} comparedTrials={[{ id: "random", trials: [] }]} />);
  expect(html).toContain("Best so far: TPE versus Random");
  expect(row(html, "random")).toContain('<td class="comparison-num">—</td>');
  expect(html).toContain("Play or step forward");
  expect(html).toContain("to compare progress.");
  expect(html).toContain("Average regret");
  expect(html).toContain("Comparison metric");
  expect(html).toContain('aria-label="About Best so far"');
  expect(html).toContain("Lower is better");
});

it("renders nothing and finds no minimum while closed", () => {
  const findMinimum = vi.spyOn(objectives, "findObjectiveMinimum");
  try {
    expect(renderToStaticMarkup(<ProgressComparison {...comparisonProps} active={false} />)).toBe("");
    expect(findMinimum).not.toHaveBeenCalled();
    expect(renderToStaticMarkup(<ProgressComparison {...comparisonProps} active />)).toContain("Best so far: TPE versus Random");
    expect(findMinimum).toHaveBeenCalledExactlyOnceWith(objectivePreset);
  } finally { findMinimum.mockRestore(); }
});

it("unmounts the plot while closed and keeps the selected metric for reopening", () => {
  let active = true;
  const render = renderStatefully(() => ComparisonPanel({ ...panelProps, active }));
  const plots = () => findElements(render(), ({ type }) => type === ProgressPlot);
  expect(propsOf(render(), ProgressPlot).title).toBe("Best so far");
  clickButton(render(), "Average regret");
  expect(propsOf(render(), ProgressPlot)).toMatchObject({ title: "Average regret", curve: "line", metricLabel: "Avg regret" });
  active = false;
  expect(plots()).toHaveLength(0);
  active = true;
  expect(plots()).toHaveLength(1);
  expect(propsOf(render(), ProgressPlot).title).toBe("Average regret");
});

it("offers a focus button for every compared run but not the current or alternate run", () => {
  const onFocusSampler = vi.fn();
  const props: PanelProps = {
    ...panelProps, onFocusSampler, alternate: { label: "Filling off", trials: tpeTrials },
    comparedTrials: [{ id: "random", trials: randomTrials }, { id: "gp", trials: tpeTrials }],
  };
  const html = renderToStaticMarkup(<ComparisonPanel {...props} />);
  expect(html).toContain("Best so far: TPE, Filling off, Random, GP");
  expect(html.match(/class="comparison-focus-button"/g)).toHaveLength(2);
  expect(row(html, "random")).toContain(focusButton("Random"));
  expect(row(html, "gp")).toContain(focusButton("GP"));
  plotOf(props).series.forEach(({ onSelect }) => onSelect?.());
  expect(onFocusSampler.mock.calls).toEqual([["random"], ["gp"]]);
  expect(renderToStaticMarkup(<ComparisonPanel {...panelProps} />)).not.toContain("comparison-focus-button");
});

it("compares a focused Random run with TPE", () => {
  const html = renderToStaticMarkup(<ProgressComparison {...comparisonProps} trials={randomTrials} currentSampler="random" currentLabel="Random"
    comparedTrials={[{ id: "tpe", trials: tpeTrials }]} compare={["tpe"]} onFocusSampler={() => {}} />);
  expect(html).toContain("Best so far: Random versus TPE");
  expect(html).toContain("Random is solid gray. TPE is solid blue.");
  expect(row(html, "random")).toContain('Random<span class="comparison-viewing-tag">Viewing</span>');
  expect(html).toContain(focusButton("TPE"));
  expect(html).not.toContain(focusButton("Random"));
});

it.each([false, true])("uses feasible metrics when constrained (alternate run: %s)", (hasAlternate) => {
  const trials = randomTrials.map((trial, index) => ({ ...trial, feasible: index > 1 }));
  const html = renderToStaticMarkup(<ComparisonPanel {...panelProps} trials={trials} minimum={0} relative={false} constrained
    alternate={hasAlternate ? { label: "Filling off", trials } : undefined}
    comparedTrials={[{ id: "random", trials }]} compareControls={{ page: "play-2d", selected: ["random"], onChange: () => {} }} />);
  expect(html).toContain("Feasible</th>");
  expect(html).toContain(">∞</text>");
  expect(html).not.toContain("Average regret");
  expect(html).toContain('disabled="" title="GP does not support constraints"');
  expect(html).toContain(hasAlternate ? "Best so far: TPE, Filling off, Random" : "Best so far: TPE versus Random");
  for (const id of hasAlternate ? ["tpe", "alternate-filling", "random"] : ["tpe", "random"]) {
    expect(row(html, id)).toContain('<td class="comparison-num">3 / 5</td>');
  }
  if (!hasAlternate) expect(row(html, "alternate-filling")).toBeUndefined();
});
