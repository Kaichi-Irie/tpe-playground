import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import * as React from "react";
import * as seeking from "./seekTwoParamPlayback";
import { Play3DPerformance, fillingTransition, scheduleFillingSeek, type FillingState } from "./Play3DPerformance";
import { renderStatefully } from "./testRender";
import { gpDefaults } from "./gpSettings";
import { emptyTwoParamGpPlayback, moveTwoParamGpPlayback } from "./twoParamGp";
import { emptyTwoParamRandomPlayback, moveTwoParamRandomPlayback } from "./randomBaseline";
import { emptyTwoParamCmaEsPlayback, moveTwoParamCmaEsPlayback, twoParamCmaEsDefaults } from "./twoParamCmaEs";
import { twoParamDefaultModelSettings, emptyTwoParamPlayback, findTwoParamObjectiveMinimum, moveTwoParamPlayback, twoParamObjectivePresets, twoParamSettings, type TwoParamObjectivePreset } from "./twoParamTpe";

vi.mock("react", { spy: true });

const randomRun = (count: number, objectivePreset: TwoParamObjectivePreset = "multimodal", constraintPreset: "none" | "disk" = "none") =>
  [{ id: "random" as const, trials: moveTwoParamRandomPlayback(emptyTwoParamRandomPlayback(), count, 42, objectivePreset, constraintPreset).trials }];

/** The curve (`path`) or endpoint (`circle`) drawn for a series. */
const mark = (html: string, name: "path" | "circle", id: string) =>
  html.match(new RegExp(`<${name}[^>]* data-series-id="${id}"[^>]*>`))?.[0];
const row = (html: string, id: string) => html.match(new RegExp(`<tr data-series-id="${id}".*?</tr>`))?.[0];
const currentLabel = (html: string) => html.match(/<tr[^>]* data-current="true"[^>]*>.*?<i aria-hidden="true"><\/i>([^<]*)/)?.[1];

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
  const html = renderToStaticMarkup(<Play3DPerformance {...run} seed={seed} objectivePreset="multimodal" comparedTrials={randomRun(step)} />);
  expect(currentLabel(html)).toBe("TPE");
  expect(html).toContain("Best so far: TPE versus Random");
});

it("compares CMA-ES with Random and explains the constraint limitation", () => {
  const run = moveTwoParamCmaEsPlayback(emptyTwoParamCmaEsPlayback(), 12, 42, twoParamCmaEsDefaults, "rosenbrock");
  const render = (constraintPreset: "none" | "disk") => renderToStaticMarkup(
    <Play3DPerformance {...run} seed={42} objectivePreset="rosenbrock" sampler="cmaes" comparedTrials={randomRun(12, "rosenbrock")} constraintPreset={constraintPreset} />,
  );
  const unconstrained = render("none");
  expect(unconstrained).toContain("Best so far: CMA-ES versus Random");
  expect(unconstrained).toContain("CMA-ES is solid green.");
  expect(row(unconstrained, "cmaes")).toMatch(/data-current="true"[^>]* style="--series-color:var\(--sampler-cmaes\)"/);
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
    const html = renderToStaticMarkup(<Play3DPerformance {...search} seed={42} objectivePreset={objectivePreset} comparedTrials={randomRun(12, objectivePreset)} />);
    expect(html).toContain("Performance");
    expect(html).toContain("Best so far");
    expect(html).toContain("Average regret");
    expect(row(html, "random")).toContain('data-line="dashed"><i aria-hidden="true"></i>Random</span>');
    expect(html).toContain("Shown through trial 12");
    expect(html).not.toContain("NaN");
    expect(html).not.toContain("Infinity");
  }
});

