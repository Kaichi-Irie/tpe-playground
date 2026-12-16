import { memo, useMemo, useState } from "react";
import { averageRegret, relativeBestSoFar, bestSoFar, bestFeasibleSoFar, currentRunLabel } from "./comparison";
import { findObjectiveMinimum, type ObjectivePreset } from "./objectives";
import { ComparePicker } from "./ComparePicker";
import { PanelClose } from "./PanelClose";
import { Help } from "./Help";
import { HelpMath } from "./HelpMath";
import { ProgressPlot, type ProgressSeries } from "./ProgressPlot";
import { getSampler, type SamplerId, type CompareSamplerId, type SamplerPage } from "./samplers";
import { trialLimit, defaults, runSearch, type Proposal, type Trial } from "./oneParamTpe";

export const ProgressComparison = memo(function ProgressComparison({ trials, proposals, randomOnly, seed, objectivePreset, currentSampler = "tpe", currentLabel, randomTrials: sharedRandomTrials, comparedTrials, compare, onCompareChange, onFocusSampler, onSeek, active }: { trials: readonly Trial[]; proposals?: readonly Proposal[]; randomOnly: boolean; seed: number; objectivePreset: ObjectivePreset; currentSampler?: SamplerId; currentLabel?: string; randomTrials?: readonly Trial[]; comparedTrials?: readonly ComparedTrials<Trial>[]; compare?: readonly CompareSamplerId[]; onCompareChange?: (next: CompareSamplerId[]) => void; onFocusSampler?: (id: SamplerId) => void; onSeek?: (trial: number) => void; active?: boolean }) {
  const minimum = useMemo(() => findObjectiveMinimum(objectivePreset), [objectivePreset]);
  const randomTrials = useMemo(() => sharedRandomTrials ?? runSearch(seed, trialLimit, 0, { ...defaults, startupTrials: trialLimit, objectivePreset }).trials, [sharedRandomTrials, seed, objectivePreset]);
  const showRandom = compare ? compare.includes("random") : true;
  return <ComparisonPanel showRandom={showRandom} compareControls={compare && onCompareChange ? { page: "play-2d", selected: compare, onChange: onCompareChange } : undefined} trials={trials} currentSampler={currentSampler} currentLabel={currentLabel ?? currentRunLabel(proposals ?? [], randomOnly)} randomTrials={randomTrials} comparedTrials={comparedTrials} onFocusSampler={onFocusSampler} onSeek={onSeek} active={active} minimum={minimum.y} />;
});

export type ComparedTrials<T> = { id: SamplerId; trials: readonly T[] };

type MetricTrial = Trial & { feasible?: boolean };

