import { memo, useMemo, useState } from "react";
import { comparisonRun, currentRunLabel } from "./comparison";
import { findObjectiveMinimum, type ObjectivePreset } from "./objectives";
import { ComparePicker } from "./ComparePicker";
import { PanelClose } from "./PanelClose";
import { Help } from "./Help";
import { HelpMath } from "./HelpMath";
import { ProgressPlot, type ProgressSeries } from "./ProgressPlot";
import { getSampler, type SamplerId, type SamplerPage } from "./samplers";
import { randomOneParamTrials } from "./randomBaseline";
import type { Proposal, Trial } from "./oneParamTpe";

export const ProgressComparison = memo(function ProgressComparison({ baseline, trials, proposals, randomOnly, seed, objectivePreset, currentSampler = "tpe", currentLabel, comparedTrials, compare, onCompareChange, onFocusSampler, onSeek, active = true }: { baseline?: readonly Trial[]; trials: readonly Trial[]; proposals?: readonly Proposal[]; randomOnly: boolean; seed: number; objectivePreset: ObjectivePreset; currentSampler?: SamplerId; currentLabel?: string; comparedTrials?: readonly ComparedTrials<Trial>[]; compare?: readonly SamplerId[]; onCompareChange?: (next: SamplerId[]) => void; onFocusSampler?: (id: SamplerId) => void; onSeek?: (trial: number) => void; active?: boolean }) {
  const showRandom = currentSampler !== "random" && (compare?.includes("random") ?? true);
  const hasComparedRandom = comparedTrials?.some(({ id }) => id === "random") ?? false;
  const minimum = useMemo(() => active ? findObjectiveMinimum(objectivePreset).y : 0, [active, objectivePreset]);
  const randomTrials = useMemo(() => active && showRandom && !hasComparedRandom ? baseline ?? randomOneParamTrials(seed, objectivePreset) : undefined,
    [active, showRandom, hasComparedRandom, baseline, seed, objectivePreset]);
  const compared = useMemo(() => withComparedRandom(comparedTrials, randomTrials, compare), [comparedTrials, randomTrials, compare]);
  const label = currentLabel ?? (!active ? "" : currentSampler === "random" ? getSampler("random").label : currentRunLabel(proposals ?? [], randomOnly));
  return <ComparisonPanel showRandom={showRandom} compareControls={compare && onCompareChange ? { page: "play-2d", selected: compare, onChange: onCompareChange } : undefined} trials={trials} currentSampler={currentSampler} currentLabel={label} comparedTrials={compared} onFocusSampler={onFocusSampler} onSeek={onSeek} active={active} minimum={minimum} />;
});

export type ComparedTrials<T> = { id: SamplerId; trials: readonly T[] };

/** Adds Random as an ordinary compared run unless one is already present, following `compare` order when given. */
export function withComparedRandom<T>(comparedTrials: readonly ComparedTrials<T>[] | undefined, randomTrials: readonly T[] | undefined, compare?: readonly SamplerId[]): readonly ComparedTrials<T>[] | undefined {
  if (randomTrials === undefined || comparedTrials?.some(({ id }) => id === "random")) return comparedTrials;
  const runs = [...(comparedTrials ?? [])];
  const random: ComparedTrials<T> = { id: "random", trials: randomTrials };
  const order = compare?.indexOf("random") ?? -1;
  const at = order < 0 ? -1 : runs.findIndex(({ id }) => compare!.indexOf(id) > order);
  runs.splice(at < 0 ? runs.length : at, 0, random);
  return runs;
}

type MetricTrial = Trial & { feasible?: boolean };

