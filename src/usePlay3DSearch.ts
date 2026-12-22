import type { TwoParamConstraintPreset } from "./twoParamConstraints";
import { runStagedSeek, seekPlayback, stageLater, stageNow, type StagedMove } from "./seekPlayback";
import { seekTwoParamPlayback } from "./seekTwoParamPlayback";
import { seekTwoParamGp } from "./gpSeek";
import { defaultPlaybackSpeed, type PlaybackSpeed } from "./playbackSpeed";
import type { GpSettings } from "./gpSettings";
import type { GpPreview } from "./gpPreview";
import { emptyTwoParamGpPlayback, moveTwoParamGpPlayback, type TwoParamGpProposal } from "./twoParamGp";
import { constrainSettings } from "./searchSettings";
import { readPlay3DSharedSearch, type SharedSearch } from "./shareSearch";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { twoParamDefaultModelSettings, twoParamObjectivePresets, emptyTwoParamPlayback, moveTwoParamPlayback, twoParamSettings, type DensityMode, type TwoParamObjectivePreset, type TwoParamModelSettings, type TwoParamPlayback, type TwoParamSearchSettings, type TwoParamTrial } from "./twoParamTpe";
import { getSampler, type SamplerId } from "./samplers";
import { emptyTwoParamRandomPlayback, moveTwoParamRandomPlayback, type TwoParamRandomPlayback } from "./randomBaseline";
import { emptyTwoParamCmaEsPlayback, moveTwoParamCmaEsPlayback, type TwoParamCmaEsSettings, type TwoParamSampler } from "./twoParamCmaEs";

export const domainWidth = 10;
const defaultSearch: SharedSearch<TwoParamObjectivePreset> = {
  seed: twoParamSettings.seed,
  preset: "multimodal",
  settings: { ...twoParamDefaultModelSettings, bandwidthRule: twoParamDefaultModelSettings.bandwidthRule ?? "constant" },
};

// Committed state that survives leaving Play 3D. Seeks, autoplay, and drafts are transient.
export interface Play3DSearchSnapshot {
  sampler: TwoParamSampler;
  compare: SamplerId[];
  mode: DensityMode;
  seed: number;
  objectivePreset: TwoParamObjectivePreset;
  constraintPreset: TwoParamConstraintPreset;
  settings: TwoParamModelSettings;
  gpSettings: GpSettings;
  cmaEsSettings: TwoParamCmaEsSettings;
  playbackSpeed: PlaybackSpeed;
  playback: TwoParamPlayback;
  cmaEsPlayback: TwoParamCmaEsPlayback;
  gpPlayback: TwoParamGpPlayback;
  randomPlayback: TwoParamRandomPlayback;
}
type TwoParamCmaEsPlayback = ReturnType<typeof emptyTwoParamCmaEsPlayback>;
type TwoParamGpPlayback = ReturnType<typeof emptyTwoParamGpPlayback>;

function initialSettings(sharedSettings: URLSearchParams | null) {
  const search = readPlay3DSharedSearch(sharedSettings, defaultSearch, twoParamObjectivePresets, twoParamSettings.count, domainWidth);
  return {
    sampler: search.sampler, compare: search.compare, mode: search.mode, seed: search.seed,
    objectivePreset: search.preset, constraintPreset: search.constraint, settings: search.settings,
    gpSettings: search.gpSettings, cmaEsSettings: search.cmaEsSettings, playbackSpeed: defaultPlaybackSpeed,
  };
}

