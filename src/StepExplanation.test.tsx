import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import StepExplanation, { LabTutorialButton, Range } from "./StepExplanation";
import { JourneyMath, kernelFormula, kernelFormulaCompact } from "./LabStageFormula";
import LabChooseChallenge from "./LabChooseChallenge";
import { createPredictionState, skipPrediction, submitPrediction } from "./labPrediction";
import LabHintBubble, { labHintElementId } from "./LabHintBubble";
import * as hints from "./labHints";
import * as stages from "./labStages";
import * as explanation from "./explanation";

it("opens with an experiment and keeps the lesson hidden until requested", () => {
  const html = renderToStaticMarkup(<StepExplanation />);
  expect(html).toContain("Simulated Python terminal");
  expect(html).toContain("Command: python tpe.py");
  expect(html).toContain('>Skip</button>');
  expect(html).toContain('>Explore →</button>');
  expect(html).not.toContain("Skip to the decision");
  expect(html).toContain("0 completed observations");
  expect(html).toMatch(/<select aria-label="Objective function"[^>]*><option value="multimodal" selected="">Multimodal<\/option>/);
  expect(html).toMatch(/<section hidden=""[^>]*aria-label="Interactive TPE walkthrough"/);
  expect(html).not.toContain("Starting automatically");
  expect(html).not.toContain("Run TPESampler");
});

it("server-renders a Density deep link with all seven stage buttons", () => {
  const html = renderToStaticMarkup(<StepExplanation initialStage={5} />);
  expect(html).not.toContain("Simulated Python terminal");
  expect(html).toMatch(/<section data-stage="5"[^>]*aria-label="Interactive TPE walkthrough"/);
  expect(html).toContain('aria-label="Density: 10 observations"');
  expect(html).toContain('aria-label="Objective function"');

  const rail = html.match(/<ol class="lab-stepper-rail">.*?<\/ol>/)?.[0] ?? "";
  const labels = Array.from(rail.matchAll(/<button[^>]*aria-label="([^"]+)"/g), ([, label]) => label);
  expect(labels).toEqual(["Observe", "Split", "Kernels", "Density", "Sample", "Choose", "Evaluate"]);
  expect(rail).toMatch(/aria-label="Density" aria-current="step"/);
  expect(rail.match(/data-complete="true"/g)).toHaveLength(3);
});

it.each([4, 5])("server-renders all ten observation targets as strummable in stage %i", (initialStage) => {
  const html = renderToStaticMarkup(<StepExplanation initialStage={initialStage} />);
  expect(html.match(/class="journey-observation-control" data-strummable="true"[^>]*role="button"/g)).toHaveLength(10);
});

it.each([1, 2, 8])("keeps lane axes but skips invisible density paths in stage %i", (initialStage) => {
  const html = renderToStaticMarkup(<StepExplanation initialStage={initialStage} />);
  expect(html.match(/data-lane-axis=/g)).toHaveLength(2);
  expect(html).not.toMatch(/class="(?:kernel|density-line|density-fill)"/);
});

it("retains the curves in Choose without the Density controls or prior overlay", () => {
  const density = renderToStaticMarkup(<StepExplanation initialStage={5} />);
  expect(density.match(/class="journey-kernel-hit"[^>]*role="button" tabindex="0"/gi)).toHaveLength(10);
  expect(density.match(/class="journey-prior-band"/g)).toHaveLength(2);
  const choose = renderToStaticMarkup(<StepExplanation initialStage={7} />);
  expect(choose.match(/class="density-line"/g)).toHaveLength(2);
  expect(choose.match(/class="kernel"/g)).toHaveLength(10);
  expect(choose).not.toMatch(/journey-kernel-hit|journey-prior-band/);
});

it("keeps the Split grid and observations outside the strum gesture targets", () => {
  const html = renderToStaticMarkup(<StepExplanation initialStage={2} />);
  expect(html).toContain('class="journey-split-target"');
  expect(html).not.toContain("data-strummable");
  expect(html).not.toContain("journey-split-preview-line");
});

it("renders the Lab preview with a narrow objective example", () => {
  const html = renderToStaticMarkup(<StepExplanation example={explanation.exampleFor("narrow")} />);
  expect(html).toContain('aria-label="TPE experiment preview"');
  expect(html).toContain('<option value="narrow" selected="">Narrow global minimum</option>');
});

