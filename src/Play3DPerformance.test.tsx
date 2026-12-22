import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import * as seeking from "./seekTwoParamPlayback";
import { Play3DPerformance, fillingTransition, scheduleFillingSeek, type FillingState } from "./Play3DPerformance";
import { ProgressPlot } from "./ProgressPlot";
import { gpDefaults } from "./gpSettings";
import { emptyTwoParamGpPlayback, moveTwoParamGpPlayback } from "./twoParamGp";
import { emptyTwoParamRandomPlayback, moveTwoParamRandomPlayback } from "./randomBaseline";
import { emptyTwoParamCmaEsPlayback, moveTwoParamCmaEsPlayback, twoParamCmaEsDefaults } from "./twoParamCmaEs";
import { twoParamDefaultModelSettings, emptyTwoParamPlayback, findTwoParamObjectiveMinimum, moveTwoParamPlayback, twoParamObjectivePresets, twoParamSettings } from "./twoParamTpe";

const randomRow = '<span class="comparison-extra" style="--series-color:var(--sampler-random);--series-dash:7 5" data-dashed="true"><i aria-hidden="true"></i>Random</span>';
const randomPoint = 'r="4" style="--series-color:var(--sampler-random);--series-dash:7 5" class="extra-progress-point"';

it("extends alternate prefixes, invalidates settings, and aligns rewinds", async ({ onTestFinished }) => {
  vi.useFakeTimers();
  onTestFinished(() => { vi.useRealTimers(); });
  const settings = { ...twoParamDefaultModelSettings, constraintPreset: "disk", priorWeight: 0, infeasibleFilling: false } as const;
  const run = { settings, seed: 42, mode: "multivariate" } as const;
  const reference = moveTwoParamPlayback(emptyTwoParamPlayback(), 100, run.seed, run.mode, settings);
  let state: FillingState = { run, playback: emptyTwoParamPlayback(), failedAt: -1 };
  for (const step of [1, 2, 10]) {
    const transition = fillingTransition(state, run, step);
    expect(transition.trials).toEqual(reference.trials.slice(0, step));
    state = transition.next;
  }
  const pending = fillingTransition(state, run, 100);
  expect(pending).toMatchObject({ pending: true, target: 42 });
  expect(pending.trials).toEqual(reference.trials.slice(0, 10));
  expect(fillingTransition(state, run, 3).trials).toEqual(reference.trials.slice(0, 3));
  const first = state.playback.trials[0];
  for (const expected of [42, 74, 100]) {
    const { prefix, target } = fillingTransition(state, run, 100);
    expect(target).toBe(expected);
    scheduleFillingSeek(run, prefix, target, (result) => { state = result; });
    await vi.runAllTimersAsync();
    expect(state.playback.trials[0]).toBe(first);
    expect(state.playback.trials).toEqual(reference.trials.slice(0, expected));
  }
  expect(fillingTransition(state, run, 63).trials?.every((trial) => trial.violation > 0)).toBe(true);
  expect(fillingTransition(state, run, 64).trials?.[63].violation).toBe(0);
  const edited = { ...run, seed: 7, settings: { ...settings, gamma: 0.4 } };
  expect(fillingTransition(state, edited, 100).trials).toEqual([]);
  expect(fillingTransition(state, edited, 8).trials).toEqual(moveTwoParamPlayback(emptyTwoParamPlayback(), 8, 7, run.mode, edited.settings).trials);
  expect(fillingTransition(state, null, 0).trials).toBeNull();
});