export function ComparisonPanel({ trials, currentLabel, currentSampler = "tpe", randomTrials, minimum, relative = true, approximate = false, constrained, extraSeries, comparedTrials, showRandom = true, compareControls, onFocusSampler, onSeek, active }: {
  onFocusSampler?: (id: SamplerId) => void;
  onSeek?: (trial: number) => void;
  active?: boolean;
  showRandom?: boolean;
  compareControls?: { page: SamplerPage; selected: readonly SamplerId[]; onChange: (next: SamplerId[]) => void; constrained?: boolean };
  trials: readonly MetricTrial[];
  currentLabel: string;
  currentSampler?: SamplerId;
  randomTrials?: readonly MetricTrial[];
  extraSeries?: readonly ProgressSeries[];
  comparedTrials?: readonly ComparedTrials<MetricTrial>[];
  /** `true` enables feasible-only metrics; an object also adds TPE's infeasible-filling alternate run. */
  constrained?: boolean | { flippedLabel: string; flippedTrials: readonly MetricTrial[] };
  minimum: number;
  relative?: boolean;
  approximate?: boolean;
}) {
  const [selectedMetric, setMetric] = useState<"best" | "regret">("best");
  if (active === false) return <></>;
  const isConstrained = Boolean(constrained);
  const flippedConfig = typeof constrained === "object" ? constrained : undefined;
  const metric = isConstrained ? "best" : selectedMetric;
  const runMetric = isConstrained ? "feasible" : metric === "regret" ? "regret" : relative ? "relative" : "absolute";
  const derive = (samples: readonly MetricTrial[]) => comparisonRun(
    samples.length > trials.length ? samples.slice(0, trials.length) : samples, minimum, runMetric,
  );
  const current = derive(trials);
  // Random joins the compared runs so it shares their styling and focus button.
  const compared = currentSampler === "random" ? comparedTrials?.filter(({ id }) => id !== "random")
    : showRandom && randomTrials ? withComparedRandom(comparedTrials, randomTrials, compareControls?.selected)
    : comparedTrials;
  const flipped = flippedConfig ? derive(flippedConfig.flippedTrials) : undefined;
  const title = metric === "best" ? "Best so far" : "Average regret";
  const definition = isConstrained ? "Minimum f(xᵢ) − f(x*) over feasible trials through trial t." : metric === "best"
    ? relative ? "minᵢ≤ₜ [f(xᵢ) − f(x*)] / f(x*)" : "minᵢ≤ₜ [f(xᵢ) − f(x*)]"
    : "(1/t) Σᵢ₌₁ᵗ [f(xᵢ) − f(x*)]";
  const gap = String.raw`\bigl[f(x_i)-f(x^*)\bigr]`;
  const definitionTex = isConstrained ? String.raw`\min_{i\le t,\ x_i\ \mathrm{feasible}}${gap}` : metric === "best"
    ? relative ? String.raw`\min_{i\le t}\frac{f(x_i)-f(x^*)}{f(x^*)}` : String.raw`\min_{i\le t}${gap}`
    : String.raw`\frac1t\sum_{i=1}^{t}${gap}`;
  return <section className="workspace comparison" aria-label="Search performance">
    <div className="section-heading"><h2>Performance</h2><PanelClose label="performance panel" /></div>
    {compareControls && <ComparePicker page={compareControls.page} focus={currentSampler} selected={compareControls.selected} constrained={compareControls.constrained ?? isConstrained} onChange={compareControls.onChange} />}
    <div className="comparison-toolbar">
      <div className="comparison-controls" role="group" aria-label="Comparison metric">
        <button type="button" aria-pressed={metric === "best"} onClick={() => setMetric("best")}>Best so far</button>
        {!isConstrained && <button type="button" aria-pressed={metric === "regret"} onClick={() => setMetric("regret")}>Average regret</button>}
      </div>
      <Help key={metric} label={title}>
        <strong>{title}</strong><br />
        {isConstrained ? "The smallest gap to the constrained optimum among feasible trials so far:" : metric === "best" ? relative ? "The smallest gap to the optimum found so far, relative to the optimum:" : "The smallest gap to the optimum found so far:" : "The average gap to the optimum across all evaluations so far:"}
        <HelpMath tex={definitionTex} />
        {isConstrained && <>∞ means no feasible trial has been found in that run.<br /></>}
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
      extraSeries={[...(extraSeries ?? []), ...(compared ?? []).map(({ id, trials: samples }) => ({
        ...getSampler(id), ...derive(samples), onSelect: onFocusSampler ? () => onFocusSampler(id) : undefined,
      }))]}
      third={flippedConfig && flipped ? { label: flippedConfig.flippedLabel, ...flipped } : undefined}
      onSeek={onSeek} active={active}
      currentLabel={currentLabel} currentSampler={currentSampler} />
  </section>;
}
