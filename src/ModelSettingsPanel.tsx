import type { ReactNode } from "react";
import { bandwidthRules, type BandwidthRule } from "./model/tpe/bandwidth";
import type { WeightStrategy } from "./model/tpe/types";
import { Help } from "./Help";
import { HelpMath } from "./HelpMath";
import { SamplerSettingsShell, type TuneControls } from "./SamplerSettingsShell";
import type { ShareExperiment } from "./shareSearch";
import { applyOptunaPreset, bandwidthRange, candidateCounts, gammaRange, matchesOptunaPreset, priorWeights, startupTrialCounts, weightOptions, type ModelSettings } from "./searchSettings";

const bandwidthRuleMath = String.raw`\begin{array}{ll}\text{Scott}&s\,n^{-1/5}\\[2pt]\text{Optuna}&\max(x_i-x_{i-1},\,x_{i+1}-x_i)\end{array}`;

const weightMath = String.raw`\begin{array}{ll}\text{Recency}&w_i\propto r_i\\[2pt]\text{EI}&w_i\propto\max(0,\,y^*-y_i)\end{array}`;

const priorMath = String.raw`\ell(x),\, g(x) \propto \textstyle\sum_i w_i\,k_i(x) + \alpha\,p_0(x)`;

const m = (tex: string) => <HelpMath inline tex={tex} />;

const bandwidthLabels: Record<BandwidthRule, string> = {
  constant: "Constant",
  scott: "Scott",
  optuna: "Optuna",
};

interface Props extends TuneControls {
  children?: ReactNode;
  disableEi?: boolean;
  status?: ReactNode;
  experiment: Extract<ShareExperiment, { settings: ModelSettings }>;
  defaultSettings: ModelSettings;
  onChange: (settings: ModelSettings) => void;
  seed: number;
  onNewSeed: () => void;
  trialLimit: number;
  widths: readonly { label: string; values: readonly number[] }[];
  domainWidth: number;
  idSuffix?: string;
  labelPrefix?: string;
  className?: string;
  guide?: { id: "gamma" | "bandwidth"; describedBy: string };
}

