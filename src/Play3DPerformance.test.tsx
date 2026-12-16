import { renderToStaticMarkup } from "react-dom/server";
import * as React from "react";
import { expect, it, vi, onTestFinished } from "vitest";
import * as seeking from "./seekTwoParamPlayback";
import { Play3DPerformance, useFillingComparison } from "./Play3DPerformance";
import { ProgressPlot } from "./ProgressPlot";
import { gpDefaults } from "./gpSettings";
import { emptyTwoParamGpPlayback, moveTwoParamGpPlayback } from "./twoParamGp";
import { emptyTwoParamCmaEsPlayback, moveTwoParamCmaEsPlayback, twoParamCmaEsDefaults } from "./twoParamCmaEs";
import { twoParamDefaultModelSettings, emptyTwoParamPlayback, findTwoParamObjectiveMinimum, moveTwoParamPlayback, twoParamObjectivePresets, twoParamSettings } from "./twoParamTpe";

vi.mock("react", { spy: true });

// Run just this hook with the same state slot between renders. Node's server
// renderer does not run effect cleanups or the asynchronous catch-up.
function fillingSession() {
  let saved: unknown;
  let cleanup: (() => void) | undefined;
  function render(run: Parameters<typeof useFillingComparison>[0], step: number) {
    cleanup?.();
    vi.mocked(React.useState).mockImplementationOnce((initial?: unknown) => {
      saved ??= typeof initial === "function" ? initial() : initial;
      return [saved, (next: unknown) => { saved = next; }];
    });
    vi.mocked(React.useEffect).mockImplementationOnce((effect) => {
      const dispose = effect();
      cleanup = typeof dispose === "function" ? dispose : undefined;
    });
    return useFillingComparison(run, step);
  }
  return { render, close: () => cleanup?.() };
}

it("extends the alternate prefix, catches up and discards obsolete runs", async () => {
  vi.useFakeTimers();
  onTestFinished(() => { vi.useRealTimers(); });
  const session = fillingSession();
  const settings = { ...twoParamDefaultModelSettings, constraintPreset: "disk", priorWeight: 0, infeasibleFilling: false } as const;
  const run = { settings, seed: 42, mode: "multivariate" } as const;
  const reference = moveTwoParamPlayback(emptyTwoParamPlayback(), 100, run.seed, run.mode, settings);
  const render = (step: number) => session.render(run, step).trials!;
  expect(render(0)).toEqual([]);
  const first = render(1);
  expect(first).toEqual(reference.trials.slice(0, 1));
  expect(render(2)[0]).toBe(first[0]);
  expect(render(10)).toEqual(reference.trials.slice(0, 10));
  expect(render(100)).toHaveLength(10);
  expect(render(3)).toEqual(reference.trials.slice(0, 3));
  await vi.runAllTimersAsync();
  expect(render(100)).toHaveLength(10);
  session.close();
  await vi.runAllTimersAsync();
  expect(render(100)).toHaveLength(10);
  for (const step of [42, 74, 100]) {
    await vi.runAllTimersAsync();
    expect(render(100)).toEqual(reference.trials.slice(0, step));
  }
  expect(render(63).every((trial) => trial.violation > 0)).toBe(true);
  expect(render(64)[63].violation).toBe(0);
  const edited = { ...run, seed: 7, settings: { ...settings, gamma: 0.4 } };
  expect(session.render(edited, 100).trials).toEqual([]);
  expect(session.render(edited, 8).trials).toEqual(moveTwoParamPlayback(emptyTwoParamPlayback(), 8, 7, run.mode, edited.settings).trials);
  expect(session.render(null, 0).trials).toBeNull();
  session.close();
});