it("cancels obsolete filling seeks and records failures only for the current target", async () => {
  const run = { seed: 42, mode: "multivariate", settings: { constraintPreset: "disk" } } as const;
  const prefix = emptyTwoParamPlayback();
  let resolve!: (value: ReturnType<typeof emptyTwoParamPlayback>) => void;
  const seek = vi.spyOn(seeking, "seekTwoParamPlayback").mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  const save = vi.fn();
  try {
    const cancel = scheduleFillingSeek(run, prefix, 32, save);
    cancel();
    resolve(moveTwoParamPlayback(prefix, 32, run.seed, run.mode, run.settings));
    await Promise.resolve();
    expect(save).not.toHaveBeenCalled();
    seek.mockRejectedValueOnce(new Error("Seek failed"));
    scheduleFillingSeek(run, prefix, 32, save);
    await Promise.resolve();
    await Promise.resolve();
    expect(save).toHaveBeenCalledWith({ run, playback: prefix, failedAt: 32 });
    const failed = fillingTransition(save.mock.calls[0][0], run, 100);
    expect(failed).toMatchObject({ failed: true, trials: [] });
    expect(fillingTransition(failed.next, run, 1).failed).toBe(false);
  } finally { seek.mockRestore(); }
});

it.each([0, 5])("labels default Play 3D performance as TPE at trial %i", (step) => {
  const seed = 42;
  const run = moveTwoParamPlayback(emptyTwoParamPlayback(), step, seed);
  const html = renderToStaticMarkup(<Play3DPerformance {...run} seed={seed} objectivePreset="multimodal" />);
  expect(html).toContain('class="comparison-tpe" data-current="true"><i aria-hidden="true"></i>TPE');
  expect(html).toContain("Best so far: TPE versus Random");
});

it("compares CMA-ES with Random and explains the constraint limitation", () => {
  const run = moveTwoParamCmaEsPlayback(emptyTwoParamCmaEsPlayback(), 12, 42, twoParamCmaEsDefaults, "rosenbrock");
  const render = (constraintPreset: "none" | "disk") => renderToStaticMarkup(
    <Play3DPerformance {...run} seed={42} objectivePreset="rosenbrock" sampler="cmaes" cmaEsSettings={twoParamCmaEsDefaults} constraintPreset={constraintPreset} />,
  );
  const unconstrained = render("none");
  expect(unconstrained).toContain("Best so far: CMA-ES versus Random");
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
    expect(html).toContain(randomRow);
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
  for (const name of ["tpe", "third", "extra"]) {
    expect(html).toContain(`${name}-progress-line`);
  }
  expect(html).toContain(`cy="${infinityY}" r="4" class="third-progress-point"`);
  expect(html).toContain(`cy="${infinityY}" ${randomPoint}`);
  expect(html).toContain(`cy="${infinityY}" r="3" class="tpe-progress-point"`);
  const atFirstFeasible = render(11);
  expect(atFirstFeasible).toContain('class="comparison-num">1 / 11</td>');
  expect(atFirstFeasible).not.toContain(`cy="${infinityY}" r="3" class="tpe-progress-point"`);

  // A long jump initially leaves the alternate score empty until its seek resolves.
  const pending = render(63);
  expect(pending).not.toContain("third-progress-point");
  expect(pending).toContain(`cy="${infinityY}" ${randomPoint}`);
  expect(render(64)).not.toContain(`cy="${infinityY}" ${randomPoint}`);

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
  expect(html).toContain("Best so far: GP versus Random");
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
  expect(html).not.toContain("sampler-random);--series-dash");
  expect(html).toContain('aria-label="Samplers shown"');
  expect(html).toContain('class="compare-chip"');
});

it("labels retained GP proposals and rewound random history correctly", () => {
  const initial = moveTwoParamGpPlayback(emptyTwoParamGpPlayback(), 20, 42);
  const settings = { ...gpDefaults, startupTrials: 200 };
  const retained = moveTwoParamGpPlayback(initial, 21, 42, settings);
  const render = (run: typeof retained) => renderToStaticMarkup(
    <Play3DPerformance {...run} seed={42} objectivePreset="multimodal" sampler="gp" gpSettings={settings} />,
  );
  expect(render(initial)).toContain("GP is solid purple.");
  expect(render(retained)).toContain("GP is solid purple.");
  expect(render(moveTwoParamGpPlayback(retained, 5, 42, settings))).toContain("Random only is solid purple.");
});