export function ModelSettingsPanel({ children, status, experiment, defaultSettings, onChange, seed, onNewSeed, trialLimit, widths, domainWidth, idSuffix = "", labelPrefix = "", className = "", guide, disableEi = false, ...tune }: Props) {
  const { settings } = experiment;
  const { gamma, bandwidth, priorWeight, startupTrials, candidates, weights } = settings;
  const bandwidthRule = settings.bandwidthRule ?? "constant";
  const id = (name: string) => `${name}${idSuffix}`;
  const change = (patch: Partial<ModelSettings>) => onChange({ ...settings, ...patch });
  const isDefault = (Object.keys(defaultSettings) as (keyof ModelSettings)[]).every((key) => {
    if (key === "bandwidthRule") return bandwidthRule === (defaultSettings.bandwidthRule ?? "constant");
    if (key === "infeasibleFilling") return (settings.infeasibleFilling ?? true) === defaultSettings.infeasibleFilling;
    return settings[key] === defaultSettings[key];
  });
  const widthSummaries = bandwidthRule === "constant" ? [] : widths.filter(({ values }) => values.length > 0).map(({ label, values }) => {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = (sorted.length - 1) / 2;
    const median = (sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2;
    const min = sorted[0];
    const max = sorted[sorted.length - 1];
    return { label, median, text: min === max ? min.toFixed(2) : `${min.toFixed(2)}–${max.toFixed(2)}` };
  });
  const sliderWidth = widthSummaries[0]?.median ?? bandwidth;
  const widthText = bandwidthRule === "constant" ? bandwidth.toFixed(2) : widthSummaries.map(({ label, text }) =>
    experiment.page === "play-3d" ? `${label} ${text}` : text,
  ).join(" · ") || "—";
  const widthDescription = bandwidthRule === "constant" ? widthText : widthSummaries.length
    ? `${widthText}, good KDE` : "Available when Good has observations";
  return (
    <SamplerSettingsShell
      {...tune} liveSummary={`γ ${Math.round(gamma * 100)}% · ${bandwidthRule === "constant" ? `h ${widthText}` : bandwidthLabels[bandwidthRule]}`}
      experiment={experiment}
      seed={seed}
      seedLabel={`${labelPrefix}Search seed`}
      onNewSeed={onNewSeed}
      isDefault={isDefault}
      onReset={() => onChange(defaultSettings)}
      isOptunaPreset={matchesOptunaPreset(settings)}
      onOptunaPreset={() => onChange(applyOptunaPreset(settings))}
      optunaPresetHelp="Matches the split, bandwidths, and weights of Optuna 5.1’s TPESampler for single-objective continuous search. With the same seed, completed trial history, and unchanged settings, proposals match TPESampler(seed) in the same density mode. The preset keeps your current mode. Optuna defaults to multivariate TPE."
      experimentFields={children}
      modelFields={<>
        <fieldset className="settings-fields"><legend>Model</legend>
          <div className="parameter">
            <div className="parameter-label">
              <div><label htmlFor={id("bandwidth-rule")}>Bandwidth rule</label><Help label="bandwidth rule">
                Sets the kernel width {m("h")} for each group. <strong>Constant</strong> uses the slider value. <strong>Scott</strong> scales with the group’s spread. <strong>Optuna</strong> uses the wider gap to neighboring observations in its neighbor-based rule. Automatic widths tend to shrink as trials accumulate.
                <HelpMath tex={bandwidthRuleMath} />
                Here {m("n")} is the group size and {m("s")} is its standard deviation.
              </Help>
              </div>
            </div>
            <select className="bandwidth-rule-select" id={id("bandwidth-rule")} aria-label={`${labelPrefix}Bandwidth rule`} value={bandwidthRule} onChange={(event) => change({ bandwidthRule: event.target.value as BandwidthRule })}>{bandwidthRules.map((rule) => <option key={rule} value={rule}>{bandwidthLabels[rule]}</option>)}</select>
          </div>
          <div className="parameter primary-weights">
            <div className="parameter-label">
              <div><label htmlFor={id("weights")}>Weights</label><Help label="observation weights">
                Sets how much each observation shapes its group’s density. <strong>Uniform</strong> counts trials equally. <strong>Recency</strong> favors newer trials. <strong>Optuna</strong> gives full weight to the newest 25 and reduces older weights linearly. <strong>EI</strong> weights Good trials by how far they beat the split threshold {m("y^*")}.
                <HelpMath tex={weightMath} />
                The trial-order rank is {m("r_i")}, with the newest trial ranked {m("n")}. EI applies to Good, and Bad trials count equally.
                {disableEi && <><br />EI weights need an objective threshold, which is undefined for a constrained split.</>}
              </Help>
              </div>
            </div>
            <select id={id("weights")} value={weights} onChange={(event) => change({ weights: event.target.value as WeightStrategy })}>{weightOptions.map((option) => <option key={option.value} value={option.value} disabled={disableEi && option.value === "ei"}>{option.label}</option>)}</select>
          </div>
          <div className="parameter">
            <div className="parameter-label">
              <div><label htmlFor={id("prior-weight")}>Prior weight</label><Help label="Gaussian prior">
                Mixes a broad Gaussian prior {m("p_0")} ({m(String.raw`\mu=0,\ \sigma=10`)}) into both densities so unexplored regions keep nonzero density. Higher {m(String.raw`\alpha`)} gives the prior more influence over proposals. A weight of 0 turns it off, leaving only the observation kernels.
                {experiment.page === "play-3d" && experiment.constraint !== "none" && " When Good is empty, the prior acts as its only kernel."}
                <HelpMath tex={priorMath} />
                Each sum uses the observation kernels in its own group.
              </Help>
              </div>
            </div>
            <select id={id("prior-weight")} value={priorWeight} onChange={(event) => change({ priorWeight: Number(event.target.value) })}>{priorWeights.map((weight) => <option key={weight} value={weight}>{weight === 0 ? "0 · Off" : weight}</option>)}</select>
          </div>
        </fieldset>
        <fieldset className="settings-fields"><legend>Search</legend>
          <div className="parameter">
            <div className="parameter-label">
              <div><label htmlFor={id("startup-trials")}>Startup trials</label><Help label="startup trials">Number of uniform random trials before TPE takes over. More startup trials give the model a broader initial picture before it focuses the search.</Help>
              </div>
            </div>
            <select id={id("startup-trials")} value={startupTrials} onChange={(event) => change({ startupTrials: Number(event.target.value) })}>{startupTrialCounts(trialLimit).map((count) => <option key={count} value={count}>{count === trialLimit ? `${trialLimit} · Random only` : count}</option>)}</select>
          </div>
          <div className="parameter">
            <div className="parameter-label">
              <div><label htmlFor={id("candidates")}>Candidates</label><Help label="candidate count">{experiment.page === "play-3d" && experiment.mode === "univariate"
                ? "For each coordinate, draw this many candidates from ℓ(x) and pick the one with the highest ℓ(x)/g(x)."
                : "For each trial, draw this many candidates from ℓ(x) and pick the one with the highest ℓ(x)/g(x)."} More candidates give the model more chances to find a high-scoring point with the same number of objective evaluations.</Help>
              </div>
            </div>
            <select id={id("candidates")} value={candidates} onChange={(event) => change({ candidates: Number(event.target.value) })}>{candidateCounts.map((count) => <option key={count} value={count}>{count}</option>)}</select>
          </div>
        </fieldset>
      </>}
      status={status}
      liveControlsLabel={`${labelPrefix}Interactive model controls`}
      liveControlsClassName={className}
      liveControls={<>
        <div className="parameter">
          <div className="parameter-label">
            <div><label htmlFor={id("gamma")}>Good fraction <span>γ</span></label><Help label="good fraction">{experiment.page === "play-3d" && experiment.constraint !== "none"
              ? "Sets the target fraction for Good, with feasible trials ranked first by objective and Infeasible filling adding the least-violating trials to open slots when enabled. Lower γ focuses Good on fewer, stronger points."
              : <>Puts the best {Math.round(gamma * 100)}% of trials in Good, rounding up and keeping at least one trial in Bad. Lower γ focuses on fewer points, while higher γ spreads the search more broadly.</>}</Help>
            </div>
            <output htmlFor={id("gamma")}>{Math.round(gamma * 100)}%</output>
          </div>
          <input id={id("gamma")} data-guide-target={guide?.id === "gamma" || undefined} aria-describedby={guide?.id === "gamma" ? guide.describedBy : undefined} type="range" {...gammaRange} value={gamma} aria-valuetext={`${Math.round(gamma * 100)} percent`} onChange={(event) => change({ gamma: Number(event.target.value) })} />
        </div>
        <div className="parameter bandwidth-settings">
          <div className="parameter-label">
            <div><label htmlFor={id("bandwidth")}>Bandwidth <span>h</span></label><Help label="bandwidth">Larger h widens each observation’s Gaussian kernel and spreads the search, while smaller h keeps it close to past trials. Dragging switches to the Constant rule.</Help>
            </div>
            <output htmlFor={id("bandwidth")}>{widthText}</output>
          </div>
          {bandwidthRule !== "constant" && <span className="bandwidth-mode">{bandwidthLabels[bandwidthRule]} rule · Good KDE</span>}
          <div className="bandwidth-controls">
            <input id={id("bandwidth")} data-guide-target={guide?.id === "bandwidth" || undefined} aria-describedby={guide?.id === "bandwidth" ? guide.describedBy : undefined} type="range" {...bandwidthRange} max={domainWidth} value={sliderWidth} aria-valuetext={widthDescription} onChange={(event) => change({ bandwidth: Number(event.target.value), bandwidthRule: "constant" })} />
          </div>
        </div>
      </>}
    />
  );
}
