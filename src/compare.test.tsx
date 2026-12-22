import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { ComparePicker } from "./ComparePicker";
import { ProgressPlot, inspectionInvalidated, trialAtFraction } from "./ProgressPlot";
import { ComparisonPanel, ProgressComparison } from "./ProgressComparison";
import { Play3DPerformance } from "./Play3DPerformance";
import Play2D from "./Play2D";
import Play3D from "./Play3D";
import { PlaybackControls } from "./PlaybackControls";
import { Play3DPlot } from "./Play3DPlot";
import { Play3DCanvas } from "./Play3DCanvas";
import { Play3DConstraintSettings } from "./Play3DConstraintSettings";
import { CmaEsSettingsPanel } from "./CmaEsSettingsPanel";
import { emptyTwoParamCmaEsPlayback, moveTwoParamCmaEsPlayback } from "./twoParamCmaEs";
import { compareOptionsForPage, getSampler, type SamplerId } from "./samplers";
import { randomOneParamTrials, randomTwoParamTrials } from "./randomBaseline";
import { RandomSettingsPanel } from "./RandomSettingsPanel";
import * as playback from "./playback";
import * as twoParamGp from "./twoParamGp";
import { ModelSettingsPanel } from "./ModelSettingsPanel";
import { GpSettingsPanel } from "./GpSettingsPanel";
import * as linalg from "./model/gp/linalg";
import { emptyOneParamGpPlayback, moveOneParamGpPlayback } from "./oneParamGp";
import { createShareUrl, readPlay2DSharedSearch, readPlay3DSharedSearch, readRoute, type ShareExperiment } from "./shareSearch";
import { defaults, prior, searchDefaults, trialLimit } from "./oneParamTpe";
import { objectivePresets } from "./objectives";
import { twoParamDefaultModelSettings, twoParamObjectivePresets, twoParamSettings } from "./twoParamTpe";
import { respondToGpSeek, type GpSeekRequest, type GpSeekResponse, type GpSeekWorker } from "./gpSeek";

vi.mock("react", { spy: true });
vi.mock("./Play3DCanvas", () => ({ Play3DCanvas: vi.fn(() => null) }));

// Node has no module Worker. This controlled fake answers on a later task unless
// a test holds replies to deliver, fail or drop them explicitly.
class FakeGpSeekWorker implements GpSeekWorker {
  static instances: FakeGpSeekWorker[] = [];
  static hold = false;
  onmessage: GpSeekWorker["onmessage"] = null;
  onerror: GpSeekWorker["onerror"] = null;
  onmessageerror: GpSeekWorker["onmessageerror"] = null;
  request: GpSeekRequest | null = null;
  terminated = false;
  constructor() { FakeGpSeekWorker.instances.push(this); }
  postMessage(request: GpSeekRequest) {
    this.request = structuredClone(request);
    if (!FakeGpSeekWorker.hold) setTimeout(() => this.reply(), 0);
  }
  terminate() { this.terminated = true; }
  reply() {
    if (!this.terminated) this.onmessage?.({ data: structuredClone(respondToGpSeek(this.request!)) } as MessageEvent<GpSeekResponse>);
  }
  fail(message: string) { this.onerror?.({ message, preventDefault() {} } as ErrorEvent); }
}
const lastGpWorker = () => FakeGpSeekWorker.instances.at(-1)!;

const settings2D = { ...defaults, ...searchDefaults, priorWeight: prior.weight };
const settings3D = { ...twoParamDefaultModelSettings, bandwidthRule: "constant" as const };
const url = "https://example.test/tpe-playground/";
const read2D = (params: URLSearchParams | null) =>
  readPlay2DSharedSearch(params, { seed: 42, preset: "multimodal", settings: settings2D }, objectivePresets, trialLimit, 10);
const read3D = (params: URLSearchParams | null) =>
  readPlay3DSharedSearch(params, { seed: 42, preset: "multimodal", settings: settings3D }, twoParamObjectivePresets, twoParamSettings.count, 10);

// The suite runs in Node. Use React's server renderer for hook execution and
// retain the component's state slots between renders to exercise its handlers.
function renderStatefully(render: () => React.ReactElement) {
  const state: unknown[] = [];
  const refs: React.RefObject<unknown>[] = [];
  return () => {
    let tree: React.ReactElement | undefined;
    function ReadTree() {
      let stateIndex = 0;
      let refIndex = 0;
      vi.mocked(React.useState).mockImplementation((initial?: unknown): [unknown, React.Dispatch<unknown>] => {
        const index = stateIndex++;
        if (index === state.length) state.push(typeof initial === "function" ? initial() : initial);
        return [state[index], (next) => {
          state[index] = typeof next === "function" ? next(state[index]) : next;
        }];
      });
      vi.mocked(React.useRef).mockImplementation((initial) => {
        const index = refIndex++;
        return refs[index] ?? (refs[index] = { current: initial });
      });
      try {
        tree = render();
        return null;
      } finally {
        vi.mocked(React.useState).mockReset();
        vi.mocked(React.useRef).mockReset();
      }
    }
    renderToStaticMarkup(<ReadTree />);
    return tree!;
  };
}

type ElementProps = { children?: React.ReactNode; className?: string; onClick?: () => void; onChange?: () => void };

function findElements(node: React.ReactNode, matches: (element: React.ReactElement<ElementProps>) => boolean): React.ReactElement<ElementProps>[] {
  return React.Children.toArray(node).flatMap((child) => {
    if (!React.isValidElement<ElementProps>(child)) return [];
    return [...(matches(child) ? [child] : []), ...findElements(child.props.children, matches)];
  });
}