it("shows each constrained run at infinity until its first feasible trial", () => {
  const constraintPreset = "disk";
  const settings = { ...twoParamDefaultModelSettings, priorWeight: 0 };
  const run = (count: number) => moveTwoParamPlayback(emptyTwoParamPlayback(), count, 42, "multivariate", { ...settings, constraintPreset });
  const render = (count: number) => renderToStaticMarkup(<Play3DPerformance {...run(count)} seed={42} objectivePreset="multimodal" constraintPreset={constraintPreset} settings={settings} comparedTrials={randomRun(count, "multimodal", constraintPreset)} />);
  const html = render(10);
  expect(html).toContain('<i aria-hidden="true"></i>Filling on');
  expect(html).toContain('<i aria-hidden="true"></i>Filling off');
  expect(html).toContain('<i aria-hidden="true"></i>Random');
  expect(html).toContain('class="comparison-num">0 / 10</td>');
  expect(html).not.toContain("Average regret");
  expect(html).toContain(">∞</text>");
  const infinityY = html.match(/<line class="grid"[^>]* y1="([^"]+)"/)?.[1];
  expect(infinityY).toBeDefined();
  const atInfinity = (markup: string, id: string) => mark(markup, "circle", id)?.includes(`cy="${infinityY}"`);
  for (const id of ["tpe", "alternate-filling", "random"]) {
    expect(mark(html, "path", id)).toBeDefined();
    expect(atInfinity(html, id)).toBe(true);
  }
  const atFirstFeasible = render(11);
  expect(atFirstFeasible).toContain('class="comparison-num">1 / 11</td>');
  expect(atInfinity(atFirstFeasible, "tpe")).toBe(false);

  // A long jump initially leaves the alternate score empty until its seek resolves.
  const pending = render(63);
  expect(row(pending, "alternate-filling")).toContain("Filling off");
  expect(mark(pending, "circle", "alternate-filling")).toBeUndefined();
  expect(atInfinity(pending, "random")).toBe(true);
  expect(atInfinity(render(64), "random")).toBe(false);

  const firstTrialHtml = render(1);
  expect(firstTrialHtml).toContain(">∞</text>");
  expect(firstTrialHtml).not.toMatch(/>[^<]*1e[+-]\d+<\/text>/);
  expect(atInfinity(firstTrialHtml, "tpe")).toBe(true);
});

it("labels a failed alternate filling run as unavailable and draws no curve for it", async () => {
  const run = moveTwoParamPlayback(emptyTwoParamPlayback(), 20, 42, "multivariate", { constraintPreset: "disk" });
  const seek = vi.spyOn(seeking, "seekTwoParamPlayback").mockRejectedValueOnce(new Error("Seek failed"));
  // The server renderer drops memos and effects between renders, so keep them here to run the seek.
  const memos: unknown[] = [];
  let effect: React.EffectCallback | undefined;
  const render = renderStatefully(() => {
    let index = 0;
    vi.mocked(React.useMemo).mockImplementation((create) => {
      const slot = index++;
      return slot in memos ? memos[slot] : memos[slot] = create();
    });
    vi.mocked(React.useEffect).mockImplementation((next) => { effect = next; });
    try {
      return Play3DPerformance.type({ ...run, seed: 42, objectivePreset: "multimodal", constraintPreset: "disk", comparedTrials: randomRun(20, "multimodal", "disk") });
    } finally {
      vi.mocked(React.useMemo).mockReset();
      vi.mocked(React.useEffect).mockReset();
    }
  });
  try {
    expect(row(renderToStaticMarkup(render()), "alternate-filling")).toContain("</i>Filling off</span>");
    effect?.();
    await vi.waitFor(() => expect(renderToStaticMarkup(render())).toContain("(unavailable)"));
    expect(seek).toHaveBeenCalledOnce();
    const html = renderToStaticMarkup(render());
    expect(html).toContain("Best so far: Filling on, Filling off (unavailable), Random");
    expect(row(html, "alternate-filling")).toContain('</i>Filling off (unavailable)</span></th><td class="comparison-num">—</td><td class="comparison-num">—</td><td class="comparison-num">—</td>');
    expect(mark(html, "path", "alternate-filling")).toBeUndefined();
    expect(mark(html, "circle", "alternate-filling")).toBeUndefined();
    expect(mark(html, "path", "random")).toBeDefined();
  } finally { seek.mockRestore(); }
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
    <Play3DPerformance {...run} seed={seed} objectivePreset="multimodal" constraintPreset={constraintPreset} settings={settings} comparedTrials={randomRun(run.trials.length, "multimodal", constraintPreset)} />,
  );

  expect(currentLabel(render(emptyTwoParamPlayback(), on))).toBe("Filling on");
  expect(currentLabel(render(start))).toBe("Filling off");
  expect(currentLabel(render(uniformOn))).toBe("Filling on");
  expect(currentLabel(render(uniformOff))).toBe("Filling off");
  const html = render(mixed);
  expect(currentLabel(html)).toBe("This run (mixed settings)");
  expect(row(html, "alternate-filling")).toContain('data-role="alternate"');
  expect(row(html, "alternate-filling")).toContain('data-line="dotted"><i aria-hidden="true"></i>Filling on</span>');
  expect(html).toContain("Best so far: This run (mixed settings), Filling on, Random");
});