export function ComparisonPanel({ trials, currentLabel, currentSampler = "tpe", randomTrials, minimum, relative = true, approximate = false, constrained, extraSeries, comparedTrials, showRandom = true, compareControls, onFocusSampler, onSeek, active }: {
  onFocusSampler?: (id: SamplerId) => void;
  onSeek?: (trial: number) => void;
  active?: boolean;
  showRandom?: boolean;
  compareControls?: { page: SamplerPage; selected: readonly CompareSamplerId[]; onChange: (next: CompareSamplerId[]) => void; constrained?: boolean };
  trials: readonly MetricTrial[];
  currentLabel: string;
  currentSampler?: SamplerId;
  randomTrials: readonly MetricTrial[];
  extraSeries?: readonly ProgressSeries[];
  comparedTrials?: readonly ComparedTrials<MetricTrial>[];
  constrained?: { flippedLabel: string; flippedTrials: readonly MetricTrial[] };
  minimum: number;
  relative?: boolean;
  approximate?: boolean;
}) {
  const [selectedMetric, setMetric] = useState<"best" | "regret">("best");
  const metric = constrained ? "best" : selectedMetric;
  const random = randomTrials.slice(0, trials.length);
  const bestValuesOf = (samples: readonly MetricTrial[]) => constrained ? bestFeasibleSoFar(samples) : bestSoFar(samples);
  const feasibleCountsOf = (samples: readonly MetricTrial[]) => {
    let count = 0;
    return samples.map((trial) => trial.feasible ? ++count : count);
  };
  const feasibleGap = (samples: readonly MetricTrial[]) => bestFeasibleSoFar(samples).map((value) => value === null ? null : Math.max(0, value - minimum));
  const bestGap = (samples: readonly MetricTrial[]) => constrained ? feasibleGap(samples) : relative
    ? relativeBestSoFar(samples, minimum)
    : bestSoFar(samples).map((value) => Math.max(0, value - minimum));
  const values = (samples: readonly MetricTrial[]) => metric === "best" ? bestGap(samples) : averageRegret(samples, minimum);
  const title = metric === "best" ? "Best so far" : "Average regret";
  const definition = constrained ? "Minimum f(xᵢ) − f(x*) over feasible trials through trial t." : metric === "best"
    ? relative ? "minᵢ≤ₜ [f(xᵢ) − f(x*)] / f(x*)" : "minᵢ≤ₜ [f(xᵢ) − f(x*)]"
    : "(1/t) Σᵢ₌₁ᵗ [f(xᵢ) − f(x*)]";
  const gap = String.raw`\bigl[f(x_i)-f(x^*)\bigr]`;
  const definitionTex = constrained ? String.raw`\min_{i\le t,\ x_i\ \mathrm{feasible}}${gap}` : metric === "best"
    ? relative ? String.raw`\min_{i\le t}\frac{f(x_i)-f(x^*)}{f(x^*)}` : String.raw`\min_{i\le t}${gap}`
    : String.raw`\frac1t\sum_{i=1}^{t}${gap}`;
  return <section className="workspace comparison" aria-label="Search performance">
    <div className="section-heading"><h2>Performance</h2><PanelClose label="performance panel" /></div>
    {compareControls && <ComparePicker page={compareControls.page} focus={currentSampler} selected={compareControls.selected} constrained={compareControls.constrained ?? Boolean(constrained)} onChange={compareControls.onChange} />}
    <div className="comparison-toolbar">
      <div className="comparison-controls" role="group" aria-label="Comparison metric">
        <button type="button" aria-pressed={metric === "best"} onClick={() => setMetric("best")}>Best so far</button>
        {!constrained && <button type="button" aria-pressed={metric === "regret"} onClick={() => setMetric("regret")}>Average regret</button>}
      </div>
      <Help key={metric} label={title}>
        <strong>{title}</strong><br />
        {constrained ? "The smallest gap to the constrained optimum among feasible trials so far:" : metric === "best" ? relative ? "The smallest gap to the optimum found so far, relative to the optimum:" : "The smallest gap to the optimum found so far:" : "The average gap to the optimum across all evaluations so far:"}
        <HelpMath tex={definitionTex} />
        {constrained && <>∞ means no feasible trial has been found in that run.<br /></>}
        {approximate && <>The optimum reference is numerically estimated.<br /></>}
        The logarithmic scale adjusts to the displayed history. Values below its lower bound are drawn at the bottom.
      </Help>
    </div>
    <ProgressPlot title={title} definition={definition}
      tpe={values(trials)}
      curve={metric === "regret" ? "line" : "step"}
      metricLabel={metric === "regret" ? "Avg regret" : relative ? "Rel. gap" : "Gap"}
      tpeBest={bestValuesOf(trials)}
      tpeFeasible={constrained ? feasibleCountsOf(trials) : undefined}
      random={showRandom ? values(random) : undefined}
      randomBest={showRandom ? bestValuesOf(random) : undefined}
      randomFeasible={showRandom && constrained ? feasibleCountsOf(random) : undefined}
      extraSeries={[...(extraSeries ?? []), ...(comparedTrials ?? []).map(({ id, trials: samples }) => {
        const sliced = samples.slice(0, trials.length);
        return { ...getSampler(id), values: values(sliced), bestValues: bestValuesOf(sliced), feasibleCounts: constrained ? feasibleCountsOf(sliced) : undefined, onSelect: onFocusSampler ? () => onFocusSampler(id) : undefined };
      })]}
      third={constrained && (() => {
        const flipped = constrained.flippedTrials.slice(0, trials.length);
        return { label: constrained.flippedLabel, values: feasibleGap(flipped), bestValues: bestValuesOf(flipped), feasibleCounts: feasibleCountsOf(flipped) };
      })()}
      onSeek={onSeek} active={active}
      currentLabel={currentLabel} currentSampler={currentSampler} />
  </section>;
}
