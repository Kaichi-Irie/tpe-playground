import { randomTwoParamTrials } from "./randomBaseline";
import { seekTwoParamPlayback } from "./seekTwoParamPlayback";
import { memo, useMemo, useState, useEffect } from "react";
import type { GpSettings } from "./gpSettings";
import type { TwoParamGpProposal } from "./twoParamGp";
import type { TwoParamConstraintPreset } from "./twoParamConstraints";
import { gpRunLabel, currentRunLabel } from "./comparison";
import { ComparisonPanel, type ComparedTrials } from "./ProgressComparison";
import { PanelClose } from "./PanelClose";
import { getSampler, type SamplerId, type CompareSamplerId } from "./samplers";
import type { TwoParamCmaEsProposal, TwoParamCmaEsSettings } from "./twoParamCmaEs";
import { twoParamDefaultModelSettings, emptyTwoParamPlayback, findTwoParamObjectiveOptimum, moveTwoParamPlayback, twoParamSettings, type DensityMode, type TwoParamModelSettings, type TwoParamObjectivePreset, type TwoParamSearchSettings, type TwoParamPlayback, type TwoParamTrial } from "./twoParamTpe";

const asMetricTrials = (values: readonly TwoParamTrial[]) => values.map((trial) => ({ id: trial.id, x: trial.x1, y: trial.value, feasible: trial.violation === 0 }));

export interface FillingRun {
  seed: number;
  mode: DensityMode;
  settings: TwoParamSearchSettings;
}

// Prefixes belong to one immutable set of comparison inputs. A shortened
// history can immediately reuse the same prefix without running the sampler.
export type FillingState = { run: FillingRun | null; playback: TwoParamPlayback; failedAt: number };

export function fillingTransition(saved: FillingState, run: FillingRun | null, step: number) {
  const prefix = saved.run === run ? saved.playback : emptyTwoParamPlayback();
  const missing = step - prefix.trials.length;
  // Keep startup-sized jumps immediate. Commit longer catch-up in bounded
  // prefixes so autoplay can extend the target without restarting the seek.
  const pending = run !== null && missing > 12;
  const target = Math.min(step, prefix.trials.length + 32);
  const failed = saved.run === run && saved.failedAt === target && pending;
  const playback = run && missing > 0 && !pending
    ? moveTwoParamPlayback(prefix, step, run.seed, run.mode, run.settings)
    : prefix;
  const next = saved.run !== run || playback !== saved.playback ? { run, playback, failedAt: -1 } : saved;
  return { next, prefix, target, pending, failed, trials: run ? playback.trials.slice(0, step) : null };
}

export function scheduleFillingSeek(run: FillingRun, prefix: TwoParamPlayback, target: number, save: (state: FillingState) => void) {
  const controller = new AbortController();
  void seekTwoParamPlayback(prefix, target, run.seed, run.mode, run.settings, controller.signal)
    .then((result) => {
      if (result && !controller.signal.aborted) save({ run, playback: result, failedAt: -1 });
    }).catch(() => {
      if (!controller.signal.aborted) save({ run, playback: prefix, failedAt: target });
    });
  return () => controller.abort();
}

export function useFillingComparison(run: FillingRun | null, step: number) {
  const [saved, save] = useState<FillingState>(() => ({ run, playback: emptyTwoParamPlayback(), failedAt: -1 }));
  const { next, prefix, target, pending, failed, trials } = fillingTransition(saved, run, step);
  if (next !== saved) save(next);

  useEffect(() => {
    if (!run || !pending || failed) return;
    return scheduleFillingSeek(run, prefix, target, save);
  }, [run, pending, prefix, target, failed]);
  return { trials, failed };
}