it.each(["none", "disk"] as const)("labels all-random Play 3D history with constraint %s", (constraintPreset) => {
  const seed = 42;
  const settings = { ...twoParamDefaultModelSettings, startupTrials: twoParamSettings.count };
  const run = moveTwoParamPlayback(emptyTwoParamPlayback(), 12, seed, "multivariate", { ...settings, constraintPreset });
  const html = renderToStaticMarkup(
    <Play3DPerformance {...run} seed={seed} objectivePreset="multimodal" constraintPreset={constraintPreset} settings={settings} comparedTrials={randomRun(12, "multimodal", constraintPreset)} />,
  );
  expect(currentLabel(html)).toBe("Random only");
  expect(html).toContain("Best so far: Random only");
  expect(html).toContain("Random only is solid blue.");
});

it("compares GP with Random in purple and labels random-only GP runs", () => {
  const run = moveTwoParamGpPlayback(emptyTwoParamGpPlayback(), 3, 42);
  const render = (gpSettings = gpDefaults, constraintPreset: "none" | "disk" = "none") => renderToStaticMarkup(
    <Play3DPerformance {...run} seed={42} objectivePreset="multimodal" sampler="gp" gpSettings={gpSettings} constraintPreset={constraintPreset} comparedTrials={randomRun(3)} />,
  );
  const html = render();
  expect(html).toContain("Best so far: GP versus Random");
  expect(html).toContain("GP is solid purple.");
  expect(row(html, "gp")).toMatch(/data-current="true"[^>]* style="--series-color:var\(--sampler-gp\)"/);
  expect(render({ ...gpDefaults, startupTrials: twoParamSettings.count })).toContain("Random only is solid purple.");
  expect(render(gpDefaults, "disk")).toContain("GP does not support constraints. Remove the constraint to compare GP with Random.");
});

it("shows infinity and feasible counts for constrained runs without feasible trials", () => {
  const run = moveTwoParamPlayback(emptyTwoParamPlayback(), 1, 42, "multivariate", { constraintPreset: "disk", priorWeight: 0 });
  const html = renderToStaticMarkup(<Play3DPerformance {...run} seed={42} objectivePreset="multimodal" constraintPreset="disk" settings={{ ...twoParamDefaultModelSettings, priorWeight: 0 }} comparedTrials={[]} compare={[]} onCompareChange={() => {}} />);
  expect(html).toContain("Feasible</th>");
  expect(html).toContain('class="comparison-num">∞</td>');
  expect(html).toContain('class="comparison-num">0 / 1</td>');
  expect(row(html, "random")).toBeUndefined();
  expect(html).toContain('aria-label="Samplers shown"');
  expect(html).toContain('class="compare-chip"');
});