function propsOf<Props>(node: React.ReactNode, component: React.ComponentType<Props>): Props {
  const [element] = findElements(node, ({ type }) => type === component);
  if (!element) throw new Error(`Could not find ${component.displayName ?? component.name}`);
  return element.props as Props;
}

function clickButton(node: React.ReactNode, label: string) {
  const [button] = findElements(node, ({ type, props }) => type === "button" && props.children === label);
  if (!button?.props.onClick) throw new Error(`Could not find button ${label}`);
  button.props.onClick();
}

describe("Compare picker", () => {
  it("renders inline pressed chips, dashed Random and disabled incompatible choices", () => {
    const html = renderToStaticMarkup(<ComparePicker page="play-3d" focus="tpe" constrained selected={["random"]} onChange={() => {}} />);
    expect(html).toContain('aria-label="Samplers shown"');
    expect(html).toContain('>Show</span>');
    expect(html).toMatch(/aria-pressed="true" aria-disabled="true" data-current="true"[^>]*title="Shown in main view"/);
    expect(html.match(/<button[^>]*data-current="true"[^>]*>/)?.[0]).not.toMatch(/\sdisabled(?:=|\s|>)/);
    expect(html).toContain("CMA-ES");
    expect(html).toContain("GP");
    expect(html).toContain("Random");
    expect(html).toContain('>TPE</button>');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
    expect(html.match(/disabled=""/g)).toHaveLength(2);
    expect(html.match(/title="[^"]+"/g)?.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain("compare-swatch is-dashed");
    expect(html).not.toContain("compare-popover");
    expect(html).not.toContain(">Clear</button>");
  });

  it("toggles samplers on and off", () => {
    const onChange = vi.fn();
    const tree = ComparePicker({ page: "play-2d", focus: "tpe", selected: ["random"], onChange });
    const buttons = findElements(tree, ({ type }) => type === "button");
    expect(buttons).toHaveLength(3);
    buttons.forEach((button) => button.props.onClick?.());
    expect(onChange.mock.calls).toEqual([[["random", "gp"]], [[]]]);
  });

  it("lists page-supported samplers other than the focus", () => {
    expect(compareOptionsForPage("play-2d", "gp").map(({ id }) => id)).toEqual(["tpe", "random"]);
    expect(compareOptionsForPage("play-3d", "cmaes").map(({ id }) => id)).toEqual(["tpe", "gp", "random"]);
    expect(compareOptionsForPage("play-2d", "random").map(({ id }) => id)).toEqual(["tpe", "gp"]);
    expect(compareOptionsForPage("play-3d", "random").map(({ id }) => id)).toEqual(["tpe", "cmaes", "gp"]);
    expect(getSampler("random")).toMatchObject({ id: "random", colorName: "gray", dashed: true, supportsConstraints: true });
  });
});

describe("Compare performance curves", () => {
  it("draws colored series and endpoints and describes every line style", () => {
    const html = renderToStaticMarkup(<ProgressPlot title="Best so far" definition="Gap to the optimum."
      tpe={[4, 2, 1]} random={[4, 3, 2]} currentLabel="TPE" extraSeries={[
        { id: "cmaes", label: "CMA-ES", values: [6, 1, 1], colorToken: "--sampler-cmaes", colorName: "green" },
        { id: "gp", label: "GP", values: [7, 3], colorToken: "--sampler-gp", colorName: "purple", dashed: true },
      ]} />);
    expect(html).toContain("Best so far: TPE, CMA-ES, GP, Random");
    expect(html).toContain("TPE is solid blue. CMA-ES is solid green. GP is dashed purple. Random is dashed gray.");
    expect(html.match(/class="extra-progress-line"/g)).toHaveLength(2);
    expect(html.match(/class="extra-progress-point"/g)).toHaveLength(2);
    expect(html.match(/class="random-progress-line"/g)).toHaveLength(1);
    expect(html).toContain("--series-color:var(--sampler-gp);--series-dash:7 5");
    expect(html).toContain("--series-color:var(--sampler-cmaes);--series-dash:none");
  });

  it("builds compared-sampler curves from their trial histories", () => {
    const trials = [{ id: 1, x: 0, y: 4 }, { id: 2, x: 1, y: 3 }];
    const html = renderToStaticMarkup(<ComparisonPanel trials={trials} currentLabel="TPE" randomTrials={trials} minimum={1}
      comparedTrials={[{ id: "gp", trials: [{ id: 1, x: -1, y: 2 }, { id: 2, x: 0, y: 1 }] }]} />);
    expect(html).toContain("GP is solid purple");
    expect(html.match(/class="extra-progress-line"/g)).toHaveLength(2);
    expect(html).toContain("--series-color:var(--sampler-random);--series-dash:7 5");
    expect(html).toContain("comparison-scoreboard");
    expect(html).toMatch(/<tr[^>]*data-current="true"[^>]*>.*?class="comparison-viewing-tag">Viewing<\/span>/);
    expect(html).toContain("comparison-num");
    const withoutRandom = renderToStaticMarkup(<ProgressPlot title="Best" definition="Best" tpe={[4, 2]} currentLabel="TPE" />);
    expect(withoutRandom).not.toContain('class="random-progress-line"');
  });

  it("renders line and step curves with different geometry", () => {
    const plot = (curve: "line" | "step") => renderToStaticMarkup(<ProgressPlot title="Best" definition="Best" tpe={[4, 2, 1]} random={[5, 3, 2]} currentLabel="TPE" curve={curve} />);
    const line = plot("line");
    const step = plot("step");
    const path = (html: string) => html.match(/<path d="([^"]+)" class="tpe-progress-line"/)?.[1];
    expect(path(line)).toMatch(/ L/);
    expect(path(step)).toMatch(/ H.* V/);
    expect(path(line)).not.toBe(path(step));
  });
});

