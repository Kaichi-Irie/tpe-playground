import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import Play3D, { type Play3DSession } from "./Play3D";
import { usePlay3DSearch, type Play3DSearchSnapshot } from "./usePlay3DSearch";
import { emptyTwoParamRandomPlayback, moveTwoParamRandomPlayback } from "./randomBaseline";
import { moveTwoParamGpPlayback } from "./twoParamGp";
import { moveTwoParamCmaEsPlayback } from "./twoParamCmaEs";
import { emptyTwoParamPlayback, moveTwoParamPlayback, proposeTwoParamTrial, twoParamSettings, type TwoParamPlayback } from "./twoParamTpe";

function captureSearch(sharedSettings: URLSearchParams | null, retained: Play3DSearchSnapshot | null = null, startWithStartup = false) {
  let search: ReturnType<typeof usePlay3DSearch> | undefined;
  function Probe() {
    search = usePlay3DSearch(sharedSettings, () => {}, () => retained, startWithStartup);
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return search!;
}

function retainedSession(step = 12): Play3DSession {
  const fresh = captureSearch(null).snapshot;
  const settings = { ...fresh.settings, gamma: 0.2 };
  const searchSettings = { ...settings, objectivePreset: "quadratic" as const, constraintPreset: "none" as const };
  return {
    search: {
      ...fresh, seed: 7, objectivePreset: "quadratic", mode: "univariate", settings, compare: ["random", "cmaes"], playbackSpeed: 4,
      playback: moveTwoParamPlayback(emptyTwoParamPlayback(), step, 7, "univariate", searchSettings),
    },
    viewMode: "top",
    visible: { objective: true, good: false, bad: true, observations: true, candidates: false, acquisition: true },
    gpVisible: { objective: true, mean: true, uncertainty: true, observations: true, acquisition: false },
    cmaEsVisible: { objective: true, ellipse: true, generation: true, meanPath: true, observations: true },
  };
}

it("opens a default visit paused after the startup trials, matching sequential manual steps", () => {
  const initial = captureSearch(null, null, true);
  const { searchSettings } = initial;
  expect(initial.snapshot).toMatchObject({ sampler: "tpe", seed: 42, objectivePreset: "multimodal", mode: "multivariate", compare: ["random"] });
  expect(searchSettings.startupTrials).toBe(10);
  expect(initial.step).toBe(10);
  expect(initial.controls).toMatchObject({ playing: false, targetStep: null });

  let manual: TwoParamPlayback = emptyTwoParamPlayback();
  for (let next = 1; next <= 10; next++) manual = moveTwoParamPlayback(manual, next, 42, "multivariate", searchSettings);
  expect(initial.snapshot.playback).toEqual(manual);

  // The previewed trial-11 TPE proposal is the trial evaluated by the next step.
  const proposal = proposeTwoParamTrial(initial.snapshot.playback.trials, 42, "multivariate", searchSettings);
  expect(proposal.method).toBe("tpe");
  const advanced = moveTwoParamPlayback(initial.snapshot.playback, 11, 42, "multivariate", searchSettings);
  expect(advanced.trials[10]).toMatchObject({ id: 11, x1: proposal.x1, x2: proposal.x2 });
  expect(advanced).toEqual(moveTwoParamPlayback(manual, 11, 42, "multivariate", searchSettings));

  // The compared Random run opens on the same trial so the sparkline and Performance panel stay synchronized.
  let manualRandom = emptyTwoParamRandomPlayback();
  for (let next = 1; next <= 10; next++) manualRandom = moveTwoParamRandomPlayback(manualRandom, next, 42, "multimodal");
  expect(initial.snapshot.randomPlayback.trials).toHaveLength(10);
  expect(initial.snapshot.randomPlayback).toEqual(manualRandom);
  expect(initial.comparedTrials).toEqual([{ id: "random", trials: manualRandom.trials }]);
  expect(captureSearch(null).snapshot.randomPlayback.trials).toHaveLength(0);

  const manualAt10: Play3DSession = {
    search: { ...captureSearch(null).snapshot, playback: manual, randomPlayback: manualRandom },
    viewMode: "3d",
    visible: { objective: true, good: true, bad: true, observations: true, candidates: true, acquisition: false },
    gpVisible: { objective: true, mean: true, uncertainty: true, observations: true, acquisition: false },
    cmaEsVisible: { objective: true, ellipse: true, generation: true, meanPath: true, observations: true },
  };
  const html = renderToStaticMarkup(<Play3D />);
  expect(html).toEqual(renderToStaticMarkup(<Play3D sessionRef={{ current: manualAt10 }} />));
  expect(html).toContain('title="Viewing TPE · Comparing with Random"');
  expect(html).toContain('stroke="var(--sampler-random)"');
});

it("restores a retained run at trial zero without reapplying the startup trials", () => {
  const zeroRetained = retainedSession(0);
  expect(zeroRetained.search.playback.trials).toHaveLength(0);
  const restored = captureSearch(null, zeroRetained.search, true);
  expect(restored.step).toBe(0);
  expect(restored.snapshot).toEqual(zeroRetained.search);

  const html = renderToStaticMarkup(<Play3D sessionRef={{ current: zeroRetained }} />);
  expect(html).toContain(`aria-label="Trial 0 / ${twoParamSettings.count}"`);
  expect(html).toContain("Try 10 trials");
  expect(html).not.toContain('class="observation-target-play-3d');
});

it.each([10, 12])("restores a retained run at its own trial %i", (step) => {
  const retained = retainedSession(step);
  expect(captureSearch(null, retained.search, true).step).toBe(step);
  expect(renderToStaticMarkup(<Play3D sessionRef={{ current: retained }} />)).toContain(`aria-label="Trial ${step} / ${twoParamSettings.count}"`);
});

it("snapshots the committed Play 3D search and restores it without transient seek state", () => {
  const fresh = captureSearch(new URLSearchParams("sampler=gp&seed=3&compare=tpe"));
  expect(fresh.snapshot).toMatchObject({ sampler: "gp", seed: 3, compare: ["tpe"] });
  expect(fresh.snapshot.gpPlayback.trials).toHaveLength(0);

  const { search } = retainedSession();
  const restored = captureSearch(null, search);
  expect(restored.snapshot).toEqual(search);
  expect(restored.step).toBe(12);
  expect(restored.controls).toMatchObject({ playing: false, targetStep: null, speed: 4 });
  expect(restored.cmaEsDraft).toBeNull();
});

it("restores the committed run, view mode, and layers when returning to Play 3D", () => {
  const html = renderToStaticMarkup(<Play3D sessionRef={{ current: retainedSession() }} />);
  expect(html).toContain(`aria-label="Trial 12 / ${twoParamSettings.count}"`);
  expect(html).toContain('aria-label="Play 3D Search seed">7</output>');
  expect(html).toContain('value="quadratic" selected=""');
  expect(html).toContain('<option value="univariate" selected="">');
  expect(html).toContain('role="group" aria-label="View mode"><button aria-pressed="false">3D</button><button aria-pressed="true">Top</button>');
  expect(html).toContain('class="layer good" aria-pressed="false"');
  expect(html).toContain('class="layer candidates" aria-pressed="false"');
  expect(html).toContain('class="layer acquisition" aria-pressed="true"');
  expect(html).toContain("Viewing TPE · Comparing with Random, CMA-ES");
  expect(html).not.toContain("Performance · vs");
  expect(html).toContain('aria-label="Play 3D Playback speed: 4x"');
});

it.each(["seed=7", ""])("starts an explicit share link fresh at trial zero even with a retained run (%s)", (query) => {
  const html = renderToStaticMarkup(<Play3D sharedSettings={new URLSearchParams(query)} sessionRef={{ current: retainedSession() }} />);
  expect(html).toContain(`aria-label="Trial 0 / ${twoParamSettings.count}"`);
  expect(html).toContain('role="group" aria-label="View mode"><button aria-pressed="true">3D</button><button aria-pressed="false">Top</button>');
  expect(html).toContain('class="layer candidates" aria-pressed="true"');
  expect(html).toContain('value="multimodal" selected=""');
  expect(html).not.toContain("Performance · vs");
  expect(html).toContain("Viewing TPE · Comparing with Random");
});

it.each(["3d", "top"] as const)("restores the committed camera, Top pan and height scale in %s view", (viewMode) => {
  const camera = { view: { yaw: 0.4, pitch: 1.1, zoom: 1.5 }, topView: { zoom: 2, panX: 1, panY: -1 }, heightScale: "linear" as const };
  const sceneBox = (html: string) => html.match(/<svg class="scene-play-3d[^"]*"[^>]*viewBox="([^"]+)"/)?.[1];
  const base = { ...retainedSession(), viewMode };
  const fresh = renderToStaticMarkup(<Play3D sessionRef={{ current: base }} />);
  const restored = renderToStaticMarkup(<Play3D sessionRef={{ current: { ...base, camera } }} />);
  if (viewMode === "3d") {
    // The perspective fit follows yaw and pitch.
    expect(sceneBox(restored)).toBeDefined();
    expect(sceneBox(restored)).not.toBe(sceneBox(fresh));
    expect(fresh).toContain('<option value="log" selected="">');
    expect(restored).toContain('<option value="linear" selected="">');
  } else {
    // Top pan and zoom move the projected scene inside a fixed viewBox.
    expect(fresh).not.toContain("is-pannable");
    expect(restored).toContain('class="scene-play-3d is-top is-pannable"');
    const panned = renderToStaticMarkup(<Play3D sessionRef={{ current: { ...base, camera: { ...camera, topView: { ...camera.topView, panX: -1 } } } }} />);
    expect(panned).not.toBe(restored);
  }
  const shared = renderToStaticMarkup(<Play3D sharedSettings={new URLSearchParams("")} sessionRef={{ current: { ...base, camera } }} />);
  expect(shared).toContain('<option value="log" selected="">');
});

it("retains a Random run and its layer state when returning to Play 3D", () => {
  const base = retainedSession();
  const randomPlayback = moveTwoParamRandomPlayback(emptyTwoParamRandomPlayback(), 7, 7, "quadratic");
  const retained: Play3DSession = {
    ...base,
    search: { ...base.search, sampler: "random", compare: ["tpe"], randomPlayback },
    viewMode: "3d",
    randomVisible: { objective: true, observations: false },
  };
  const restored = captureSearch(null, retained.search, true);
  expect(restored.snapshot).toEqual(retained.search);
  expect(restored.step).toBe(7);
  expect(restored.activePlayback).toBe(randomPlayback);
  expect(restored.comparedTrials).toEqual([{ id: "tpe", trials: base.search.playback.trials.slice(0, 7) }]);

  const html = renderToStaticMarkup(<Play3D sessionRef={{ current: retained }} />);
  expect(html).toContain(`aria-label="Trial 7 / ${twoParamSettings.count}"`);
  expect(html).toContain('aria-pressed="true">Random</button>');
  expect(html).toContain("Random · trial 8");
  const legend = html.match(/<div class="legend random-legend"[^>]*>(.*?)<\/div>/)?.[1] ?? "";
  expect(legend).toContain('class="layer objective" aria-pressed="true"');
  expect(legend).toContain('class="layer observations" aria-pressed="false"');
  expect(html).not.toContain('class="observation-target-play-3d');
  expect(html).toContain("Viewing Random · Comparing with TPE");
});

it("preserves all comparison histories across visits, rewind, and a fresh shared run", () => {
  const initial = captureSearch(new URLSearchParams("seed=17&compare=gp,cmaes,random")).snapshot;
  expect(initial).toMatchObject({ sampler: "tpe", seed: 17, compare: ["gp", "cmaes", "random"] });
  const move = (state: Play3DSearchSnapshot, step: number): Play3DSearchSnapshot => ({
    ...state,
    playback: moveTwoParamPlayback(state.playback, step, state.seed, state.mode, {
      ...state.settings, objectivePreset: state.objectivePreset, constraintPreset: state.constraintPreset,
    }),
    gpPlayback: moveTwoParamGpPlayback(state.gpPlayback, step, state.seed, state.gpSettings, state.objectivePreset),
    cmaEsPlayback: moveTwoParamCmaEsPlayback(state.cmaEsPlayback, step, state.seed, state.cmaEsSettings, state.objectivePreset),
    randomPlayback: moveTwoParamRandomPlayback(state.randomPlayback, step, state.seed, state.objectivePreset, state.constraintPreset),
  });
  let run = initial;
  for (let step = 1; step <= 11; step++) run = move(run, step);
  run = { ...run, settings: { ...run.settings, gamma: 0.2 } };
  for (let visit = 0; visit < 3; visit++) {
    const restored = captureSearch(null, run, true);
    expect(restored.step).toBe(11);
    expect(restored.snapshot).toEqual(run);
    expect(restored.comparedTrials.map(({ id, trials }) => [id, trials.length])).toEqual([["gp", 11], ["cmaes", 11], ["random", 11]]);
    run = restored.snapshot;
  }
  const uninterrupted = move(run, 12);
  const rewound = move(uninterrupted, 11);
  expect(move(captureSearch(null, rewound, true).snapshot, 12)).toEqual(uninterrupted);
  expect(uninterrupted.playback.proposals[10].trace.config.gamma).toBe(0.25);
  expect(uninterrupted.playback.proposals[11].trace.config.gamma).toBe(0.2);

  // A share replaces the retained session before the hook is mounted.
  const shared = captureSearch(new URLSearchParams("seed=99&compare=gp,cmaes,random"), null, false);
  expect(shared.snapshot.seed).toBe(99);
  expect(shared.step).toBe(0);
  expect(shared.snapshot.playback.trials).toHaveLength(0);
  expect(shared.snapshot.gpPlayback.proposals).toHaveLength(0);
  expect(shared.snapshot.cmaEsPlayback.proposals).toHaveLength(0);
  expect(shared.snapshot.randomPlayback.trials).toHaveLength(0);
  const reset = move(uninterrupted, 0);
  expect(captureSearch(null, captureSearch(null, reset, true).snapshot, true).snapshot).toEqual(reset);
  expect(reset.playback.trials).toHaveLength(0);
  expect(reset.gpPlayback.trials).toHaveLength(0);
  expect(reset.cmaEsPlayback.trials).toHaveLength(0);
  expect(reset.randomPlayback.trials).toHaveLength(0);
});