it("server-renders the Choose challenge without exposing the winner or any scores", () => {
  const html = renderToStaticMarkup(<StepExplanation initialStage={7} />);
  expect(html).toContain("Tap a candidate to predict");
  expect(html).toContain(">Reveal r(x)</button>");
  expect(html).toContain('aria-label="Candidate z1 at x ');
  expect(html).not.toMatch(/journey-winner-halo|data-ratio-curve|, selected|, acquisition|journey-next-input|journey-inspection-probe/);
});

it.each([true, false])("renders the revealed Choose result and Help comparison (hit: %s)", (hit) => {
  const winner = { index: 2, x: 1.5, l: 0.4, g: 0.2, ratio: 2, rank: 1, isWinner: true };
  const guess = hit ? winner : { index: 0, x: -1, l: 0.3, g: 0.2, ratio: 1.5, rank: 2, isWinner: false };
  const html = renderToStaticMarkup(
    <LabChooseChallenge stage={7} prediction={submitPrediction(createPredictionState(), guess.index, winner.index)}
      winner={winner} guess={guess} inspected={undefined} onReveal={() => {}} />,
  );
  const summary = html.match(/class="lab-choose-summary" role="status">.*?<\/div>/)?.[0];
  expect(summary).toContain(hit ? "Exact hit · Streak 1" : "Ranked #2");
  expect(summary).toContain(hit ? "Pick z<sub>3</sub> (r=2.00)" : "Pick z<sub>1</sub> (r=1.50)");
  expect(summary).toContain("Winner z<sub>3</sub> (r=2.00)");
  expect(html).toContain('aria-label="About the prediction result"');
  const comparison = html.match(/role="tooltip".*?<\/div>/)?.[0];
  expect(comparison).toContain(hit ? "Your pick had the highest ℓ/g ratio." : "beat it with a higher ℓ/g ratio and higher ℓ(x).");
  expect(comparison).toContain(hit ? "Your pick z<sub>3</sub>" : "Your pick z<sub>1</sub>");
  expect(comparison).toContain("Winner z<sub>3</sub>");
  expect(comparison).toContain(hit ? "r = ℓ/g = 2.00" : "r = ℓ/g = 1.50");
  expect(comparison).toContain("r = ℓ/g = 2.00");
});

it("renders Sample telemetry as an overlay and hides acquisition even when the batch was revealed", () => {
  const winner = { index: 2, x: 1.5, l: 0.4, g: 0.2, ratio: 2, rank: 1, isWinner: true };
  const renderSample = (inspected?: typeof winner) => renderToStaticMarkup(
    <LabChooseChallenge stage={6} prediction={skipPrediction(createPredictionState())}
      winner={winner} guess={undefined} inspected={inspected} onReveal={() => {}} />,
  );
  expect(renderSample()).toContain("Hover or tap a candidate to inspect ℓ(x) and g(x)");
  const html = renderSample(winner);
  expect(html).toContain('class="lab-choose lab-choose-overlay" data-sampling="true"');
  expect(html).toContain("x = 1.50");
  expect(html).toContain("ℓ(x) = 0.400");
  expect(html).toContain("g(x) = 0.200");
  expect(html).not.toContain("r(x)");
});

it("offers a button to replay the Lab tutorial", () => {
  const html = renderToStaticMarkup(<LabTutorialButton onReplay={() => {}} />);
  expect(html).toMatch(/<button[^>]*aria-label="Replay the Lab tutorial"[^>]*title="Replay the Lab tutorial"[^>]*>.*?<span>Tutorial<\/span><\/button>/s);
  expect(html).not.toContain("Show Lab hints again");
});

it.each(["top", "bottom"] as const)("keeps the %s guide floating", (placement) => {
  const html = renderToStaticMarkup(<LabHintBubble message="Try moving the slider." phase="action"
    placement={placement} onDismiss={() => {}} onSkipAll={() => {}} textId="play-guide-text" />);
  expect(html).toContain(`class="lab-guide" data-placement="${placement}"`);
  expect(html).toContain('<p id="play-guide-text">Try moving the slider.</p>');
  expect(html).toContain('aria-label="Skip this hint"');
  expect(html).not.toContain("Skip tutorial");
});

it("renders a docked guide with an optional tutorial skip and an accessible dismiss button", () => {
  const dock = { message: "The slider sets the split.", phase: "meaning", placement: "dock", onDismiss: () => {} } as const;
  const html = renderToStaticMarkup(<LabHintBubble {...dock} onSkipAll={() => {}} />);
  expect(html).toContain('class="lab-guide lab-guide-dock" data-placement="dock"');
  expect(html).toContain(`<p id="${labHintElementId}" data-phase="meaning">The slider sets the split.</p>`);
  expect(html).toMatch(/<button[^>]*>Skip tutorial<\/button>/);
  expect(html).toContain('aria-label="Dismiss hint"');
  expect(renderToStaticMarkup(<LabHintBubble {...dock} />)).not.toContain("Skip tutorial");
});

