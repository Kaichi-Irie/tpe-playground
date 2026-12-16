import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { defaults, runSearch, trialLimit } from "./oneParamTpe";
import { ComparisonPanel, ProgressComparison } from "./ProgressComparison";

it.each([0, 5])("labels default Play 2D performance as TPE at trial %i", (step) => {
  const seed = 42;
  const objectivePreset = "multimodal";
  const run = runSearch(seed, step, 0, { ...defaults, objectivePreset });
  const html = renderToStaticMarkup(<ProgressComparison {...run} randomOnly={false} seed={seed} objectivePreset={objectivePreset} />);
  expect(html).toContain('class="comparison-tpe" data-current="true"><i aria-hidden="true"></i>TPE');
  expect(html).toContain("Best so far: TPE versus Random search");
});

it("labels Play 2D performance as random only when configured for random search with no TPE proposals", () => {
  const seed = 42;
  const objectivePreset = "multimodal";
  const run = runSearch(seed, 12, 0, { ...defaults, startupTrials: trialLimit, objectivePreset });
  const html = renderToStaticMarkup(<ProgressComparison {...run} randomOnly seed={seed} objectivePreset={objectivePreset} />);
  expect(html).toContain('class="comparison-tpe" data-current="true"><i aria-hidden="true"></i>Random only');
  expect(html).toContain("Best so far: Random only versus Random search");
  expect(html).toContain("Random only is solid blue.");
});

it("keeps the Play 2D TPE label when the current setting changes to random only after a TPE proposal", () => {
  const seed = 42;
  const objectivePreset = "multimodal";
  const run = runSearch(seed, 12, 0, { ...defaults, objectivePreset });
  const html = renderToStaticMarkup(<ProgressComparison {...run} randomOnly seed={seed} objectivePreset={objectivePreset} />);
  expect(html).toContain('class="comparison-tpe" data-current="true"><i aria-hidden="true"></i>TPE');
});

it.each([
  ["Current run", "cmaes", "cmaes", "green"],
  ["CMA-ES", undefined, "tpe", "blue"],
] as const)("colors the %s series from the sampler ID", (currentLabel, currentSampler, sampler, color) => {
  const html = renderToStaticMarkup(<ComparisonPanel trials={[]} randomTrials={[]} minimum={1} currentLabel={currentLabel} currentSampler={currentSampler} />);
  expect(html).toContain(`data-sampler="${sampler}" style="--comparison-current:var(--sampler-${sampler})"`);
  expect(html).toContain(`${currentLabel} is solid ${color}.`);
});

it.each(["GP", "Random only"])("renders the Play 2D %s performance series in purple", (currentLabel) => {
  const html = renderToStaticMarkup(<ProgressComparison trials={[{ id: 1, x: 0, y: 3 }]}
    currentSampler="gp" currentLabel={currentLabel} randomOnly={currentLabel === "Random only"} seed={42} objectivePreset="multimodal" />);
  expect(html).toContain('data-sampler="gp" style="--comparison-current:var(--sampler-gp)"');
  expect(html).toContain(`${currentLabel} is solid purple.`);
});

it("hides Random and shows the current objective and gap in the scoreboard", () => {
  const html = renderToStaticMarkup(<ComparisonPanel trials={[{ id: 1, x: 0, y: 3 }]} randomTrials={[{ id: 1, x: 0, y: 5 }]} minimum={1} currentLabel="TPE" showRandom={false} />);
  expect(html).toContain("Best so far: TPE");
  expect(html).not.toContain("Random search");
  expect(html).not.toContain("random-progress-line");
  expect(html).toContain("Best f(x)");
  expect(html).toContain("Rel. gap");
  expect(html).toContain('class="comparison-num">3.000</td>');
  expect(html).toContain('class="comparison-num">2.000</td>');
  const empty = renderToStaticMarkup(<ComparisonPanel trials={[]} randomTrials={[]} minimum={1} currentLabel="TPE" />);
  expect(empty).toContain('class="comparison-num">—</td>');
});

it("places comparison controls inside the panel when supplied", () => {
  const html = renderToStaticMarkup(<ProgressComparison trials={[]} randomOnly={false} seed={42} objectivePreset="multimodal" compare={[]} onCompareChange={() => {}} />);
  expect(html).toContain('aria-label="Compare samplers"');
  expect(html).toContain('class="compare-chip"');
  expect(html).not.toContain("Random search");
});

it("skips both chart and random sampling when closed, and sampling when Random is off", () => {
  const props = { trials: [], randomOnly: false, seed: -1, objectivePreset: "multimodal" } as const;
  expect(renderToStaticMarkup(<ProgressComparison {...props} active={false} />)).toBe("");
  expect(renderToStaticMarkup(<ProgressComparison {...props} compare={[]} />)).toContain("Best so far");
  expect(() => renderToStaticMarkup(<ProgressComparison {...props} />)).toThrow("Invalid seed.");
});

it("renders a synchronized comparison with no results before evaluation", () => {
  const html = renderToStaticMarkup(<ProgressComparison trials={[]} randomOnly={false} seed={42} objectivePreset="multimodal" />);
  expect(html).toContain("Best so far");
  expect(html).toContain("Random search");
  expect(html).not.toContain("evaluations each");
  expect(html).toContain("Play or step forward");
  expect(html).toContain("to compare progress.");
  expect(html).toContain("Average regret");
  expect(html).not.toContain("Curated");
  expect(html).not.toContain("selected for");
  expect(html).not.toContain("Comparison scale");
  expect(html).toContain("Comparison metric");
  expect(html).not.toContain("Absolute error because");
  expect(html).toContain('aria-label="About Best so far"');
  expect(html).toContain("Lower is better");
  expect(html).not.toContain("Comparison setup");
  expect(html).not.toContain("About this metric");
});
