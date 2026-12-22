import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import Play3D, { type Play3DSession } from "./Play3D";
import { usePlay3DSearch, type Play3DSearchSnapshot } from "./usePlay3DSearch";
import { moveTwoParamPlayback, twoParamSettings } from "./twoParamTpe";

function captureSearch(sharedSettings: URLSearchParams | null, retained: Play3DSearchSnapshot | null = null) {
  let search: ReturnType<typeof usePlay3DSearch> | undefined;
  function Probe() {
    search = usePlay3DSearch(sharedSettings, () => {}, retained);
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return search!;
}

function retainedSession(): Play3DSession {
  const fresh = captureSearch(null).snapshot;
  const settings = { ...fresh.settings, gamma: 0.2 };
  const searchSettings = { ...settings, objectivePreset: "quadratic" as const, constraintPreset: "none" as const };
  return {
    search: {
      ...fresh, seed: 7, objectivePreset: "quadratic", mode: "univariate", settings, compare: ["random", "cmaes"], playbackSpeed: 4,
      playback: moveTwoParamPlayback(fresh.playback, 12, 7, "univariate", searchSettings),
    },
    viewMode: "top",
    visible: { objective: true, good: false, bad: true, observations: true, candidates: false, acquisition: true },
    gpVisible: { objective: true, mean: true, uncertainty: true, observations: true, acquisition: false },
    cmaEsVisible: { objective: true, ellipse: true, generation: true, meanPath: true, observations: true },
  };
}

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