it("reports failed catch-up without publishing a partial alternate history", async () => {
  const session = fillingSession();
  const run = { seed: 42, mode: "multivariate", settings: { constraintPreset: "disk" } } as const;
  const seek = vi.spyOn(seeking, "seekTwoParamPlayback").mockRejectedValueOnce(new Error("Seek failed"));
  try {
    session.render(run, 100);
    await Promise.resolve();
    await Promise.resolve();
    expect(session.render(run, 100)).toEqual({ failed: true, trials: [] });
    expect(session.render(run, 1).failed).toBe(false);
  } finally {
    seek.mockRestore();
    session.close();
  }
});

it.each([0, 5])("labels default Play 3D performance as TPE at trial %i", (step) => {
  const seed = 42;
  const run = moveTwoParamPlayback(emptyTwoParamPlayback(), step, seed);
  const html = renderToStaticMarkup(<Play3DPerformance {...run} seed={seed} objectivePreset="multimodal" />);
  expect(html).toContain('class="comparison-tpe" data-current="true"><i aria-hidden="true"></i>TPE');
  expect(html).toContain("Best so far: TPE versus Random search");
});

it("compares CMA-ES with Random and explains the constraint limitation", () => {
  const run = moveTwoParamCmaEsPlayback(emptyTwoParamCmaEsPlayback(), 12, 42, twoParamCmaEsDefaults, "rosenbrock");
  const render = (constraintPreset: "none" | "disk") => renderToStaticMarkup(
    <Play3DPerformance {...run} seed={42} objectivePreset="rosenbrock" sampler="cmaes" cmaEsSettings={twoParamCmaEsDefaults} constraintPreset={constraintPreset} />,
  );
  const unconstrained = render("none");
  expect(unconstrained).toContain("Best so far: CMA-ES versus Random search");
  expect(unconstrained).toContain("CMA-ES is solid green.");
  expect(unconstrained).toContain('data-sampler="cmaes" style="--comparison-current:var(--sampler-cmaes)"');
  const constrained = render("disk");
  expect(constrained).toContain("CMA-ES does not support constraints. Remove the constraint to compare CMA-ES with Random.");
  expect(constrained).not.toContain('class="progress-panel"');
});

it("uses a reproducible random baseline sharing startup observations for every Play 3D objective", () => {
  for (const objectivePreset of Object.keys(twoParamObjectivePresets) as (keyof typeof twoParamObjectivePresets)[]) {
    const random = moveTwoParamPlayback(emptyTwoParamPlayback(), 200, 42, "multivariate", { startupTrials: twoParamSettings.count, objectivePreset });
    const search = moveTwoParamPlayback(emptyTwoParamPlayback(), 12, 42, "multivariate", { objectivePreset });
    expect(search.trials.slice(0, 10)).toEqual(random.trials.slice(0, 10));
    const minimum = findTwoParamObjectiveMinimum(objectivePreset);
    expect(Number.isFinite(minimum)).toBe(true);
    expect(search.trials.every((trial) => trial.value >= minimum - 1e-10)).toBe(true);
    const html = renderToStaticMarkup(<Play3DPerformance {...search} seed={42} objectivePreset={objectivePreset} />);
    expect(html).toContain("Performance");
    expect(html).toContain("Best so far");
    expect(html).toContain("Average regret");
    expect(html).toContain("Random search");
    expect(html).toContain("Shown through trial 12");
    expect(html).not.toContain("NaN");
    expect(html).not.toContain("Infinity");
  }
});

