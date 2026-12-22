import { memo, useMemo, useState } from "react";
import { comparisonRun, currentRunLabel } from "./comparison";
import { findObjectiveMinimum, type ObjectivePreset } from "./objectives";
import { ComparePicker } from "./ComparePicker";
import { PanelClose } from "./PanelClose";
import { Help } from "./Help";
import { HelpMath } from "./HelpMath";
import { ProgressPlot, type ProgressSeries } from "./ProgressPlot";
import { getSampler, type SamplerId, type CompareSamplerId, type SamplerPage } from "./samplers";
import { randomOneParamTrials } from "./randomBaseline";
import type { Proposal, Trial } from "./oneParamTpe";

export const ProgressComparison = memo(function ProgressComparison({ baseline, trials, proposals, randomOnly, seed, objectivePreset, currentSampler = "tpe", currentLabel, comparedTrials, compare, onCompareChange, onFocusSampler, onSeek, active = true }: { baseline?: readonly Trial[]; trials: readonly Trial[]; proposals?: readonly Proposal[]; randomOnly: boolean; seed: number; objectivePreset: ObjectivePreset; currentSampler?: SamplerId; currentLabel?: string; comparedTrials?: readonly ComparedTrials<Trial>[]; compare?: readonly CompareSamplerId[]; onCompareChange?: (next: CompareSamplerId[]) => void; onFocusSampler?: (id: SamplerId) => void; onSeek?: (trial: number) => void; active?: boolean }) {
  const showRandom = compare?.includes("random") ?? true;
  const minimum = useMemo(() => active ? findObjectiveMinimum(objectivePreset).y : 0, [active, objectivePreset]);
  const randomTrials = useMemo(() => active && showRandom ? baseline ?? randomOneParamTrials(seed, objectivePreset) : [],
    [active, showRandom, baseline, seed, objectivePreset]);
  return <ComparisonPanel showRandom={showRandom} compareControls={compare && onCompareChange ? { page: "play-2d", selected: compare, onChange: onCompareChange } : undefined} trials={trials} currentSampler={currentSampler} currentLabel={currentLabel ?? (active ? currentRunLabel(proposals ?? [], randomOnly) : "")} randomTrials={randomTrials} comparedTrials={comparedTrials} onFocusSampler={onFocusSampler} onSeek={onSeek} active={active} minimum={minimum} />;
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
  if (active === false) return <></>;
  const metric = constrained ? "best" : selectedMetric;
  const runMetric = constrained ? "feasible" : metric === "regret" ? "regret" : relative ? "relative" : "absolute";
  const derive = (samples: readonly MetricTrial[]) => comparisonRun(
    samples.length > trials.length ? samples.slice(0, trials.length) : samples, minimum, runMetric,
  );
  const current = derive(trials);
  const random = showRandom ? derive(randomTrials) : undefined;
  const flipped = constrained ? derive(constrained.flippedTrials) : undefined;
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
      tpe={current.values}
      curve={metric === "regret" ? "line" : "step"}
      metricLabel={metric === "regret" ? "Avg regret" : relative ? "Rel. gap" : "Gap"}
      tpeBest={current.bestValues}
      tpeFeasible={current.feasibleCounts}
      random={random?.values}
      randomBest={random?.bestValues}
      randomFeasible={random?.feasibleCounts}
      extraSeries={[...(extraSeries ?? []), ...(comparedTrials ?? []).map(({ id, trials: samples }) => ({
        ...getSampler(id), ...derive(samples), onSelect: onFocusSampler ? () => onFocusSampler(id) : undefined,
      }))]}
      third={constrained && flipped ? { label: constrained.flippedLabel, ...flipped } : undefined}
      onSeek={onSeek} active={active}
      currentLabel={currentLabel} currentSampler={currentSampler} />
  </section>;
}
