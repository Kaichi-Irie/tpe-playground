import type { TwoParamConstraintPreset } from "./twoParamConstraints";
import { seekPlayback } from "./seekPlayback";
import { seekTwoParamPlayback } from "./seekTwoParamPlayback";
import { seekTwoParamGp } from "./gpSeek";
import { defaultPlaybackSpeed, type PlaybackSpeed } from "./playbackSpeed";
import type { GpSettings } from "./gpSettings";
import type { GpPreview } from "./gpPreview";
import { emptyTwoParamGpPlayback, moveTwoParamGpPlayback, type TwoParamGpProposal } from "./twoParamGp";
import { constrainSettings } from "./searchSettings";
import { readPlay3DSharedSearch, type SharedSearch } from "./shareSearch";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { twoParamDefaultModelSettings, twoParamObjectivePresets, emptyTwoParamPlayback, moveTwoParamPlayback, twoParamSettings, type DensityMode, type TwoParamObjectivePreset, type TwoParamModelSettings, type TwoParamTrial } from "./twoParamTpe";
import { getCompareSampler, getSampler, type CompareSamplerId } from "./samplers";
import { emptyTwoParamCmaEsPlayback, moveTwoParamCmaEsPlayback, type TwoParamCmaEsSettings, type TwoParamSampler } from "./twoParamCmaEs";

export const domainWidth = 10;
const defaultSearch: SharedSearch<TwoParamObjectivePreset> = {
  seed: twoParamSettings.seed,
  preset: "multimodal",
  settings: { ...twoParamDefaultModelSettings, bandwidthRule: twoParamDefaultModelSettings.bandwidthRule ?? "constant" },
};