// Keep the four histories together so a cancelled seek cannot publish a partial comparison.
// A retained snapshot takes precedence over shared settings and startup trials; callers must drop it for share links.
// Startup trials apply only to the initial state; restarts and Reset return to trial 0.
export function usePlay3DSearch(sharedSettings: URLSearchParams | null, setInspection: (message: string) => void,
  restore?: () => Play3DSearchSnapshot | null | undefined, startWithStartup = false) {
  // Only settings are kept as defaults. Each history has a single live state slot.
  const [initial] = useState(() => {
    const saved = restore?.();
    if (!saved) return initialSettings(sharedSettings);
    const { playback, cmaEsPlayback, gpPlayback, randomPlayback, ...settings } = saved;
    return settings;
  });
  const startup = startWithStartup && !sharedSettings && initial.sampler === "tpe"
    && Number.isInteger(initial.settings.startupTrials) && initial.settings.startupTrials > 0
    && initial.settings.startupTrials < twoParamSettings.count;
  const [playback, setPlayback] = useState(() => {
    const retained = restore?.();
    if (retained) return retained.playback;
    const { settings, seed, mode, objectivePreset, constraintPreset } = initial;
    return startup
      ? moveTwoParamPlayback(emptyTwoParamPlayback(), settings.startupTrials, seed, mode, { ...settings, objectivePreset, constraintPreset })
      : emptyTwoParamPlayback();
  });
  const [cmaEsPlayback, setCmaEsPlayback] = useState(() => restore?.()?.cmaEsPlayback ?? emptyTwoParamCmaEsPlayback());
  const [gpPlayback, setGpPlayback] = useState(() => restore?.()?.gpPlayback ?? emptyTwoParamGpPlayback());
  const [randomPlayback, setRandomPlayback] = useState(() => {
    const retained = restore?.();
    if (retained) return retained.randomPlayback;
    const { settings, seed, objectivePreset, constraintPreset, compare } = initial;
    // Keep a compared Random run on the same startup step so the sparkline and Performance panel stay in sync.
    return startup && compare.includes("random")
      ? moveTwoParamRandomPlayback(emptyTwoParamRandomPlayback(), settings.startupTrials, seed, objectivePreset, constraintPreset)
      : emptyTwoParamRandomPlayback();
  });
  const [gpSettings, setGpSettings] = useState(initial.gpSettings);
  const [sampler, setSampler] = useState(initial.sampler);
  const [compare, setCompare] = useState(initial.compare);
  const [cmaEsSettings, setCmaEsSettings] = useState(initial.cmaEsSettings);
  const [cmaEsDraft, setCmaEsDraft] = useState<TwoParamCmaEsSettings | null>(null);
  const isCmaEs = sampler === "cmaes";
  const isGp = sampler === "gp";
  const isRandom = sampler === "random";
  const [seekTarget, setSeekTarget] = useState<number | null>(null);
  const seekController = useSeekController();
  function cancelSeek() {
    seekController.current?.abort();
    seekController.current = null;
    setSeekTarget(null);
    setCmaEsDraft(null);
  }
  useEffect(() => {
    if (seekTarget === null) return;
    function onEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      cancelSeek();
    }
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [seekTarget]);
  const [mode, setMode] = useState(initial.mode);
  const [settings, setSettings] = useState(initial.settings);
  const [objectivePreset, setObjectivePreset] = useState(initial.objectivePreset);
  const [constraintPreset, setConstraintPreset] = useState(initial.constraintPreset);
  const constrained = constraintPreset !== "none";
  const unsupported = !getSampler(sampler).supportsConstraints && constrained;
  const searchSettings = useMemo(() => ({ ...settings, objectivePreset, constraintPreset }), [settings, objectivePreset, constraintPreset]);
  function changeConstraint(preset: TwoParamConstraintPreset) {
    setConstraintPreset(preset);
    if (preset !== "none") {
      setSettings(constrainSettings);
      setCompare((current) => current.filter((id) => getSampler(id).supportsConstraints));
    }
    restart();
  }

  function pause() {
    cancelSeek();
    setPlaying(false);
    setInspection("");
  }

  function editTpeSettings(next: TwoParamModelSettings) {
    pause();
    setSettings(next);
  }

  function changeMode(next: DensityMode) {
    pause();
    setMode(next);
  }

  function changeObjective(preset: TwoParamObjectivePreset) {
    setObjectivePreset(preset);
    restart();
  }

  function newSeed() {
    setSeed(Math.floor(Math.random() * 100));
    restart();
  }

  function restart() {
    pause();
    setPlayback(emptyTwoParamPlayback());
    setCmaEsPlayback(emptyTwoParamCmaEsPlayback());
    setGpPlayback(emptyTwoParamGpPlayback());
    setRandomPlayback(emptyTwoParamRandomPlayback());
  }

  const [seed, setSeed] = useState(initial.seed);
  const [playing, setPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(initial.playbackSpeed);
  const activePlayback = isGp ? gpPlayback : isCmaEs ? cmaEsPlayback : isRandom ? randomPlayback : playback;
  const step = activePlayback.trials.length;
  const complete = step === twoParamSettings.count;
  const comparedTrials = useMemo(() => {
    const trialsBySampler = { tpe: playback.trials, cmaes: cmaEsPlayback.trials, gp: gpPlayback.trials, random: randomPlayback.trials };
    return compare.map((id) => ({ id, trials: trialsBySampler[id].slice(0, step) }));
  }, [compare, playback.trials, cmaEsPlayback.trials, gpPlayback.trials, randomPlayback.trials, step]);
  const { moveTpe, moveCmaEs, moveRandom } = usePlaybackMoves(seed, mode, searchSettings, cmaEsSettings, objectivePreset, constraintPreset);
  const gpPreview = useRef<GpPreview<TwoParamTrial, TwoParamGpProposal> | undefined>(undefined);
  useEffect(() => {
    if (!playing || unsupported) return;
    if (complete) { setPlaying(false); return; }
    const timer = window.setTimeout(() => {
      if (isCmaEs || compare.includes("cmaes")) setCmaEsPlayback((current) => moveCmaEs(current, step + 1));
      if (isGp || compare.includes("gp")) {
        const preview = gpPreview.current;
        setGpPlayback((current) => moveTwoParamGpPlayback(current, step + 1, seed, gpSettings, objectivePreset, preview));
      }
      if (sampler === "tpe" || compare.includes("tpe")) setPlayback((current) => moveTpe(current, step + 1));
      if (isRandom || compare.includes("random")) setRandomPlayback((current) => moveRandom(current, step + 1));
      setInspection("");
    }, 1000 / playbackSpeed);
    return () => window.clearTimeout(timer);
  }, [playing, playbackSpeed, complete, step, sampler, isCmaEs, isGp, isRandom, compare, unsupported, moveTpe, moveCmaEs, moveRandom, seed, gpSettings, objectivePreset, setInspection]);

  const reportSeekError = (error: unknown) => setInspection(error instanceof Error ? error.message : "Could not complete the seek.");

  function moveRuns(next: number, ids: readonly SamplerId[], onComplete?: () => void, resetCmaEs = false) {
    const moves: StagedMove[] = [];
    function stage<State extends { trials: readonly TwoParamTrial[] }>(state: State, set: (result: State) => void,
      move: (state: State, target: number) => State, seek: (signal: AbortSignal) => Promise<State | null>) {
      moves.push(next <= state.trials.length + 1 ? stageNow(() => move(state, next), set) : stageLater(seek, set));
    }
    if (ids.includes("tpe")) stage(playback, setPlayback, moveTpe,
      (signal) => seekTwoParamPlayback(playback, next, seed, mode, searchSettings, signal));
    if (ids.includes("gp")) stage(gpPlayback, setGpPlayback,
      (current, target) => moveTwoParamGpPlayback(current, target, seed, gpSettings, objectivePreset, gpPreview.current),
      // GP catch-up runs in a worker so cancellation can terminate an in-flight proposal.
      (signal) => seekTwoParamGp({ state: gpPlayback, target: next, seed, settings: gpSettings, objectivePreset }, signal));
    if (ids.includes("cmaes")) {
      const from = resetCmaEs ? emptyTwoParamCmaEsPlayback() : cmaEsPlayback;
      stage(from, setCmaEsPlayback, moveCmaEs,
        (signal) => seekPlayback(from, (state) => state.trials.length, next, twoParamSettings.count, moveCmaEs, signal));
    }
    // Uniform draws are independent of history, so Random can always jump straight to the target.
    if (ids.includes("random")) moves.push(stageNow(() => moveRandom(randomPlayback, next), setRandomPlayback));
    void runStagedSeek({
      controller: seekController,
      moves,
      onStart: () => {
        setPlaying(false);
        setSeekTarget(next);
      },
      onPublish: onComplete,
      onError: reportSeekError,
      onFinish: () => setSeekTarget(null),
    });
  }

  function moveTo(next: number) {
    if (unsupported) return;
    pause();
    moveRuns(next, [sampler, ...compare]);
  }

  function changeCompare(next: SamplerId[]) {
    cancelSeek();
    moveRuns(step, next.filter((id) => !compare.includes(id)), () => setCompare(next));
  }

  function changeSampler(next: TwoParamSampler) {
    cancelSeek();
    if (next === sampler) return;
    setPlaying(false);
    setInspection("");
    const commit = () => {
      setCompare((current) => current.flatMap((id) => id !== next ? [id] : unsupported ? [] : [sampler]));
      setSampler(next);
    };
    if (constrained && !getSampler(next).supportsConstraints) {
      if (next === "cmaes") setCmaEsPlayback(emptyTwoParamCmaEsPlayback());
      if (next === "gp") setGpPlayback(emptyTwoParamGpPlayback());
      commit();
    } else if (compare.includes(next)) commit();
    else moveRuns(step, [next], commit, next === "cmaes");
  }

  function editCmaEsSettings(next: TwoParamCmaEsSettings) {
    pause();
    if (unsupported) {
      setCmaEsSettings(next);
      return;
    }
    const empty = emptyTwoParamCmaEsPlayback();
    const move = (state: typeof empty, target: number) => moveTwoParamCmaEsPlayback(state, target, seed, next, objectivePreset);
    const publish = (result: typeof empty) => {
      setCmaEsPlayback(result);
      setCmaEsSettings(next);
    };
    void runStagedSeek({
      controller: seekController,
      moves: [step <= 8 ? stageNow(() => move(empty, step), publish)
        : stageLater((signal) => seekPlayback(empty, (state) => state.trials.length, step, twoParamSettings.count, move, signal), publish)],
      onStart: () => {
        setCmaEsDraft(next);
        setSeekTarget(step);
      },
      onPublish: () => setCmaEsDraft(null),
      onError: (error) => {
        setCmaEsDraft(null);
        reportSeekError(error);
      },
      onFinish: () => setSeekTarget(null),
    });
  }

  function editGpSettings(next: GpSettings) {
    pause();
    setGpSettings(next);
  }

  function toggle() {
    cancelSeek();
    if (complete) moveTo(0);
    setPlaying(!playing || complete);
  }

  const snapshot = useMemo((): Play3DSearchSnapshot => ({
    sampler, compare, mode, seed, objectivePreset, constraintPreset, settings, gpSettings, cmaEsSettings, playbackSpeed,
    playback, cmaEsPlayback, gpPlayback, randomPlayback,
  }), [sampler, compare, mode, seed, objectivePreset, constraintPreset, settings, gpSettings, cmaEsSettings, playbackSpeed,
    playback, cmaEsPlayback, gpPlayback, randomPlayback]);

  return {
    snapshot, sampler, compare, mode, seed, objectivePreset, constraintPreset, settings, searchSettings, gpSettings, cmaEsSettings, cmaEsDraft,
    gpPreview, activePlayback, step, tpeStep: playback.trials.length, complete, unsupported, comparedTrials,
    changeSampler, changeCompare, changeConstraint, changeMode, changeObjective, newSeed,
    editTpeSettings, editGpSettings, editCmaEsSettings, cancelSeek,
    controls: {
      targetStep: seekTarget, step, limit: twoParamSettings.count, playing, speed: playbackSpeed,
      onSpeedChange: setPlaybackSpeed, onMove: moveTo, onToggle: toggle, disabled: unsupported,
    },
  };
}

// Keep long-lived callbacks outside the render scope that owns the histories.
function useSeekController() {
  const seekController = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => seekController.current?.abort(), []);
  return seekController;
}

function usePlaybackMoves(seed: number, mode: DensityMode, searchSettings: TwoParamSearchSettings,
  cmaEsSettings: TwoParamCmaEsSettings, objectivePreset: TwoParamObjectivePreset, constraintPreset: TwoParamConstraintPreset) {
  const moveTpe = useCallback((current: TwoParamPlayback, target: number) => moveTwoParamPlayback(current, target, seed, mode, searchSettings),
    [seed, mode, searchSettings]);
  const moveCmaEs = useCallback((current: TwoParamCmaEsPlayback, target: number) => moveTwoParamCmaEsPlayback(current, target, seed, cmaEsSettings, objectivePreset),
    [seed, cmaEsSettings, objectivePreset]);
  const moveRandom = useCallback((current: TwoParamRandomPlayback, target: number) => moveTwoParamRandomPlayback(current, target, seed, objectivePreset, constraintPreset),
    [seed, objectivePreset, constraintPreset]);
  return { moveTpe, moveCmaEs, moveRandom };
}