it("renders the active Lab guide between the plot and controls without a scrim", () => {
  const guide = vi.spyOn(hints, "nextLabGuide").mockReturnValueOnce({ kind: "task", id: "observe" });
  try {
    const html = renderToStaticMarkup(<StepExplanation />);
    expect(html).toMatch(/class="journey-plot".*class="journey-coach-dock"><div class="lab-guide lab-guide-dock".*>Skip tutorial<\/button>.*class="lab-control-deck"/s);
    expect(html).not.toContain("lab-guide-scrim");
  } finally {
    guide.mockRestore();
  }
});

it("leaves the coach dock empty without an active guide", () => {
  const html = renderToStaticMarkup(<StepExplanation initialStage={8} />);
  expect(html).toContain('<div class="journey-coach-dock"></div>');
});

it("omits task content and fieldsets from the deck after Observe and on Evaluate", () => {
  const prerequisites = vi.spyOn(stages, "prerequisitesFor").mockReturnValueOnce(stages.prerequisitesFor(2));
  try {
    const observed = renderToStaticMarkup(<StepExplanation initialStage={1} />);
    expect(observed).toContain("Tap the grid to split");
    expect(observed).toContain('<div class="lab-control-deck"></div>');
    const evaluated = renderToStaticMarkup(<StepExplanation initialStage={8} />);
    expect(evaluated).toContain('<div class="lab-control-deck"></div>');
    expect(observed + evaluated).not.toContain("<fieldset");
  } finally {
    prerequisites.mockRestore();
  }
});

it("keeps the Sample roll and candidate slider in the same control deck", () => {
  const html = renderToStaticMarkup(<StepExplanation initialStage={6} />);
  const deck = html.match(/class="lab-control-deck".*?(?=<nav)/s)?.[0] ?? "";
  expect(deck).toContain("Roll the dice</button>");
  expect(deck).toContain('type="range"');
  expect(deck).toContain('aria-label="Resample candidates"');
  expect(deck).not.toContain("Candidate telemetry");
});

it("links the slider to its name and renders its hint meaning as reference info", () => {
  const html = renderToStaticMarkup(<Range name="Good fraction" symbol="γ" hint="gamma" hinted infoDisabled={false} value={0.2} min={0.1} max={0.9} step={0.1} onChange={() => {}} />);
  expect(html).toMatch(/<label for="([^"]+)"><span class="lab-range-name">Good fraction<\/span> <i>γ<\/i><\/label>.*<input[^>]*id="\1"[^>]*type="range"/);
  expect(html).not.toMatch(/<input[^>]*aria-label/);
  expect(html).toContain(`aria-describedby="${labHintElementId}"`);
  expect(html).toMatch(/<button[^>]*aria-label="About Good fraction"[^>]*>ⓘ<\/button>/);
  expect(html).not.toContain("aria-disabled");
  expect(html.match(/role="tooltip"[^>]*>([^<]+)<\/span>/)?.[1]).toBe(hints.labHints.gamma.meaning);
});

it("typesets fractions and scripts as KaTeX with accessible MathML", () => {
  const html = renderToStaticMarkup(<JourneyMath tex={String.raw`x_{\mathrm{next}}=\underset{x_j}{\arg\max}\frac{\ell(x_j)}{g(x_j)}`} />);
  expect(html).toContain('class="katex"');
  expect(html).toContain('class="katex-display"');
  expect(html).toContain("<math");
  expect(html).toContain("<mfrac>");
  expect(html).not.toContain("katex-error");
});

it.each([4, 5])("renders stage %i with inline math and a linked full formula popover", (stage) => {
  const html = renderToStaticMarkup(<StepExplanation initialStage={stage} />);
  expect(html.match(/class="lab-inline-formula".*?(?=<button)/s)?.[0]).not.toContain("katex-display");
  const triggerId = html.match(/class="lab-formula-trigger"[^>]*aria-label="Show full formula" popoverTarget="([^"]+)"/)?.[1];
  const popover = html.match(/<aside class="lab-formula-popover" id="([^"]+)" popover="auto"[^>]*>.*?<\/aside>/s);
  expect(triggerId).toBeDefined();
  expect(popover?.[1]).toBe(triggerId);
  expect(popover?.[0]).toContain('class="katex-display"');
  if (stage === 4) {
    expect(popover?.[0]).toContain(kernelFormulaCompact);
    expect(popover?.[0]).toContain("Zᵢ is the Gaussian mass on [−5, 5].");
  } else {
    expect(popover?.[0]).toContain(String.raw`p(x\mid\mathcal D_{\mathrm{Bad}})`);
    expect(popover?.[0]).toContain(String.raw`p(x\mid\mathcal D_{\mathrm{Good}})`);
  }
});

