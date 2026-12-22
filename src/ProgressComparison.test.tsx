import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { defaults, runSearch, trialLimit } from "./oneParamTpe";
import { ComparisonPanel, ProgressComparison, withComparedRandom } from "./ProgressComparison";
import { randomOneParamTrials } from "./randomBaseline";

const randomRow = '<span class="comparison-extra" style="--series-color:var(--sampler-random);--series-dash:7 5" data-dashed="true"><i aria-hidden="true"></i>Random</span>';

it.each([0, 5])("labels default Play 2D performance as TPE at trial %i", (step) => {
  const seed = 42;
  const objectivePreset = "multimodal";
  const run = runSearch(seed, step, 0, { ...defaults, objectivePreset });
  const html = renderToStaticMarkup(<ProgressComparison {...run} randomOnly={false} seed={seed} objectivePreset={objectivePreset} />);
  expect(html).toContain('class="comparison-tpe" data-current="true"><i aria-hidden="true"></i>TPE');
  expect(html).toContain("Best so far: TPE versus Random");
  expect(html).toContain(randomRow);
  expect(html).toContain("Random is dashed gray.");
});

it("labels Play 2D performance as random only when configured for random search with no TPE proposals", () => {
  const seed = 42;
  const objectivePreset = "multimodal";
  const run = runSearch(seed, 12, 0, { ...defaults, startupTrials: trialLimit, objectivePreset });
  const html = renderToStaticMarkup(<ProgressComparison {...run} randomOnly seed={seed} objectivePreset={objectivePreset} />);
  expect(html).toContain('class="comparison-tpe" data-current="true"><i aria-hidden="true"></i>Random only');
  expect(html).toContain("Best so far: Random only versus Random");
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
  expect(html).not.toContain("sampler-random");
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
  expect(html).toContain('aria-label="Samplers shown"');
  expect(html).toContain('class="compare-chip"');
  expect(html).not.toContain('class="comparison-extra"');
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
  expect(html).toContain(randomRow);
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

const seed = 42;
const objectivePreset = "multimodal";
const tpeTrials = runSearch(seed, 5, 0, { ...defaults, objectivePreset }).trials;
const randomTrials = randomOneParamTrials(seed, objectivePreset).slice(0, 5);
const focusButton = (label: string) => `title="Switch main view to ${label}"`;

it("lets Random be focused like any other compared sampler", () => {
  const html = renderToStaticMarkup(<ProgressComparison trials={tpeTrials} randomOnly={false} seed={seed} objectivePreset={objectivePreset}
    comparedTrials={[{ id: "gp", trials: tpeTrials }]} compare={["random", "gp"]} onCompareChange={() => {}} onFocusSampler={() => {}} />);
  expect(html).toContain("Best so far: TPE, Random, GP");
  expect(html).toContain(focusButton("Random"));
  expect(html).toContain(focusButton("GP"));
  expect(html).toContain('style="--series-color:var(--sampler-random);--series-dash:7 5" data-dashed="true"><i aria-hidden="true"></i>Random</span><span class="comparison-focus-arrow" aria-hidden="true">⇄</span>');
  expect(html).toContain("Random is dashed gray.");
  expect(html.match(/<i aria-hidden="true"><\/i>Random</g)).toHaveLength(1);
  expect(html).not.toContain("random-progress-line");

  // Without `compare`, Random follows the other compared samplers.
  const appended = renderToStaticMarkup(<ProgressComparison trials={tpeTrials} randomOnly={false} seed={seed} objectivePreset={objectivePreset} comparedTrials={[{ id: "gp", trials: tpeTrials }]} />);
  expect(appended).toContain("Best so far: TPE, GP, Random");
});

it("turns direct Random trials into a focusable compared run without duplicating it", () => {
  const html = renderToStaticMarkup(<ComparisonPanel trials={tpeTrials} randomTrials={randomTrials} minimum={1} currentLabel="TPE" onFocusSampler={() => {}} />);
  expect(html).toContain(focusButton("Random"));
  expect(html).toContain("Best so far: TPE versus Random");
  const both = renderToStaticMarkup(<ComparisonPanel trials={tpeTrials} randomTrials={randomTrials} comparedTrials={[{ id: "random", trials: randomTrials }]} minimum={1} currentLabel="TPE" />);
  expect(both.match(/<i aria-hidden="true"><\/i>Random</g)).toHaveLength(1);
});

it("orders synthesized Random runs by the compare selection", () => {
  const gp = { id: "gp", trials: [] } as const;
  const tpe = { id: "tpe", trials: [] } as const;
  const random = { id: "random", trials: [] } as const;
  expect(withComparedRandom([gp, tpe], [], ["gp", "random", "tpe"])).toEqual([gp, random, tpe]);
  expect(withComparedRandom([gp], [], ["random", "gp"])).toEqual([random, gp]);
  expect(withComparedRandom([gp], [])).toEqual([gp, random]);
  expect(withComparedRandom(undefined, [])).toEqual([random]);
  const existing = [random, gp];
  expect(withComparedRandom(existing, [], ["gp", "random"])).toBe(existing);
  expect(withComparedRandom(existing, undefined)).toBe(existing);
});

it("shows a focused Random run in solid gray compared with TPE", () => {
  // An invalid seed proves the focused view never samples a Random baseline.
  const html = renderToStaticMarkup(<ProgressComparison trials={randomTrials} randomOnly seed={-1} objectivePreset={objectivePreset} currentSampler="random"
    comparedTrials={[{ id: "tpe", trials: tpeTrials }, { id: "random", trials: randomTrials }]} compare={["tpe", "random"]} onCompareChange={() => {}} onFocusSampler={() => {}} />);
  expect(html).toContain('data-sampler="random" style="--comparison-current:var(--sampler-random)"');
  expect(html).toContain('class="comparison-tpe" data-current="true"><i aria-hidden="true"></i>Random<span class="comparison-viewing-tag">Viewing</span>');
  expect(html).toContain("Best so far: Random versus TPE");
  expect(html).toContain("Random is solid gray. TPE is solid blue.");
  expect(html).toContain(focusButton("TPE"));
  expect(html).not.toContain(focusButton("Random"));
  expect(html).not.toContain("Random only");
  expect(html).not.toContain("comparison-extra\" style=\"--series-color:var(--sampler-random)");
  expect(html).toMatch(/aria-pressed="true" aria-disabled="true" data-current="true" style="--compare-color:var\(--sampler-random\)" title="Shown in main view"><i aria-hidden="true" class="compare-swatch is-dashed"[^>]*><\/i>Random<\/button>/);
  expect(html).toMatch(/class="compare-chip" aria-pressed="true"><i aria-hidden="true" class="compare-swatch"[^>]*><\/i>TPE<\/button>/);
});

it("enables feasible metrics without an alternate run when constrained is true", () => {
  const trials = randomTrials.map((trial, index) => ({ ...trial, feasible: index > 1 }));
  const html = renderToStaticMarkup(<ComparisonPanel trials={trials} minimum={0} currentLabel="Random" currentSampler="random" constrained
    comparedTrials={[{ id: "tpe", trials }]} compareControls={{ page: "play-2d", selected: ["tpe"], onChange: () => {} }} />);
  expect(html).toContain("Feasible</th>");
  expect(html).toContain(">∞</text>");
  expect(html).not.toContain("Average regret");
  expect(html).not.toContain("comparison-third");
  expect(html).not.toContain("third-progress");
  expect(html).toContain('disabled="" title="GP does not support constraints"');
});