describe("Compare share links", () => {
  it("defaults to Random and round-trips explicit selections", () => {
    expect(read2D(null).compare).toEqual(["random"]);
    expect(read3D(null).compare).toEqual(["random"]);
    for (const [compare, encoded] of [[ ["random"], null ], [ [], "none" ], [ ["gp"], "gp" ], [ ["gp", "random"], "gp,random" ]] as const) {
      const experiment: ShareExperiment = { page: "play-2d", preset: "multimodal", settings: settings2D, compare: [...compare] };
      const params = readRoute(new URL(createShareUrl(url, experiment, 42)).hash).share;
      expect(params?.get("compare") ?? null).toBe(encoded);
      expect(read2D(params).compare).toEqual(compare);
    }
  });

  it("drops duplicate, invalid, focus, wrong-page and incompatible IDs while preserving the order", () => {
    expect(read2D(new URLSearchParams("compare=random,gp,random,tpe,cmaes,invalid")).compare).toEqual(["random", "gp"]);
    expect(read3D(new URLSearchParams("constraint=disk&compare=cmaes,random,tpe,gp")).compare).toEqual(["random"]);
    expect(read3D(new URLSearchParams("sampler=gp&constraint=disk&compare=tpe,cmaes,random")).compare).toEqual(["tpe", "random"]);
  });
});

