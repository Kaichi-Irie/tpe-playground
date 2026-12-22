import { memo, useMemo, useState } from "react";
import { comparisonRun } from "./comparison";
import { findObjectiveMinimum, type ObjectivePreset } from "./objectives";
import { ComparePicker } from "./ComparePicker";
import { PanelClose } from "./PanelClose";
import { Help } from "./Help";
import { HelpMath } from "./HelpMath";
import { ProgressPlot, type ProgressLineStyle, type ProgressSeries } from "./ProgressPlot";
import { getSampler, type SamplerId, type SamplerPage } from "./samplers";
import type { Trial } from "./oneParamTpe";

export const ProgressComparison = memo(function ProgressComparison({ trials, objectivePreset, currentSampler, currentLabel, comparedTrials, compare, onCompareChange, onFocusSampler, onSeek, active = true }: {
  trials: readonly Trial[];
  objectivePreset: ObjectivePreset;
  currentSampler: SamplerId;
  currentLabel: string;
  comparedTrials: readonly ComparedTrials<Trial>[];
  compare: readonly SamplerId[];
  onCompareChange: (next: SamplerId[]) => void;
  onFocusSampler?: (id: SamplerId) => void;
  onSeek?: (trial: number) => void;
  active?: boolean;
}) {
  const minimum = useMemo(() => active ? findObjectiveMinimum(objectivePreset).y : 0, [active, objectivePreset]);
  return <ComparisonPanel trials={trials} currentSampler={currentSampler} currentLabel={currentLabel} comparedTrials={comparedTrials} minimum={minimum}
    compareControls={{ page: "play-2d", selected: compare, onChange: onCompareChange }} onFocusSampler={onFocusSampler} onSeek={onSeek} active={active} />;
});

// The Play search hooks keep the current sampler out of `compare`, so `comparedTrials` never repeats it.
export type ComparedTrials<T> = { id: SamplerId; trials: readonly T[] };

type MetricTrial = Trial & { feasible?: boolean };

export function ComparisonPanel({ trials, currentLabel, currentSampler, comparedTrials, minimum, relative = true, approximate = false, constrained = false, alternate, compareControls, onFocusSampler, onSeek, active = true }: {
  trials: readonly MetricTrial[];
  currentLabel: string;
  currentSampler: SamplerId;
  comparedTrials: readonly ComparedTrials<MetricTrial>[];
  minimum: number;
  relative?: boolean;
  approximate?: boolean;
  /** Uses feasible-only metrics. */
  constrained?: boolean;
  /** The current run repeated with its alternate setting, listed next to it. */
  alternate?: { label: string; trials: readonly MetricTrial[] };
  compareControls?: { page: SamplerPage; selected: readonly SamplerId[]; onChange: (next: SamplerId[]) => void };
  onFocusSampler?: (id: SamplerId) => void;
  onSeek?: (trial: number) => void;
  active?: boolean;
}) {
  // Stays above the closed-panel return so reopening keeps the chosen metric.
  const [selectedMetric, setMetric] = useState<"best" | "regret">("best");
  if (!active) return <></>;
  const metric = constrained ? "best" : selectedMetric;
  const runMetric = constrained ? "feasible" : metric === "regret" ? "regret" : relative ? "relative" : "absolute";
  const derive = (samples: readonly MetricTrial[]) => comparisonRun(
    samples.length > trials.length ? samples.slice(0, trials.length) : samples, minimum, runMetric,
  );
  const currentDef = getSampler(currentSampler);
  const series: ProgressSeries[] = [
    { id: currentSampler, role: "current", label: currentLabel, colorToken: currentDef.colorToken, colorName: currentDef.colorName, line: "solid", ...derive(trials) },
    ...(alternate ? [{ id: "alternate-filling", role: "alternate" as const, label: alternate.label, colorToken: "--acquisition", colorName: "purple", line: "dotted" as const, ...derive(alternate.trials) }] : []),
    ...comparedTrials.map(({ id, trials: samples }) => {
      const { label, colorToken, colorName, dashed } = getSampler(id);
      const line: ProgressLineStyle = dashed ? "dashed" : "solid";
      return { id, role: "comparison" as const, label, colorToken, colorName, line, ...derive(samples), onSelect: onFocusSampler ? () => onFocusSampler(id) : undefined };
    }),
  ];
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
    {compareControls && <ComparePicker page={compareControls.page} focus={currentSampler} selected={compareControls.selected} constrained={constrained} onChange={compareControls.onChange} />}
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
    <ProgressPlot title={title} definition={definition} series={series}
      curve={metric === "regret" ? "line" : "step"}
      metricLabel={metric === "regret" ? "Avg regret" : relative ? "Rel. gap" : "Gap"}
      onSeek={onSeek} />
  </section>;
}