it("shows each constrained run at infinity until its first feasible trial", () => {
  const constraintPreset = "disk";
  const settings = { ...twoParamDefaultModelSettings, priorWeight: 0 };
  const run = (count: number) => moveTwoParamPlayback(emptyTwoParamPlayback(), count, 42, "multivariate", { ...settings, constraintPreset });
  const render = (count: number) => renderToStaticMarkup(<Play3DPerformance {...run(count)} seed={42} objectivePreset="multimodal" constraintPreset={constraintPreset} settings={settings} />);
  const html = render(10);
  expect(html).toContain('<i aria-hidden="true"></i>Filling on');
  expect(html).toContain('<i aria-hidden="true"></i>Filling off');
  expect(html).toContain('<i aria-hidden="true"></i>Random');
  expect(html).toContain('class="comparison-num">0 / 10</td>');
  expect(html).not.toContain("Average regret");
  expect(html).toContain(">∞</text>");
  const infinityY = html.match(/<line class="grid"[^>]* y1="([^"]+)"/)?.[1];
  expect(infinityY).toBeDefined();
  for (const name of ["tpe", "third", "random"]) {
    expect(html).toContain(`${name}-progress-line`);
  }
  expect(html).toContain(`cy="${infinityY}" r="4" class="third-progress-point"`);
  expect(html).toContain(`cy="${infinityY}" r="5" class="random-progress-point"`);
  expect(html).toContain(`cy="${infinityY}" r="3" class="tpe-progress-point"`);
  const atFirstFeasible = render(11);
  expect(atFirstFeasible).toContain('class="comparison-num">1 / 11</td>');
  expect(atFirstFeasible).not.toContain(`cy="${infinityY}" r="3" class="tpe-progress-point"`);

  // A long jump initially leaves the alternate score empty until its seek resolves.
  const pending = render(63);
  expect(pending).not.toContain("third-progress-point");
  expect(pending).toContain(`cy="${infinityY}" r="5" class="random-progress-point"`);
  expect(render(64)).not.toContain(`cy="${infinityY}" r="5" class="random-progress-point"`);

  const firstTrialHtml = render(1);
  expect(firstTrialHtml).toContain(">∞</text>");
  expect(firstTrialHtml).not.toMatch(/>[^<]*1e[+-]\d+<\/text>/);
  expect(firstTrialHtml).toContain("tpe-progress-point");
});

it("labels the current constrained run from its TPE proposals and the comparison from the current setting", () => {
  const seed = 42;
  const constraintPreset = "disk";
  const on = { ...twoParamDefaultModelSettings, constraintPreset, startupTrials: 2, infeasibleFilling: true } as const;
  const off = { ...on, infeasibleFilling: false };
  const start = moveTwoParamPlayback(emptyTwoParamPlayback(), 2, seed, "multivariate", on);
  const uniformOn = moveTwoParamPlayback(start, 4, seed, "multivariate", on);
  const uniformOff = moveTwoParamPlayback(start, 4, seed, "multivariate", off);
  const mixed = moveTwoParamPlayback(uniformOn, 5, seed, "multivariate", off);
  const render = (run: typeof mixed, settings = off) => renderToStaticMarkup(
    <Play3DPerformance {...run} seed={seed} objectivePreset="multimodal" constraintPreset={constraintPreset} settings={settings} />,
  );

  expect(render(emptyTwoParamPlayback(), on)).toContain('class="comparison-tpe" data-current="true"><i aria-hidden="true"></i>Filling on');
  expect(render(start)).toContain('class="comparison-tpe" data-current="true"><i aria-hidden="true"></i>Filling off');
  expect(render(uniformOn)).toContain('class="comparison-tpe" data-current="true"><i aria-hidden="true"></i>Filling on');
  expect(render(uniformOff)).toContain('class="comparison-tpe" data-current="true"><i aria-hidden="true"></i>Filling off');
  const html = render(mixed);
  expect(html).toContain('class="comparison-tpe" data-current="true"><i aria-hidden="true"></i>This run (mixed settings)');
  expect(html).toContain('class="comparison-third"><i aria-hidden="true"></i>Filling on');
  expect(html).toContain("Best so far: This run (mixed settings), Filling on, Random");
});

