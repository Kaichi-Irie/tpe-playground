import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defaultPlaybackSpeed, type PlaybackSpeed } from "./playbackSpeed";
import { readPlay2DSharedSearch, type SharedSearch } from "./shareSearch";
import { trialLimit, domain, type Trial } from "./oneParamTpe";
import { objectivePresets, type ObjectivePreset } from "./objectives";
import { emptyPlayback, keepObservations, movePlayback } from "./playback";
import type { GpSettings } from "./gpSettings";
import type { ModelSettings } from "./searchSettings";
import { prepareOneParamGpView, emptyOneParamGpPlayback, keepOneParamGpObservations, moveOneParamGpPlayback, proposeOneParamGp } from "./oneParamGp";
import type { SamplerId } from "./samplers";
import { runStagedSeek, seekPlayback, stageLater, stageNow, type StagedMove } from "./seekPlayback";
import { emptyOneParamRandomPlayback, moveOneParamRandomPlayback, proposeOneParamRandom } from "./randomBaseline";
import { seekOneParamGp } from "./gpSeek";

type Play2DSampler = "tpe" | "gp" | "random";

type Play2DSearchOptions = {
  active: boolean;
  sharedSettings: URLSearchParams | null;
  navigation: number;
  defaultSearch: SharedSearch<ObjectivePreset>;
  grid: readonly number[];
};

export const domainWidth = domain[1] - domain[0];
const noTrials: readonly Trial[] = [];
// TPE moves up to this many trials synchronously before switching to a cooperative seek.
const immediateTpeSteps = 8;