describe("Compare in Play", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("Worker", FakeGpSeekWorker);
    FakeGpSeekWorker.instances = [];
    FakeGpSeekWorker.hold = false;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("keeps 2D comparisons in Performance and swaps focus in lockstep", async () => {
    const render = renderStatefully(() => Play2D({ active: true, hidden: false, sharedSettings: null, visit: 0, navigation: 0 }));
    const comparison = () => propsOf(render(), ProgressComparison);
    expect(comparison().compare).toEqual(["random"]);
    const markup = () => renderToStaticMarkup(render());
    expect(markup()).not.toMatch(/compare-observations|compare-point|is-comparing|compare-legend|Performance · vs/);
    propsOf(render(), PlaybackControls).onMove(3);
    comparison().onCompareChange?.(["gp", "random"]);
    await vi.runAllTimersAsync();
    expect(comparison().compare).toEqual(["gp", "random"]);
    expect(comparison().comparedTrials?.[0].trials).toHaveLength(3);
    expect(markup()).toContain("Viewing TPE · Comparing with GP, Random");
    expect(markup()).toContain("Performance");
    expect(markup()).not.toContain("Performance · vs");
    comparison().onCompareChange?.(["gp"]);
    expect(comparison().compare).toEqual(["gp"]);
    comparison().onCompareChange?.(["gp", "random"]);
    comparison().onFocusSampler?.("gp");
    expect(comparison().compare).toEqual(["tpe", "random"]);
    expect(propsOf(render(), PlaybackControls).step).toBe(3);
    expect(comparison().active).toBe(false);
    comparison().onSeek?.(1);
    expect(comparison().comparedTrials?.[0].trials).toHaveLength(1);
  });

  it.each(["toggle", "comparison"])("focuses Random in 2D via %s and follows its history", async (method) => {
    const render = renderStatefully(() => Play2D({ active: true, hidden: false, sharedSettings: null, visit: 0, navigation: 0 }));
    if (method === "toggle") clickButton(render(), "Random");
    else propsOf(render(), ProgressComparison).onFocusSampler?.("random");
    expect(propsOf(render(), ProgressComparison).compare).toEqual(["tpe"]);
    expect(propsOf(render(), RandomSettingsPanel)).toBeDefined();
    for (const step of [1, 5, 2, 0]) {
      propsOf(render(), PlaybackControls).onMove(step);
      await vi.runAllTimersAsync();
      expect(propsOf(render(), ProgressComparison).trials).toEqual(randomOneParamTrials(42, "multimodal").slice(0, step));
    }
  });

  it.each(["none", "disk"] as const)("focuses Random in 3D with constraint %s", async (constraint) => {
    const render = renderStatefully(() => Play3D({ initialViewMode: "top", startWithStartup: false, sharedSettings: new URLSearchParams(`constraint=${constraint}`) }));
    const [details] = findElements(render(), ({ props }) => props.className === "performance-monitor");
    (details.props as React.DetailsHTMLAttributes<HTMLDetailsElement>).onToggle?.({ currentTarget: { open: true } } as React.ToggleEvent<HTMLDetailsElement>);
    propsOf(render(), Play3DPerformance).onFocusSampler?.("random");
    expect(propsOf(render(), Play3DPerformance).compare).toEqual(["tpe"]);
    expect(propsOf(render(), RandomSettingsPanel)).toBeDefined();
    expect(renderToStaticMarkup(render())).not.toContain("cmaes-constraint-notice");
    for (const step of [1, 5, 2]) {
      propsOf(render(), PlaybackControls).onMove(step);
      await vi.runAllTimersAsync();
      expect(propsOf(render(), Play3DPerformance).trials).toEqual(randomTwoParamTrials(42, "multimodal", constraint).slice(0, step));
    }
    propsOf(render(), Play3DPerformance).onFocusSampler?.("tpe");
    expect(propsOf(render(), Play3DPerformance).compare).toEqual(["random"]);
  });

  describe("2D cooperative seeking", () => {
    const play2D = () => renderStatefully(() => Play2D({ active: true, hidden: false, sharedSettings: null, visit: 0, navigation: 0 }));
    const snapshot = (render: ReturnType<typeof play2D>) => {
      const tree = render();
      const { step, targetStep } = propsOf(tree, PlaybackControls);
      const { trials, comparedTrials, currentSampler } = propsOf(tree, ProgressComparison);
      return { step, targetStep, trials, currentSampler, compared: comparedTrials?.map(({ id, trials }) => ({ id, trials })) ?? [] };
    };
    // Reference histories built with single synchronous steps.
    function stepped(target: number, compare: SamplerId[] = ["random"]) {
      const render = play2D();
      propsOf(render(), ProgressComparison).onCompareChange?.(compare);
      for (let step = 1; step <= target; step++) propsOf(render(), PlaybackControls).onMove(step);
      return snapshot(render);
    }

    it("commits a single active GP step from the rendered preview without refitting", () => {
      const render = play2D();
      propsOf(render(), ProgressComparison).onFocusSampler?.("gp");
      const { gpSettings } = propsOf(render(), GpSettingsPanel).experiment;
      const past = gpSettings.startupTrials + 2;
      for (let step = 1; step <= past; step++) propsOf(render(), PlaybackControls).onMove(step);
      const { onMove, step } = propsOf(render(), PlaybackControls);
      expect(step).toBe(past);
      const spy = vi.spyOn(linalg, "choleskyDecompose");
      try {
        onMove(past + 1);
        expect(spy).not.toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
      const state = snapshot(render);
      expect(state).toMatchObject({ step: past + 1, targetStep: null, currentSampler: "gp" });
      expect(state.trials).toEqual(moveOneParamGpPlayback(emptyOneParamGpPlayback(), past + 1, 42, gpSettings, "multimodal").trials);
    });

    it("moves TPE up to eight trials synchronously", () => {
      const render = play2D();
      propsOf(render(), PlaybackControls).onMove(8);
      const state = snapshot(render);
      expect(state).toMatchObject({ step: 8, targetStep: null });
      expect(state.trials).toEqual(stepped(8).trials);
    });

    it("yields during long TPE jumps and matches synchronous playback", async () => {
      const render = play2D();
      propsOf(render(), PlaybackControls).onMove(20);
      expect(snapshot(render)).toMatchObject({ step: 0, targetStep: 20 });
      await vi.runAllTimersAsync();
      expect(snapshot(render)).toMatchObject({ step: 20, targetStep: null });
      expect(snapshot(render).trials).toEqual(stepped(20).trials);
    });

    it("publishes TPE and GP together and matches synchronous playback", async () => {
      const render = play2D();
      propsOf(render(), ProgressComparison).onCompareChange?.(["gp", "random"]);
      propsOf(render(), PlaybackControls).onMove(5);
      // TPE alone would be immediate, but it waits for the GP seek.
      expect(snapshot(render)).toMatchObject({ step: 0, targetStep: 5 });
      expect(snapshot(render).compared[0].trials).toHaveLength(0);
      await vi.runAllTimersAsync();
      expect(snapshot(render)).toMatchObject({ step: 5, targetStep: null });
      propsOf(render(), PlaybackControls).onMove(12);
      expect(snapshot(render)).toMatchObject({ step: 5, targetStep: 12 });
      await vi.runAllTimersAsync();
      expect(snapshot(render)).toMatchObject({ step: 12, targetStep: null });
      const expected = stepped(12, ["gp", "random"]);
      expect(snapshot(render).trials).toEqual(expected.trials);
      expect(snapshot(render).compared).toEqual(expected.compared);
    });

    it("publishes nothing when the short TPE move fails after GP is ready, then retries", async () => {
      const move = vi.spyOn(playback, "movePlayback");
      try {
        const render = play2D();
        propsOf(render(), ProgressComparison).onCompareChange?.(["gp", "random"]);
        const before = snapshot(render);
        FakeGpSeekWorker.hold = true;
        propsOf(render(), PlaybackControls).onMove(5);
        expect(snapshot(render)).toMatchObject({ step: 0, targetStep: 5 });
        // TPE stays immediate, but runs only after the GP result is ready.
        move.mockImplementationOnce(() => { throw new Error("TPE failed"); });
        lastGpWorker().reply();
        await vi.runAllTimersAsync();
        expect(move).toHaveBeenCalledTimes(1);
        expect(renderToStaticMarkup(render())).toContain("Could not finish moving");
        expect(snapshot(render)).toEqual(before);

        FakeGpSeekWorker.hold = false;
        propsOf(render(), PlaybackControls).onMove(5);
        await vi.runAllTimersAsync();
        expect(renderToStaticMarkup(render())).not.toContain("Could not finish moving");
        expect(snapshot(render)).toEqual({ ...stepped(5, ["gp", "random"]), targetStep: null });
      } finally {
        move.mockRestore();
      }
    });

    it("keeps the previous trial and compared histories when cancelled or edited", async () => {
      const render = play2D();
      propsOf(render(), ProgressComparison).onCompareChange?.(["gp", "random"]);
      propsOf(render(), PlaybackControls).onMove(1);
      const before = snapshot(render);
      expect(before.step).toBe(1);

      propsOf(render(), PlaybackControls).onMove(15);
      expect(snapshot(render).targetStep).toBe(15);
      clickButton(render(), "Cancel");
      await vi.runAllTimersAsync();
      expect(snapshot(render)).toEqual(before);

      propsOf(render(), PlaybackControls).onMove(15);
      const panel = propsOf(render(), ModelSettingsPanel);
      panel.onChange(panel.experiment.settings);
      await vi.runAllTimersAsync();
      expect(snapshot(render)).toMatchObject({ step: 1, targetStep: null, compared: before.compared });
    });

    it("publishes only the latest target after rapid retargeting", async () => {
      const render = play2D();
      propsOf(render(), ProgressComparison).onCompareChange?.(["gp", "random"]);
      FakeGpSeekWorker.hold = true;
      propsOf(render(), PlaybackControls).onMove(20);
      const obsolete = lastGpWorker();
      const late = obsolete.onmessage!;
      propsOf(render(), PlaybackControls).onMove(10);
      const replacement = lastGpWorker();
      expect(snapshot(render)).toMatchObject({ step: 0, targetStep: 10 });
      late({ data: respondToGpSeek(obsolete.request!) } as MessageEvent<GpSeekResponse>);
      await vi.runAllTimersAsync();
      expect(snapshot(render)).toMatchObject({ step: 0, targetStep: 10 });
      replacement.reply();
      await vi.runAllTimersAsync();
      expect(snapshot(render)).toMatchObject({ step: 10, targetStep: null });
      late({ data: respondToGpSeek(obsolete.request!) } as MessageEvent<GpSeekResponse>);
      await vi.runAllTimersAsync();
      const expected = stepped(10, ["gp", "random"]);
      expect(snapshot(render)).toEqual({ ...expected, targetStep: null });
      expect(obsolete.terminated).toBe(true);
    });

    it("terminates a delayed GP worker on cancel and ignores its late reply", async () => {
      const render = play2D();
      propsOf(render(), ProgressComparison).onCompareChange?.(["gp", "random"]);
      propsOf(render(), PlaybackControls).onMove(1);
      const before = snapshot(render);
      FakeGpSeekWorker.hold = true;
      propsOf(render(), PlaybackControls).onMove(15);
      const worker = lastGpWorker();
      expect(worker.request).toMatchObject({ kind: "one-param", target: 15 });
      const late = worker.onmessage!;
      clickButton(render(), "Cancel");
      expect(worker.terminated).toBe(true);
      late({ data: respondToGpSeek(worker.request!) } as MessageEvent<GpSeekResponse>);
      await vi.runAllTimersAsync();
      expect(snapshot(render)).toEqual(before);
    });

    it("reports a GP worker error without publishing either history", async () => {
      const render = play2D();
      propsOf(render(), ProgressComparison).onCompareChange?.(["gp", "random"]);
      const before = snapshot(render);
      FakeGpSeekWorker.hold = true;
      propsOf(render(), PlaybackControls).onMove(5);
      lastGpWorker().fail("worker crashed");
      await vi.runAllTimersAsync();
      expect(snapshot(render).targetStep).toBeNull();
      expect(lastGpWorker().terminated).toBe(true);
      expect(renderToStaticMarkup(render())).toContain("Could not finish moving");
      expect(snapshot(render)).toEqual(before);
    });

    it("catches up a newly focused or compared sampler cooperatively and cancels cleanly", async () => {
      const render = play2D();
      propsOf(render(), PlaybackControls).onMove(6);
      clickButton(render(), "GP");
      expect(snapshot(render)).toMatchObject({ step: 6, targetStep: 6, currentSampler: "tpe" });
      clickButton(render(), "Cancel");
      await vi.runAllTimersAsync();
      expect(snapshot(render)).toMatchObject({ step: 6, targetStep: null, currentSampler: "tpe" });

      propsOf(render(), ProgressComparison).onCompareChange?.(["gp", "random"]);
      expect(propsOf(render(), ProgressComparison).compare).toEqual(["random"]);
      await vi.runAllTimersAsync();
      expect(propsOf(render(), ProgressComparison).compare).toEqual(["gp", "random"]);
      expect(snapshot(render).compared[0].trials).toEqual(stepped(6, ["gp", "random"]).compared[0].trials);

      propsOf(render(), ProgressComparison).onFocusSampler?.("gp");
      expect(snapshot(render)).toMatchObject({ step: 6, currentSampler: "gp", targetStep: null });
      propsOf(render(), PlaybackControls).onMove(16);
      expect(snapshot(render)).toMatchObject({ step: 6, targetStep: 16 });
      await vi.runAllTimersAsync();
      expect(snapshot(render)).toMatchObject({ step: 16, targetStep: null });
      const tpeSampler = stepped(16, ["gp", "random"]);
      expect(snapshot(render).trials).toEqual(tpeSampler.compared[0].trials);
      expect(snapshot(render).compared[0]).toEqual({ id: "tpe", trials: tpeSampler.trials });
    });
  });

  it("drops deferred 3D observations on restart", () => {
    const render = renderStatefully(() => Play3D());
    const defer = vi.mocked(React.useDeferredValue);
    propsOf(render(), PlaybackControls).onMove(1);
    const first = render();
    const previous = defer.mock.calls.at(-1)![0];
    propsOf(first, PlaybackControls).onMove(2);
    defer.mockReturnValueOnce(previous);
    const updating = render();
    expect(propsOf(updating, PlaybackControls).step).toBe(2);
    const plot = propsOf(updating, Play3DPlot);
    expect(plot.model?.trials).toHaveLength(1);

    propsOf(updating, Play3DConstraintSettings).onPresetChange("disk");
    defer.mockReturnValueOnce(previous);
    const reset = propsOf(render(), Play3DPlot);
    expect(reset.constraintPreset).toBe("disk");
    expect(reset.model?.trials).toHaveLength(0);
  });

  it("keeps 3D canvas free of comparison items while seeking, swapping and filtering", async () => {
    const render = renderStatefully(() => Play3D({ initialViewMode: "top" }));
    const [details] = findElements(render(), ({ props }) => props.className === "performance-monitor");
    (details.props as React.DetailsHTMLAttributes<HTMLDetailsElement>).onToggle?.({ currentTarget: { open: true } } as React.ToggleEvent<HTMLDetailsElement>);
    const performance = () => propsOf(render(), Play3DPerformance);
    expect(performance().compare).toEqual(["random"]);
    propsOf(render(), PlaybackControls).onMove(2);
    await vi.runAllTimersAsync();
    expect(propsOf(render(), PlaybackControls).step).toBe(2);
    performance().onCompareChange?.(["cmaes", "gp", "random"]);
    await vi.runAllTimersAsync();
    expect(performance().compare).toEqual(["cmaes", "gp", "random"]);
    const assertNoOverlays = () => {
      const props = propsOf(render(), Play3DPlot);
      vi.mocked(Play3DCanvas).mockClear();
      renderToStaticMarkup(<Play3DPlot {...props} />);
      const { items } = vi.mocked(Play3DCanvas).mock.calls[0][0];
      expect(items.filter(({ kind }) => String(kind).startsWith("compare-"))).toHaveLength(0);
    };
    assertNoOverlays();
    expect(performance().comparedTrials?.map(({ trials }) => trials.length)).toEqual([2, 2, 2]);
    propsOf(render(), PlaybackControls).onMove(5);
    await vi.runAllTimersAsync();
    expect(propsOf(render(), PlaybackControls).step).toBe(5);
    expect(performance().comparedTrials?.map(({ trials }) => trials.length)).toEqual([5, 5, 5]);
    performance().onFocusSampler?.("cmaes");
    expect(performance().compare).toEqual(["tpe", "gp", "random"]);
    expect(propsOf(render(), PlaybackControls).step).toBe(5);
    performance().onSeek?.(2);
    await vi.runAllTimersAsync();
    expect(propsOf(render(), PlaybackControls).step).toBe(2);
    assertNoOverlays();
    clickButton(render(), "TPE");
    propsOf(render(), Play3DConstraintSettings).onPresetChange("disk");
    expect(performance().compare).toEqual(["random"]);
    expect(propsOf(render(), PlaybackControls).step).toBe(0);
    assertNoOverlays();
  });

  it("commits only the latest CMA-ES edit and keeps comparison history aligned", async () => {
    const render = renderStatefully(() => Play3D({ initialViewMode: "top", sharedSettings: new URLSearchParams("sampler=cmaes&compare=tpe") }));
    const [details] = findElements(render(), ({ props }) => props.className === "performance-monitor");
    (details.props as React.DetailsHTMLAttributes<HTMLDetailsElement>).onToggle?.({ currentTarget: { open: true } } as React.ToggleEvent<HTMLDetailsElement>);
    propsOf(render(), PlaybackControls).onMove(200);
    await vi.runAllTimersAsync();
    const panel = () => propsOf(render(), CmaEsSettingsPanel);
    const performance = () => propsOf(render(), Play3DPerformance);
    const before = performance().trials;
    const settings = panel().experiment.cmaEsSettings!;
    const first = { ...settings, populationSize: 8 };
    const last = { ...first, sigma0: 2, x0: { x1: 1, x2: -1 } };
    panel().onChange(first);
    expect(panel().draftSettings).toEqual(first);
    expect(panel().experiment.cmaEsSettings).toEqual(settings);
    expect(performance().trials).toEqual(before);
    panel().onChange(last);
    await vi.runAllTimersAsync();
    expect(panel().experiment.cmaEsSettings).toEqual(last);
    expect(panel().draftSettings).toBeNull();
    expect(performance().trials).toEqual(moveTwoParamCmaEsPlayback(emptyTwoParamCmaEsPlayback(), 200, 42, last, "multimodal").trials);
    expect(performance().comparedTrials?.find(({ id }) => id === "tpe")?.trials).toHaveLength(200);
    const committed = performance().trials;
    panel().onChange(first);
    clickButton(render(), "Cancel");
    await vi.runAllTimersAsync();
    expect(panel().experiment.cmaEsSettings).toEqual(last);
    expect(panel().draftSettings).toBeNull();
    expect(performance().trials).toEqual(committed);
  });

  describe("3D GP worker seeking", () => {
    const play3D = () => renderStatefully(() => Play3D({ initialViewMode: "top", startWithStartup: false }));
    const history = (render: ReturnType<typeof play3D>) => {
      const tree = render();
      const { comparedTrials } = propsOf(tree, Play3DPerformance);
      return { step: propsOf(tree, PlaybackControls).step, targetStep: propsOf(tree, PlaybackControls).targetStep,
        gp: comparedTrials?.find(({ id }) => id === "gp")?.trials };
    };
    const withGp = () => {
      const render = play3D();
      const [details] = findElements(render(), ({ props }) => props.className === "performance-monitor");
      (details.props as React.DetailsHTMLAttributes<HTMLDetailsElement>).onToggle?.({ currentTarget: { open: true } } as React.ToggleEvent<HTMLDetailsElement>);
      propsOf(render(), Play3DPerformance).onCompareChange?.(["gp", "random"]);
      return render;
    };
    const inspection = (render: ReturnType<typeof play3D>) =>
      findElements(render(), ({ props }) => props.className === "scene-inspection")[0].props.children;

    it("publishes the worker GP history with TPE and matches single steps", async () => {
      const stepped = withGp();
      for (let step = 1; step <= 5; step++) propsOf(stepped(), PlaybackControls).onMove(step);
      const render = withGp();
      FakeGpSeekWorker.hold = true;
      propsOf(render(), PlaybackControls).onMove(5);
      expect(history(render)).toMatchObject({ step: 0, targetStep: 5, gp: [] });
      expect(lastGpWorker().request).toMatchObject({ kind: "two-param", target: 5 });
      lastGpWorker().reply();
      await vi.runAllTimersAsync();
      expect(history(render)).toMatchObject({ step: 5, targetStep: null });
      expect(lastGpWorker().terminated).toBe(true);
      expect(history(render).gp).toHaveLength(5);
      expect(history(render)).toEqual(history(stepped));
    });

    it("terminates a delayed GP worker on cancel and ignores its late reply", async () => {
      const render = withGp();
      propsOf(render(), PlaybackControls).onMove(1);
      const before = history(render);
      FakeGpSeekWorker.hold = true;
      propsOf(render(), PlaybackControls).onMove(6);
      const worker = lastGpWorker();
      const late = worker.onmessage!;
      clickButton(render(), "Cancel");
      expect(worker.terminated).toBe(true);
      late({ data: respondToGpSeek(worker.request!) } as MessageEvent<GpSeekResponse>);
      await vi.runAllTimersAsync();
      expect(history(render)).toEqual(before);
    });

    it("publishes nothing when the immediate GP move fails after CMA-ES is ready, then retries", async () => {
      const original = twoParamGp.moveTwoParamGpPlayback;
      let failures = 0;
      const move = vi.spyOn(twoParamGp, "moveTwoParamGpPlayback").mockImplementation((state, target, ...rest) => {
        if (state.trials.length === 4 && target === 5 && failures++ === 0) throw new Error("GP failed");
        return original(state, target, ...rest);
      });
      try {
        const performance = (render: ReturnType<typeof play3D>) => propsOf(render(), Play3DPerformance);
        const render = withGp();
        propsOf(render(), PlaybackControls).onMove(4);
        await vi.runAllTimersAsync();
        // Hide the GP history at step 4 while TPE moves on, so GP is one step behind.
        performance(render).onCompareChange?.(["random"]);
        propsOf(render(), PlaybackControls).onMove(5);
        expect(history(render)).toMatchObject({ step: 5, targetStep: null });

        performance(render).onCompareChange?.(["cmaes", "gp", "random"]);
        expect(history(render).targetStep).toBe(5);
        expect(failures).toBe(0);
        await vi.runAllTimersAsync();
        expect(failures).toBe(1);
        expect(inspection(render)).toBe("GP failed");
        expect(performance(render).compare).toEqual(["random"]);
        expect(history(render)).toMatchObject({ step: 5, targetStep: null });

        performance(render).onCompareChange?.(["cmaes", "gp", "random"]);
        // CMA-ES was not published by the failed attempt, so it must seek again.
        expect(history(render).targetStep).toBe(5);
        await vi.runAllTimersAsync();
        const stepped = withGp();
        propsOf(stepped(), Play3DPerformance).onCompareChange?.(["cmaes", "gp", "random"]);
        for (let step = 1; step <= 5; step++) propsOf(stepped(), PlaybackControls).onMove(step);
        expect(performance(render).compare).toEqual(["cmaes", "gp", "random"]);
        expect(performance(render).comparedTrials).toEqual(performance(stepped).comparedTrials);
        expect(history(render)).toMatchObject({ step: 5, targetStep: null });
      } finally {
        move.mockRestore();
      }
    });

    it("reports a GP worker error without publishing any history", async () => {
      const render = withGp();
      const before = history(render);
      FakeGpSeekWorker.hold = true;
      propsOf(render(), PlaybackControls).onMove(4);
      lastGpWorker().fail("worker crashed");
      await vi.runAllTimersAsync();
      expect(history(render).targetStep).toBeNull();
      expect(lastGpWorker().terminated).toBe(true);
      expect(inspection(render)).toBe("worker crashed");
      expect(history(render)).toEqual(before);
    });
  });
});