it.each([kernelFormula, kernelFormulaCompact])("typesets the kernel formula with highlighted bandwidth (%s)", (tex) => {
  const html = renderToStaticMarkup(<JourneyMath tex={tex} />);
  expect(html).toContain("<math");
  expect(html).toContain("journey-accent");
  expect(html).not.toContain("katex-error");
});

it("keeps the wide kernel formula on one line and uses an inline exponent on phones", () => {
  expect(kernelFormula).not.toContain(String.raw`\\`);
  expect(kernelFormulaCompact).toContain(String.raw`\\`);
  expect(kernelFormulaCompact).toContain("e^");
  expect(kernelFormulaCompact).not.toContain(String.raw`\exp`);
});

it("updates candidate coordinates without a transform transition", () => {
  const html = renderToStaticMarkup(<StepExplanation />);
  const candidateStyles = [...html.matchAll(/data-candidate="\d+" style="([^"]+)"/g)];
  expect(candidateStyles.length).toBeGreaterThan(0);
  for (const [, style] of candidateStyles) {
    expect(style).toContain("transform:translate(");
    expect(style).toContain("transition:color 350ms ease, opacity 200ms ease");
  }
});

it.each([
  [false, "Acquisition r(x)"],
  [true, "Acquisition · log(1 + ℓ/g)"],
])("labels the acquisition curve (logarithmic: %s)", (logarithmic, title) => {
  const acquisitionPlot = vi.spyOn(explanation, "acquisitionPlot").mockImplementationOnce(
    (ratios, scores) => ({ logarithmic, curve: ratios.map(() => 0), candidates: scores.map(() => 0) }),
  );
  try {
    const html = renderToStaticMarkup(<StepExplanation />);
    expect(html.match(/class="journey-acquisition-title"[^>]*>([^<]+)<\/text>/)?.[1]).toBe(title);
  } finally {
    acquisitionPlot.mockRestore();
  }
});

it("keeps progress in the stage bar and places the meter inside Missions", () => {
  const html = renderToStaticMarkup(<StepExplanation initialStage={6} />);
  expect(html).toMatch(/class="lab-stage-bar".*class="journey-heading".*class="lab-progress-hud"/s);
  expect(html).toContain("Round 1");
  expect(html).toMatch(/Best y = \d\.\d{2}/);
  expect(html).toContain("Missions 0/4");
  expect(html).toMatch(/class="lab-missions-panel"[^>]*>.*role="progressbar"[^>]*aria-valuemin="0" aria-valuemax="100" aria-valuenow="\d+"/s);
  expect(html).toContain('popover="auto" aria-label="Lab Missions"');
  for (const title of ["Sharpshooter", "Valley Finder", "Prior Explorer", "Candidate Scout"]) {
    expect(html).toContain(`<strong>${title}</strong>`);
  }
  expect(renderToStaticMarkup(<StepExplanation />)).not.toContain('class="lab-progress-hud"');
});

it("renders the New Best badge and point ring only for an improving Evaluate reveal", () => {
  const proposed = vi.spyOn(explanation, "evaluateExplanation").mockReturnValue({ id: 11, x: -1, y: 1 });
  try {
    const improvement = Math.min(...explanation.fixedExample.trials.map(({ y }) => y)) - 1;
    const html = renderToStaticMarkup(<StepExplanation initialStage={8} />);
    expect(html).toContain(`NEW BEST · −${improvement.toFixed(2)}`);
    expect(html).toContain('alt="Tippy"');
    expect(html).toContain('class="lab-new-best-ring"');
    expect(renderToStaticMarkup(<StepExplanation initialStage={7} />)).not.toContain("NEW BEST");
    proposed.mockReturnValue({ id: 11, x: -1, y: 8 });
    expect(renderToStaticMarkup(<StepExplanation initialStage={8} />)).not.toContain("NEW BEST");
  } finally {
    proposed.mockRestore();
  }
});