// Keep the three histories together so a cancelled seek cannot publish a partial comparison.
export function usePlay3DSearch(sharedSettings: URLSearchParams | null, setInspection: (message: string) => void) {
  const [initialSearch] = useState(() => readPlay3DSharedSearch(
    sharedSettings, defaultSearch, twoParamObjectivePresets, twoParamSettings.count, domainWidth,
  ));
  const [playback, setPlayback] = useState(emptyTwoParamPlayback);
  const [cmaEsPlayback, setCmaEsPlayback] = useState(emptyTwoParamCmaEsPlayback);
  const [gpPlayback, setGpPlayback] = useState(emptyTwoParamGpPlayback);
  const [gpSettings, setGpSettings] = useState(initialSearch.gpSettings);
  const [sampler, setSampler] = useState(initialSearch.sampler);
  const [compare, setCompare] = useState(initialSearch.compare);
  const [cmaEsSettings, setCmaEsSettings] = useState(initialSearch.cmaEsSettings);
  const [cmaEsDraft, setCmaEsDraft] = useState<TwoParamCmaEsSettings | null>(null);
  const isCmaEs = sampler === "cmaes";
  const isGp = sampler === "gp";
  const [seekTarget, setSeekTarget] = useState<number | null>(null);
  const seekController = useRef<AbortController | null>(null);
  function cancelSeek() {
    seekController.current?.abort();
    seekController.current = null;
    setSeekTarget(null);
    setCmaEsDraft(null);
  }
  useLayoutEffect(() => () => seekController.current?.abort(), []);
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
  const [mode, setMode] = useState(initialSearch.mode);
  const [settings, setSettings] = useState<TwoParamModelSettings>(initialSearch.settings);
  const [objectivePreset, setObjectivePreset] = useState(initialSearch.preset);
  const [constraintPreset, setConstraintPreset] = useState(initialSearch.constraint);
  const constrained = constraintPreset !== "none";
  const unsupported = !getSampler(sampler).supportsConstraints && constrained;
  const searchSettings = useMemo(() => ({ ...settings, objectivePreset, constraintPreset }), [settings, objectivePreset, constraintPreset]);
  function changeConstraint(preset: TwoParamConstraintPreset) {
    setConstraintPreset(preset);
    if (preset !== "none") {
      setSettings(constrainSettings);
      setCompare((current) => current.filter((id) => getCompareSampler(id).supportsConstraints));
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
  }

  const [seed, setSeed] = useState(initialSearch.seed);
  const [playing, setPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(defaultPlaybackSpeed);
  const activePlayback = isGp ? gpPlayback : isCmaEs ? cmaEsPlayback : playback;
  const step = activePlayback.trials.length;
  const complete = step === twoParamSettings.count;
  const comparedTrials = useMemo(() => {
    const trialsBySampler = { tpe: playback.trials, cmaes: cmaEsPlayback.trials, gp: gpPlayback.trials };
    return compare.flatMap((id) => id === "random" ? [] : [{ id, trials: trialsBySampler[id].slice(0, step) }]);
  }, [compare, playback.trials, cmaEsPlayback.trials, gpPlayback.trials, step]);
  const moveTpe = useCallback((current: typeof playback, target: number) => moveTwoParamPlayback(current, target, seed, mode, searchSettings),
    [seed, mode, searchSettings]);
  const moveCmaEs = useCallback((current: typeof cmaEsPlayback, target: number) => moveTwoParamCmaEsPlayback(current, target, seed, cmaEsSettings, objectivePreset),
    [seed, cmaEsSettings, objectivePreset]);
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
      setInspection("");
    }, 1000 / playbackSpeed);
    return () => window.clearTimeout(timer);
  }, [playing, playbackSpeed, complete, step, sampler, isCmaEs, isGp, compare, unsupported, moveTpe, moveCmaEs, seed, gpSettings, objectivePreset, setInspection]);

  function moveRuns(next: number, ids: readonly CompareSamplerId[], onComplete?: () => void, resetCmaEs = false) {
    const immediate: (() => void)[] = [];
    const seeks: ((signal: AbortSignal) => Promise<(() => void) | null>)[] = [];
    function queue<State extends { trials: readonly TwoParamTrial[] }>(state: State, set: (result: State) => void,
      move: (state: State, target: number) => State, seek: (signal: AbortSignal) => Promise<State | null>) {
      if (next <= state.trials.length + 1) immediate.push(() => set(move(state, next)));
      else seeks.push(async (signal) => {
        const result = await seek(signal);
        return result === null ? null : () => set(result);
      });
    }
    if (ids.includes("tpe")) queue(playback, setPlayback, moveTpe,
      (signal) => seekTwoParamPlayback(playback, next, seed, mode, searchSettings, signal));
    if (ids.includes("gp")) queue(gpPlayback, setGpPlayback,
      (current, target) => moveTwoParamGpPlayback(current, target, seed, gpSettings, objectivePreset, gpPreview.current),
      // GP catch-up runs in a worker so cancellation can terminate an in-flight proposal.
      (signal) => seekTwoParamGp({ state: gpPlayback, target: next, seed, settings: gpSettings, objectivePreset }, signal));
    if (ids.includes("cmaes")) {
      const from = resetCmaEs ? emptyTwoParamCmaEsPlayback() : cmaEsPlayback;
      queue(from, setCmaEsPlayback, moveCmaEs,
        (signal) => seekPlayback(from, (state) => state.trials.length, next, twoParamSettings.count, moveCmaEs, signal));
    }
    const commit = () => {
      immediate.forEach((publish) => publish());
      onComplete?.();
    };
    if (!seeks.length) {
      commit();
      return;
    }

    setPlaying(false);
    const controller = new AbortController();
    seekController.current = controller;
    setSeekTarget(next);
    void Promise.all(seeks.map((seek) => seek(controller.signal))).then((results) => {
      if (controller.signal.aborted || results.some((publish) => publish === null)) return;
      results.forEach((publish) => publish?.());
      commit();
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        controller.abort();
        setInspection(error instanceof Error ? error.message : "Could not complete the seek.");
      }
    }).finally(() => {
      if (seekController.current !== controller) return;
      seekController.current = null;
      setSeekTarget(null);
    });
  }

  function moveTo(next: number) {
    if (unsupported) return;
    pause();
    moveRuns(next, [sampler, ...compare]);
  }

  function changeCompare(next: CompareSamplerId[]) {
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
    if (step <= 8) {
      setCmaEsPlayback(move(empty, step));
      setCmaEsSettings(next);
      return;
    }
    setCmaEsDraft(next);
    const controller = new AbortController();
    seekController.current = controller;
    setSeekTarget(step);
    void seekPlayback(empty, (state) => state.trials.length, step, twoParamSettings.count, move, controller.signal)
      .then((result) => {
        if (controller.signal.aborted || result === null) return;
        setCmaEsPlayback(result);
        setCmaEsSettings(next);
        setCmaEsDraft(null);
      }).catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setCmaEsDraft(null);
          setInspection(error instanceof Error ? error.message : "Could not complete the seek.");
        }
      }).finally(() => {
        if (seekController.current !== controller) return;
        seekController.current = null;
        setSeekTarget(null);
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

  return {
    sampler, compare, mode, seed, objectivePreset, constraintPreset, settings, searchSettings, gpSettings, cmaEsSettings, cmaEsDraft,
    gpPreview, activePlayback, step, tpeStep: playback.trials.length, complete, unsupported, comparedTrials,
    changeSampler, changeCompare, changeConstraint, changeMode, changeObjective, newSeed,
    editTpeSettings, editGpSettings, editCmaEsSettings, cancelSeek,
    controls: {
      targetStep: seekTarget, step, limit: twoParamSettings.count, playing, speed: playbackSpeed,
      onSpeedChange: setPlaybackSpeed, onMove: moveTo, onToggle: toggle, disabled: unsupported,
    },
  };
}