describe("Inspection invalidation state", () => {
  it("clears on close or rewind beyond a pin and keeps valid inspection", () => {
    expect(inspectionInvalidated(false, true, 3, 5)).toBe(true);
    expect(inspectionInvalidated(true, true, 3, 2)).toBe(true);
    expect(inspectionInvalidated(true, true, 3, 3)).toBe(false);
    expect(inspectionInvalidated(true, false, null, 0)).toBe(false);
  });
});

describe("Comparison inspection", () => {
  for (const page of ["2D", "3D"] as const) {
    for (const input of ["keyboard", "pointer"] as const) {
      it(`clears a ${input} pin after ${page}-style history resets or rewinds past it`, () => {
        let step = 3;
        const render = renderStatefully(() => ProgressPlot({
          title: `${page} progress`, definition: "", tpe: [4, 2, 1, 0.5].slice(0, step),
          random: [5, 3, 2, 1].slice(0, step), currentLabel: "TPE", onSeek: () => {},
          ...(page === "3D" ? { third: { label: "Third", values: [6, 4, 3, 2].slice(0, step) } } : {}),
        }));
        const html = () => renderToStaticMarkup(render());
        const pin = () => {
          const tree = render();
          if (input === "keyboard") {
            const scrub = findElements(tree, ({ props }) => props.className === "comparison-scrub sr-only")[0];
            (scrub.props.onChange as unknown as (event: unknown) => void)({ target: { value: "2" } });
          } else {
            const svg = findElements(tree, ({ type }) => type === "svg")[0];
            (svg.props.onClick as unknown as (event: unknown) => void)({
              clientX: 125.8, clientY: 100,
              currentTarget: { getScreenCTM: () => null, getBoundingClientRect: () => ({ left: 0, top: 0, width: 720, height: 400 }) },
            });
          }
          expect(html()).toContain("Rewind to trial 2");
        };
        pin();
        step = 4;
        expect(html()).toContain("Rewind to trial 2");
        step = 0;
        expect(html()).not.toContain("Rewind to trial 2");
        step = 3;
        expect(html()).not.toContain("comparison-inspect-line");
        expect(html()).not.toContain("Rewind to trial 2");
        pin();
        step = 2;
        expect(html()).toContain('aria-label="Clear pinned trial"');
        step = 1;
        expect(html()).not.toContain('aria-label="Clear pinned trial"');
        step = 3;
        expect(html()).not.toContain("comparison-inspect-line");
        expect(html()).not.toContain("Rewind to trial 2");
      });
    }
  }

  it("maps fractions to available trials and rejects invalid inputs", () => {
    expect(trialAtFraction(0.5, 11, 11)).toBe(6);
    expect(trialAtFraction(-1, 11, 11)).toBe(1);
    expect(trialAtFraction(2, 11, 11)).toBe(11);
    expect(trialAtFraction(0.9, 20, 11)).toBe(11);
    expect(trialAtFraction(0.5, 11, 0)).toBeNull();
    expect(trialAtFraction(0.5, 1, 5)).toBeNull();
    expect(trialAtFraction(NaN, 11, 5)).toBeNull();
  });

  it("pins, rewinds and clears keyboard inspection", () => {
    const onSeek = vi.fn();
    const render = renderStatefully(() => ProgressPlot({ title: "Progress", definition: "", tpe: [4, 2, 1], random: [5, 3, 2], tpeBest: [8, 6, 4], currentLabel: "TPE", onSeek }));
    const scrub = () => findElements(render(), ({ props }) => props.className === "comparison-scrub sr-only")[0];
    (scrub().props.onChange as unknown as (event: unknown) => void)({ target: { value: "2" } });
    let html = renderToStaticMarkup(render());
    expect(html).toContain('class="comparison-num">6.000</td>');
    expect(html).toContain('class="comparison-num">2.000</td>');
    expect(html).toContain('class="comparison-inspect-line"');
    expect(html).toContain('comparison-inspect-point');
    expect(html).toContain('Rewind to trial 2');
    expect(html).toContain('aria-label="Clear pinned trial"');
    findElements(render(), ({ props }) => props.className === "comparison-rewind")[0].props.onClick?.();
    expect(onSeek).toHaveBeenCalledWith(2);
    expect(renderToStaticMarkup(render())).not.toContain('comparison-inspect-line');
    const preventDefault = vi.fn();
    const key = () => (scrub().props as React.InputHTMLAttributes<HTMLInputElement>).onKeyDown?.({ key: "Escape", preventDefault } as unknown as React.KeyboardEvent<HTMLInputElement>);
    key();
    expect(preventDefault).not.toHaveBeenCalled();
    (scrub().props.onChange as unknown as (event: unknown) => void)({ target: { value: "1" } });
    key();
    expect(preventDefault).toHaveBeenCalledOnce();
    html = renderToStaticMarkup(render());
    expect(html).not.toContain('comparison-inspect-line');
  });

  it("offers described focus buttons for every compared sampler", () => {
    const onFocusSampler = vi.fn();
    const trials = [{ id: 1, x: 0, y: 4 }];
    const tree = renderStatefully(() => ComparisonPanel({ trials, currentLabel: "TPE", randomTrials: trials, minimum: 1, comparedTrials: [{ id: "gp", trials }, { id: "cmaes", trials }], onFocusSampler }))();
    const plot = propsOf(tree, ProgressPlot);
    const render = renderStatefully(() => ProgressPlot(plot));
    const buttons = findElements(render(), ({ props }) => props.className === "comparison-focus-button");
    expect(buttons).toHaveLength(3);
    const html = renderToStaticMarkup(render());
    expect(html).toMatch(/aria-describedby="[^"]+-switch-hint"/);
    expect(html).toContain('Switch main view to this sampler');
    for (const button of buttons) {
      expect(button.props).not.toHaveProperty("aria-label");
      button.props.onClick?.();
    }
    expect(onFocusSampler.mock.calls.map(([id]) => id).sort()).toEqual(["cmaes", "gp", "random"]);
    const focusedGp = renderStatefully(() => ComparisonPanel({ trials, currentLabel: "GP", currentSampler: "gp", randomTrials: trials, minimum: 1, comparedTrials: [{ id: "tpe", trials }], onFocusSampler }))();
    const tpePlot = propsOf(focusedGp, ProgressPlot);
    expect(renderToStaticMarkup(<ProgressPlot {...tpePlot} />).match(/class="comparison-focus-button"/g)).toHaveLength(2);
    const constrained = renderToStaticMarkup(<ProgressPlot title="Progress" definition="" tpe={[1]} random={[2]} third={{ label: "Filling off", values: [3] }} currentLabel="Filling on" />);
    expect(constrained).not.toContain('comparison-focus-button');
  });
});