it("labels retained GP proposals and rewound random history correctly", () => {
  const initial = moveTwoParamGpPlayback(emptyTwoParamGpPlayback(), 20, 42);
  const settings = { ...gpDefaults, startupTrials: 200 };
  const retained = moveTwoParamGpPlayback(initial, 21, 42, settings);
  const render = (run: typeof retained) => renderToStaticMarkup(
    <Play3DPerformance {...run} seed={42} objectivePreset="multimodal" sampler="gp" gpSettings={settings} comparedTrials={[]} />,
  );
  expect(render(initial)).toContain("GP is solid purple.");
  expect(render(retained)).toContain("GP is solid purple.");
  expect(render(moveTwoParamGpPlayback(retained, 5, 42, settings))).toContain("Random only is solid purple.");
});

it.each(["none", "disk"] as const)("shows focused Random with constraint %s against TPE without filling curves", (constraintPreset) => {
  const seed = 42;
  const random = moveTwoParamRandomPlayback(emptyTwoParamRandomPlayback(), 64, seed, "multimodal", constraintPreset);
  const tpe = moveTwoParamPlayback(emptyTwoParamPlayback(), 12, seed, "multivariate", { constraintPreset });
  const seek = vi.spyOn(seeking, "seekTwoParamPlayback");
  try {
    const render = (count: number) => renderToStaticMarkup(<Play3DPerformance trials={random.trials.slice(0, count)} seed={seed} objectivePreset="multimodal" sampler="random"
      constraintPreset={constraintPreset} comparedTrials={[{ id: "tpe", trials: tpe.trials.slice(0, count) }]} compare={["tpe"]} onCompareChange={() => {}} onFocusSampler={() => {}} />);
    const html = render(12);
    expect(row(html, "random")).toMatch(/data-current="true"[^>]* style="--series-color:var\(--sampler-random\)"/);
    expect(row(html, "random")).toContain('data-line="solid"><i aria-hidden="true"></i>Random<span class="comparison-viewing-tag">Viewing</span>');
    expect(html).toContain("Best so far: Random versus TPE");
    expect(html).toContain("Random is solid gray. TPE is solid blue.");
    expect(html).toContain('title="Switch main view to TPE"');
    expect(html).not.toContain('title="Switch main view to Random"');
    expect(html).not.toMatch(/Filling (on|off)|Random only|alternate-filling|does not support constraints\. Remove/);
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

it("keeps the compared runs in order for other focused samplers", () => {
  const run = moveTwoParamGpPlayback(emptyTwoParamGpPlayback(), 3, 42);
  const tpe = moveTwoParamPlayback(emptyTwoParamPlayback(), 3, 42);
  const html = renderToStaticMarkup(<Play3DPerformance {...run} seed={42} objectivePreset="multimodal" sampler="gp" gpSettings={gpDefaults}
    comparedTrials={[...randomRun(3), { id: "tpe", trials: tpe.trials }]} compare={["random", "tpe"]} onCompareChange={() => {}} onFocusSampler={() => {}} />);
  expect(html).toContain("Best so far: GP, Random, TPE");
  expect(html).toContain('title="Switch main view to Random"');
  expect(html).toContain("Random is dashed gray.");
});

it("explains numerically estimated optimum references", () => {
  for (const [objectivePreset, constraintPreset, estimated] of [
    ["multimodal", "none", true], ["narrow", "none", true], ["rosenbrock", "disk", true], ["rastrigin", "band", true],
    ["quadratic", "halfplane", false], ["rotated", "band", false], ["branin", "halfplane", false], ["staircase", "disk", false],
  ] as const) {
    const html = renderToStaticMarkup(<Play3DPerformance {...emptyTwoParamPlayback()} comparedTrials={[]} seed={42} objectivePreset={objectivePreset} constraintPreset={constraintPreset} />);
    expect(html.includes("The optimum reference is numerically estimated.")).toBe(estimated);
  }
});
