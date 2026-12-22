import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import Play3D, { type Play3DSession } from "./Play3D";
import { usePlay3DSearch, type Play3DSearchSnapshot } from "./usePlay3DSearch";
import { emptyTwoParamRandomPlayback, moveTwoParamRandomPlayback } from "./randomBaseline";
import { emptyTwoParamPlayback, moveTwoParamPlayback, proposeTwoParamTrial, twoParamSettings, type TwoParamPlayback } from "./twoParamTpe";

function captureSearch(sharedSettings: URLSearchParams | null, retained: Play3DSearchSnapshot | null = null, startWithStartup = false) {
  let search: ReturnType<typeof usePlay3DSearch> | undefined;
  function Probe() {
    search = usePlay3DSearch(sharedSettings, () => {}, retained, startWithStartup);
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
  expect(html).toEqual(renderToStaticMarkup(<Play3D retained={manualAt10} />));
  expect(html).toContain('title="Viewing TPE · Comparing with Random"');
  expect(html).toContain('stroke="var(--sampler-random)"');
});

it("restores a retained run at trial zero without reapplying the startup trials", () => {
  const zeroRetained = retainedSession(0);
  expect(zeroRetained.search.playback.trials).toHaveLength(0);
  const restored = captureSearch(null, zeroRetained.search, true);
  expect(restored.step).toBe(0);
  expect(restored.snapshot).toEqual(zeroRetained.search);

  const html = renderToStaticMarkup(<Play3D retained={zeroRetained} />);
  expect(html).toContain(`aria-label="Trial 0 / ${twoParamSettings.count}"`);
  expect(html).toContain("Try 10 trials");
  expect(html).not.toContain('class="observation-target-play-3d');
});

it.each([10, 12])("restores a retained run at its own trial %i", (step) => {
  const retained = retainedSession(step);
  expect(captureSearch(null, retained.search, true).step).toBe(step);
  expect(renderToStaticMarkup(<Play3D retained={retained} />)).toContain(`aria-label="Trial ${step} / ${twoParamSettings.count}"`);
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
  const html = renderToStaticMarkup(<Play3D retained={retainedSession()} />);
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
  const html = renderToStaticMarkup(<Play3D sharedSettings={new URLSearchParams(query)} retained={retainedSession()} />);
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
  const fresh = renderToStaticMarkup(<Play3D retained={base} />);
  const restored = renderToStaticMarkup(<Play3D retained={{ ...base, camera }} />);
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
    const panned = renderToStaticMarkup(<Play3D retained={{ ...base, camera: { ...camera, topView: { ...camera.topView, panX: -1 } } }} />);
    expect(panned).not.toBe(restored);
  }
  const shared = renderToStaticMarkup(<Play3D sharedSettings={new URLSearchParams("")} retained={{ ...base, camera }} />);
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

  const html = renderToStaticMarkup(<Play3D retained={retained} />);
  expect(html).toContain(`aria-label="Trial 7 / ${twoParamSettings.count}"`);
  expect(html).toContain('aria-pressed="true">Random</button>');
  expect(html).toContain("Random · trial 8");
  const legend = html.match(/<div class="legend random-legend"[^>]*>(.*?)<\/div>/)?.[1] ?? "";
  expect(legend).toContain('class="layer objective" aria-pressed="true"');
  expect(legend).toContain('class="layer observations" aria-pressed="false"');
  expect(html).not.toContain('class="observation-target-play-3d');
  expect(html).toContain("Viewing Random · Comparing with TPE");
});