// Play 2D search state: shared settings, TPE and GP playback histories, GP conditioning
// with its single-step preview, cooperative seeks, and the selection they invalidate.
export function usePlay2DSearch({ active, sharedSettings, navigation, defaultSearch, grid }: Play2DSearchOptions) {
  const [search, setSearch] = useState(() => readPlay2DSharedSearch(
    sharedSettings, defaultSearch, objectivePresets, trialLimit, domainWidth,
  ));
  const { seed, preset: objectivePreset, settings, gpSettings, sampler, compare } = search;
  const isGp = sampler === "gp";
  const isRandom = sampler === "random";
  const { priorWeight, startupTrials, candidates, gamma, weights, bandwidthRule, bandwidth } = settings;
  const [playback, setPlayback] = useState(emptyPlayback);
  const [gpPlayback, setGpPlayback] = useState(emptyOneParamGpPlayback);
  const [randomPlayback, setRandomPlayback] = useState(emptyOneParamRandomPlayback);
  const moveRandom = useCallback((current: typeof randomPlayback, target: number) => moveOneParamRandomPlayback(current, target, seed, objectivePreset), [seed, objectivePreset]);
  const tpeConfig = useMemo(() => ({ gamma, bandwidth, bandwidthRule, weights, startupTrials, candidates, objectivePreset }),
    [gamma, bandwidth, bandwidthRule, weights, startupTrials, candidates, objectivePreset]);
  const moveTpe = useCallback((current: typeof playback, target: number) => movePlayback(current, target, seed, priorWeight, tpeConfig),
    [seed, priorWeight, tpeConfig]);
  const step = isGp ? gpPlayback.step : isRandom ? randomPlayback.step : playback.step;
  const randomProposal = useMemo(() => isRandom && step < trialLimit ? proposeOneParamRandom(step, seed) : undefined, [isRandom, step, seed]);
  const { kernel, noise, lengthScaleRule, lengthScale } = gpSettings;
  const scoreGp = useMemo(() => isGp
    ? prepareOneParamGpView(gpPlayback.trials, grid, { kernel, noise, lengthScaleRule, lengthScale }, objectivePreset)
    : null, [isGp, gpPlayback.trials, grid, kernel, noise, lengthScaleRule, lengthScale, objectivePreset]);
  const gpModel = useMemo(() => scoreGp?.(gpSettings) ?? null, [scoreGp, gpSettings]);
  const gpProposal = useMemo(() => gpModel && step < trialLimit
    ? proposeOneParamGp(gpModel.trials, seed, gpSettings, objectivePreset, gpModel.fitted) : undefined,
  [gpModel, step, seed, gpSettings, objectivePreset]);
  // Reuses the rendered proposal when it was conditioned on these exact trials.
  const advanceGp = useCallback((current: typeof gpPlayback, target: number) =>
    moveOneParamGpPlayback(current, target, seed, gpSettings, objectivePreset,
      gpProposal && { trials: gpPlayback.trials, objectivePreset, proposal: gpProposal }),
  [seed, gpSettings, objectivePreset, gpProposal, gpPlayback.trials]);
  const [playing, setPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(defaultPlaybackSpeed);
  const [selected, setSelected] = useState<Trial | null>(null);
  const [hoverX, setHoverX] = useState<number | null>(null);
  const [seekTarget, setSeekTarget] = useState<number | null>(null);
  const [seekError, setSeekError] = useState(false);
  const seekController = useRef<AbortController | null>(null);
  const [lastNavigation, setLastNavigation] = useState(navigation);

  // Reset before rendering the shared search while preserving plot and playback preferences.
  if (lastNavigation !== navigation) {
    setLastNavigation(navigation);
    setPlaying(false);
    setSeekTarget(null);
    setSeekError(false);
    setHoverX(null);
    if (sharedSettings) {
      setSearch(readPlay2DSharedSearch(sharedSettings, defaultSearch, objectivePresets, trialLimit, domainWidth));
      setPlayback(emptyPlayback());
      setGpPlayback(emptyOneParamGpPlayback());
      setRandomPlayback(emptyOneParamRandomPlayback());
      setSelected(null);
    }
  }

  useLayoutEffect(() => {
    if (!active) setSeekTarget(null);
    return () => seekController.current?.abort();
  }, [active, navigation]);

  useLayoutEffect(() => {
    if (!active || !playing || step >= trialLimit) return;
    const timer = window.setTimeout(() => {
      if (isGp || compare.includes("gp")) setGpPlayback((current) => advanceGp(current, step + 1));
      if (sampler === "tpe" || compare.includes("tpe")) setPlayback((current) => moveTpe(current, step + 1));
      if (isRandom || compare.includes("random")) setRandomPlayback((current) => moveRandom(current, step + 1));
      setSelected(null);
      if (step + 1 === trialLimit) setPlaying(false);
    }, 1000 / playbackSpeed);
    return () => window.clearTimeout(timer);
  }, [active, playing, playbackSpeed, step, isGp, isRandom, sampler, compare, advanceGp, moveTpe, moveRandom]);

  const cancelSeek = useCallback(() => {
    seekController.current?.abort();
    seekController.current = null;
    setSeekTarget(null);
    setSeekError(false);
  }, []);

  // Move every requested history to `next` and publish them together. Short moves stay
  // synchronous; longer ones yield between chunks and publish nothing if superseded.
  const moveRuns = useCallback((next: number, ids: readonly SamplerId[], onComplete?: () => void) => {
    const moves: StagedMove[] = [];
    if (ids.includes("tpe")) moves.push(next > playback.step + immediateTpeSteps
      ? stageLater((signal) => seekPlayback(playback, (state) => state.step, next, trialLimit, moveTpe, signal), setPlayback)
      : stageNow(() => moveTpe(playback, next), setPlayback));
    if (ids.includes("gp")) moves.push(next > gpPlayback.step + 1
      // GP catch-up runs in a worker so cancellation can terminate an in-flight proposal.
      ? stageLater((signal) => seekOneParamGp({ state: gpPlayback, target: next, seed, settings: gpSettings, objectivePreset }, signal), setGpPlayback)
      : stageNow(() => advanceGp(gpPlayback, next), setGpPlayback));
    if (ids.includes("random")) moves.push(stageNow(() => moveRandom(randomPlayback, next), setRandomPlayback));
    void runStagedSeek({
      controller: seekController,
      moves,
      onStart: () => {
        setPlaying(false);
        setSeekTarget(next);
      },
      onPublish: onComplete,
      onError: () => setSeekError(true),
      onFinish: () => setSeekTarget(null),
    });
  }, [playback, gpPlayback, randomPlayback, moveTpe, moveRandom, advanceGp, seed, gpSettings, objectivePreset]);

  const moveTo = useCallback((next: number) => {
    cancelSeek();
    setPlaying(false);
    setSelected(null);
    moveRuns(next, [sampler, ...compare]);
  }, [cancelSeek, moveRuns, sampler, compare]);

  const togglePlaying = useCallback(() => {
    cancelSeek();
    if (step === trialLimit) moveTo(0);
    setPlaying(!playing);
  }, [cancelSeek, moveTo, step, playing]);

  const changeCompare = useCallback((next: SamplerId[]) => {
    cancelSeek();
    moveRuns(step, next.filter((id) => !compare.includes(id)),
      () => setSearch((current) => ({ ...current, compare: next })));
  }, [cancelSeek, moveRuns, step, compare]);

  const changeSampler = useCallback((next: Play2DSampler) => {
    cancelSeek();
    if (next === sampler) return;
    setPlaying(false);
    const commit = () => {
      setSelected(null);
      setHoverX(null);
      setSearch((current) => ({
        ...current, sampler: next, compare: current.compare.map((id) => id === next ? sampler : id),
      }));
    };
    if (compare.includes(next)) commit();
    else moveRuns(step, [next], commit);
  }, [cancelSeek, moveRuns, sampler, compare, step]);

  const focusSampler = useCallback((id: SamplerId) => {
    if (id === "tpe" || id === "gp" || id === "random") changeSampler(id);
  }, [changeSampler]);

  function editTpe(next: ModelSettings) {
    setSearch({ ...search, settings: { ...next, bandwidthRule: next.bandwidthRule ?? "constant" } });
    cancelSeek();
    setPlaying(false);
    setPlayback(keepObservations);
  }

  function editGp(next: GpSettings) {
    cancelSeek();
    setPlaying(false);
    setSearch({ ...search, gpSettings: next });
    setGpPlayback(keepOneParamGpObservations);
  }

  function restartSearch(next: typeof search) {
    cancelSeek();
    setSearch(next);
    setPlayback(emptyPlayback());
    setGpPlayback(emptyOneParamGpPlayback());
    setRandomPlayback(emptyOneParamRandomPlayback());
    setPlaying(false);
    setSelected(null);
    setHoverX(null);
  }

  const tpeTrials = useMemo(() => sampler === "tpe" ? playback.trials.slice(0, playback.step) : noTrials, [sampler, playback]);
  const comparedTrials = useMemo(() => {
    const trialsBySampler = { tpe: playback.trials, gp: gpPlayback.trials, random: randomPlayback.trials };
    return compare.flatMap((id) => id === "cmaes" ? [] : [{ id, trials: trialsBySampler[id].slice(0, step) }]);
  }, [compare, playback.trials, gpPlayback.trials, randomPlayback.trials, step]);

  return {
    search, isGp, isRandom, randomProposal, trials: isGp ? gpPlayback.trials : isRandom ? randomPlayback.trials : tpeTrials, comparedTrials,
    tpeTrials, tpeConfig, tpeProposals: playback.proposals, gpProposals: gpPlayback.proposals, gpModel, gpProposal,
    selected, hoverX, select: setSelected, hover: setHoverX,
    seekError, cancelSeek, changeCompare, changeSampler, focusSampler, editTpe, editGp,
    changeObjective: (preset: ObjectivePreset) => restartSearch({ ...search, preset }),
    newSeed: () => restartSearch({ ...search, seed: Math.floor(Math.random() * 100) }),
    controls: {
      targetStep: seekTarget, step, limit: trialLimit, playing, speed: playbackSpeed,
      onSpeedChange: setPlaybackSpeed, onMove: moveTo, onToggle: togglePlaying,
    },
  };
}