it.each(["none", "disk"] as const)("labels all-random Play 3D history with constraint %s", (constraintPreset) => {
  const seed = 42;
  const settings = { ...twoParamDefaultModelSettings, startupTrials: twoParamSettings.count };
  const run = moveTwoParamPlayback(emptyTwoParamPlayback(), 12, seed, "multivariate", { ...settings, constraintPreset });
  const html = renderToStaticMarkup(
    <Play3DPerformance {...run} seed={seed} objectivePreset="multimodal" constraintPreset={constraintPreset} settings={settings} />,
  );
  expect(html).toContain('class="comparison-tpe" data-current="true"><i aria-hidden="true"></i>Random only');
  expect(html).toContain("Best so far: Random only");
  expect(html).toContain("Random only is solid blue.");
});

it("fits the log axis to the displayed series and expands it when smaller values appear", () => {
  const plot = (tpe: number[], random: number[]) => renderToStaticMarkup(
    <ProgressPlot title="Best so far" definition="" tpe={tpe} random={random} currentLabel="TPE" />,
  );
  const early = plot([0.4, 0.2], [3, 2]);
  expect(early).toContain(">1e-1</text>");
  expect(early).toContain(">1e+1</text>");
  expect(early).not.toContain("1e-12");
  const later = plot([0.4, 0.2, 0.0003], [3, 2, 1]);
  expect(later).toContain(">1e-4</text>");
  const zero = plot([0.4, 0], [3, 2]);
  expect(zero).toContain(">≤ 1e-2</text>");
  expect(zero).not.toMatch(/NaN|Infinity/);
});

it("compares GP with Random in purple and labels random-only GP runs", () => {
  const run = moveTwoParamGpPlayback(emptyTwoParamGpPlayback(), 3, 42);
  const render = (gpSettings = gpDefaults, constraintPreset: "none" | "disk" = "none") => renderToStaticMarkup(
    <Play3DPerformance {...run} seed={42} objectivePreset="multimodal" sampler="gp" gpSettings={gpSettings} constraintPreset={constraintPreset} />,
  );
  const html = render();
  expect(html).toContain("Best so far: GP versus Random search");
  expect(html).toContain("GP is solid purple.");
  expect(html).toContain('data-sampler="gp" style="--comparison-current:var(--sampler-gp)"');
  expect(render({ ...gpDefaults, startupTrials: twoParamSettings.count })).toContain("Random only is solid purple.");
  expect(render(gpDefaults, "disk")).toContain("GP does not support constraints. Remove the constraint to compare GP with Random.");
});

it("renders line and step curves with their numeric metrics", () => {
  const render = (curve: "line" | "step") => renderToStaticMarkup(<ProgressPlot title="Progress" definition="" tpe={[2, 1]} random={[3, 2]} currentLabel="TPE" curve={curve} tpeBest={[4, 4]} randomBest={[5, 5]} />);
  const line = render("line");
  expect(line).toContain("Avg regret");
  expect(line).toContain('class="comparison-num">4.000</td>');
  expect(line).toContain('class="comparison-num">1.000</td>');
  expect(line).toMatch(/d="M[\d.,]+ L[\d.,]+" class="tpe-progress-line"/);
  expect(line).toContain('data-best="true"');
  expect(render("step")).toMatch(/d="M[\d.,]+ H[\d.]+ V[\d.]+" class="tpe-progress-line"/);
});

it("shows infinity and feasible counts for constrained runs without feasible trials", () => {
  const run = moveTwoParamPlayback(emptyTwoParamPlayback(), 1, 42, "multivariate", { constraintPreset: "disk", priorWeight: 0 });
  const html = renderToStaticMarkup(<Play3DPerformance {...run} seed={42} objectivePreset="multimodal" constraintPreset="disk" settings={{ ...twoParamDefaultModelSettings, priorWeight: 0 }} compare={[]} onCompareChange={() => {}} />);
  expect(html).toContain("Feasible</th>");
  expect(html).toContain('class="comparison-num">∞</td>');
  expect(html).toContain('class="comparison-num">0 / 1</td>');
  expect(html).not.toContain("random-progress-line");
  expect(html).toContain('aria-label="Compare samplers"');
  expect(html).toContain('class="compare-chip"');
});
