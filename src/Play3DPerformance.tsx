import { randomTwoParamTrials } from "./randomBaseline";
import { memo, useMemo } from "react";
import type { GpSettings } from "./gpSettings";
import type { TwoParamGpProposal } from "./twoParamGp";
import type { TwoParamConstraintPreset } from "./twoParamConstraints";
import { currentRunLabel } from "./comparison";
import { ComparisonPanel, type ComparedTrials } from "./ProgressComparison";
import { PanelClose } from "./PanelClose";
import { getSampler, type SamplerId, type CompareSamplerId } from "./samplers";
import type { TwoParamCmaEsProposal, TwoParamCmaEsSettings } from "./twoParamCmaEs";
import { twoParamDefaultModelSettings, emptyTwoParamPlayback, findTwoParamObjectiveMinimum, moveTwoParamPlayback, twoParamSettings, type DensityMode, type TwoParamModelSettings, type TwoParamObjectivePreset, type TwoParamPlayback, type TwoParamTrial } from "./twoParamTpe";

const asMetricTrials = (values: readonly TwoParamTrial[]) => values.map((trial) => ({ id: trial.id, x: trial.x1, y: trial.value, feasible: trial.violation === 0 }));

export const Play3DPerformance = memo(function Play3DPerformance({ trials, proposals, seed, objectivePreset, constraintPreset = "none", mode = "multivariate", settings = twoParamDefaultModelSettings, sampler = "tpe", gpSettings, comparedTrials, compare, onCompareChange, onFocusSampler, onSeek }: {
  onFocusSampler?: (id: SamplerId) => void;
  onSeek?: (trial: number) => void;
  compare?: readonly CompareSamplerId[];
  onCompareChange?: (next: CompareSamplerId[]) => void;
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
  const minimum = useMemo(() => unsupported ? 0 : findTwoParamObjectiveMinimum(objectivePreset, constraintPreset), [unsupported, objectivePreset, constraintPreset]);
  const showRandom = compare?.includes("random") ?? true;
  const randomTrials = useMemo(() => unsupported || !showRandom ? []
    : asMetricTrials(randomTwoParamTrials(seed, objectivePreset, constraintPreset)),
  [unsupported, showRandom, seed, objectivePreset, constraintPreset]);
  const { bandwidth, bandwidthRule = "constant", gamma, weights, priorWeight, startupTrials, candidates, infeasibleFilling: filling = true } = settings;
  const flippedTrials = useMemo(() => constraintPreset === "none" || unsupported ? null : asMetricTrials(moveTwoParamPlayback(emptyTwoParamPlayback(), twoParamSettings.count, seed, mode, {
    bandwidth, bandwidthRule, gamma, weights, priorWeight, startupTrials, candidates, objectivePreset, constraintPreset, infeasibleFilling: !filling,
  }).trials), [unsupported, seed, mode, bandwidth, bandwidthRule, gamma, weights, priorWeight, startupTrials, candidates, objectivePreset, constraintPreset, filling]);
  if (unsupported) return <section className="workspace comparison" aria-label="Search performance">
    <div className="section-heading"><h2>Performance</h2><PanelClose label="performance panel" /></div>
    <p>{samplerDef.label} does not support constraints. Remove the constraint to compare {samplerDef.label} with Random.</p>
  </section>;
  const currentTrials = asMetricTrials(trials);
  const constrained = flippedTrials ? {
    flippedLabel: filling ? "Filling off" : "Filling on",
    flippedTrials,
  } : undefined;
  const currentLabel = sampler === "cmaes" ? samplerDef.label
    : sampler === "gp" ? (gpSettings && gpSettings.startupTrials >= twoParamSettings.count ? "Random only" : "GP")
    : currentRunLabel(proposals.filter((proposal): proposal is TwoParamPlayback["proposals"][number] => "gamma" in proposal.trace.config), startupTrials >= twoParamSettings.count, constrained ? filling : undefined);
  return <ComparisonPanel showRandom={showRandom} compareControls={compare && onCompareChange ? { page: "play-3d", selected: compare, onChange: onCompareChange, constrained: constraintPreset !== "none" } : undefined} trials={currentTrials} currentLabel={currentLabel} currentSampler={sampler} randomTrials={randomTrials} minimum={minimum} relative={false}
    comparedTrials={comparedTrials?.map(({ id, trials: samples }) => ({ id, trials: asMetricTrials(samples) }))}
    onFocusSampler={onFocusSampler} onSeek={onSeek}
    approximate={constraintPreset === "none" && objectivePreset === "multimodal"} constrained={constrained} />;
});