export const Play3DPerformance = memo(function Play3DPerformance({ baseline, trials, proposals, seed, objectivePreset, constraintPreset = "none", mode = "multivariate", settings = twoParamDefaultModelSettings, sampler = "tpe", gpSettings, comparedTrials, compare, onCompareChange, onFocusSampler, onSeek }: {
  onFocusSampler?: (id: SamplerId) => void;
  onSeek?: (trial: number) => void;
  compare?: readonly CompareSamplerId[];
  onCompareChange?: (next: CompareSamplerId[]) => void;
  baseline?: readonly TwoParamTrial[];
  trials: readonly TwoParamTrial[];
  proposals: readonly (TwoParamPlayback["proposals"][number] | TwoParamCmaEsProposal | TwoParamGpProposal)[];
  seed: number;
  objectivePreset: TwoParamObjectivePreset;
  comparedTrials?: readonly ComparedTrials<TwoParamTrial>[];
  constraintPreset?: TwoParamConstraintPreset;
  mode?: DensityMode;
  settings?: TwoParamModelSettings;
  sampler?: SamplerId;
  gpSettings?: GpSettings;
  cmaEsSettings?: TwoParamCmaEsSettings;
}) {
  const samplerDef = getSampler(sampler);
  const unsupported = !samplerDef.supportsConstraints && constraintPreset !== "none";
  const optimum = useMemo(() => unsupported ? null : findTwoParamObjectiveOptimum(objectivePreset, constraintPreset), [unsupported, objectivePreset, constraintPreset]);
  const minimum = optimum?.value ?? 0;
  const showRandom = compare?.includes("random") ?? true;
  const randomTrials = useMemo(() => unsupported || !showRandom ? []
    : asMetricTrials(baseline ?? randomTwoParamTrials(seed, objectivePreset, constraintPreset)),
  [unsupported, showRandom, baseline, seed, objectivePreset, constraintPreset]);
  const { bandwidth, bandwidthRule = "constant", gamma, weights, priorWeight, startupTrials, candidates, infeasibleFilling: filling = true } = settings;
  const alternate = useMemo(() => constraintPreset === "none" || unsupported ? null : {
    seed, mode, settings: {
      bandwidth, bandwidthRule, gamma, weights, priorWeight, startupTrials, candidates, objectivePreset, constraintPreset, infeasibleFilling: !filling,
    },
  }, [unsupported, seed, mode, bandwidth, bandwidthRule, gamma, weights, priorWeight, startupTrials, candidates, objectivePreset, constraintPreset, filling]);
  const { trials: flippedTrials, failed } = useFillingComparison(alternate, trials.length);
  if (unsupported) return <section className="workspace comparison" aria-label="Search performance">
    <div className="section-heading"><h2>Performance</h2><PanelClose label="performance panel" /></div>
    <p>{samplerDef.label} does not support constraints. Remove the constraint to compare {samplerDef.label} with Random.</p>
  </section>;
  const currentTrials = asMetricTrials(trials);
  const constrained = flippedTrials ? {
    flippedLabel: `Filling ${filling ? "off" : "on"}${failed ? " (unavailable)" : ""}`,
    flippedTrials: asMetricTrials(flippedTrials),
  } : undefined;
  const currentLabel = sampler === "cmaes" ? samplerDef.label
    : sampler === "gp" ? gpRunLabel(proposals, !!gpSettings && gpSettings.startupTrials >= twoParamSettings.count)
    : currentRunLabel(proposals.filter((proposal): proposal is TwoParamPlayback["proposals"][number] => "gamma" in proposal.trace.config), startupTrials >= twoParamSettings.count, constrained ? filling : undefined);
  return <ComparisonPanel showRandom={showRandom} compareControls={compare && onCompareChange ? { page: "play-3d", selected: compare, onChange: onCompareChange, constrained: constraintPreset !== "none" } : undefined} trials={currentTrials} currentLabel={currentLabel} currentSampler={sampler} randomTrials={randomTrials} minimum={minimum} relative={false}
    comparedTrials={comparedTrials?.map(({ id, trials: samples }) => ({ id, trials: asMetricTrials(samples) }))}
    onFocusSampler={onFocusSampler} onSeek={onSeek}
    approximate={optimum !== null && !optimum.exact} constrained={constrained} />;
});