it("shows small signed best values in the scoreboard", () => {
  const html = renderToStaticMarkup(<ProgressPlot title="Progress" definition="" tpe={[1]} currentLabel="GP" tpeBest={[-0.00001]} />);
  expect(html).toContain("-1.0e-5");
});

it.each(["none", "disk"] as const)("shows focused Random with constraint %s against TPE without self-comparison or filling curves", (constraintPreset) => {
  const seed = 42;
  const random = moveTwoParamRandomPlayback(emptyTwoParamRandomPlayback(), 64, seed, "multimodal", constraintPreset);
  const tpe = moveTwoParamPlayback(emptyTwoParamPlayback(), 12, seed, "multivariate", { constraintPreset });
  const seek = vi.spyOn(seeking, "seekTwoParamPlayback");
  try {
    // An invalid seed proves no Random baseline is sampled for the focused view.
    const render = (count: number, compare: ("tpe" | "random" | "gp")[] = ["tpe"]) => renderToStaticMarkup(<Play3DPerformance trials={random.trials.slice(0, count)} seed={-1} objectivePreset="multimodal" sampler="random"
      constraintPreset={constraintPreset} comparedTrials={[{ id: "tpe", trials: tpe.trials.slice(0, count) }]} compare={compare} onCompareChange={() => {}} onFocusSampler={() => {}} />);
    const html = render(12, ["tpe", "random"]);
    expect(html).toContain('data-sampler="random" style="--comparison-current:var(--sampler-random)"');
    expect(html).toContain('class="comparison-tpe" data-current="true"><i aria-hidden="true"></i>Random<span class="comparison-viewing-tag">Viewing</span>');
    expect(html).toContain("Best so far: Random versus TPE");
    expect(html).toContain("Random is solid gray. TPE is solid blue.");
    expect(html).toContain('title="Switch main view to TPE"');
    expect(html).not.toContain('title="Switch main view to Random"');
    expect(html).not.toContain("sampler-random);--series-dash");
    expect(html).not.toMatch(/Filling (on|off)|Random only|comparison-third|third-progress|does not support constraints\. Remove/);
    if (constraintPreset === "none") {
      expect(html).toContain("Average regret");
      expect(html).not.toContain("Feasible</th>");
      expect(html).not.toContain('disabled=""');
    } else {
      // Random and TPE share an all-infeasible startup; Random's first feasible trial is 64.
      expect(html).toContain("Feasible</th>");
      expect(html).not.toContain("Average regret");
      expect(html).toContain(">∞</text>");
      expect(html).toContain('class="comparison-num">∞</td>');
      expect(html).toContain('class="comparison-num">0 / 12</td>');
      expect(html).toContain('disabled="" title="GP does not support constraints"');
      expect(html).toContain('disabled="" title="CMA-ES does not support constraints"');
      expect(render(63)).toContain('class="comparison-num">0 / 63</td>');
      expect(render(64)).toContain('class="comparison-num">1 / 64</td>');
      expect(seek).not.toHaveBeenCalled();
    }
  } finally { seek.mockRestore(); }
});

it("orders the Random baseline by the compare selection for other focused samplers", () => {
  const run = moveTwoParamGpPlayback(emptyTwoParamGpPlayback(), 3, 42);
  const tpe = moveTwoParamPlayback(emptyTwoParamPlayback(), 3, 42);
  const html = renderToStaticMarkup(<Play3DPerformance {...run} seed={42} objectivePreset="multimodal" sampler="gp" gpSettings={gpDefaults}
    comparedTrials={[{ id: "tpe", trials: tpe.trials }]} compare={["random", "tpe"]} onCompareChange={() => {}} onFocusSampler={() => {}} />);
  expect(html).toContain("Best so far: GP, Random, TPE");
  expect(html).toContain('title="Switch main view to Random"');
  expect(html).toContain("Random is dashed gray.");
});
