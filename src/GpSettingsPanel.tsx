import { useId, type ReactNode } from "react";
import {
  applyOptunaGpPreset, gpAcquisitionOptions, gpBetaRange, gpDefaults, gpKernelOptions, gpLengthScaleRange,
  gpLengthScaleRules, gpNoiseOptions, gpStartupTrialCounts, gpXiRange, matchesGpDefaults, matchesOptunaGpPreset, type GpSettings,
} from "./gpSettings";
import { Help } from "./Help";
import { HelpMath } from "./HelpMath";
import { SamplerSettingsShell, type TuneControls } from "./SamplerSettingsShell";
import type { ShareExperiment } from "./shareSearch";

const m = (tex: string) => <HelpMath inline tex={tex} />;
const kernelMath = String.raw`\begin{array}{ll}\text{Matérn 5/2}&(1 + \sqrt{5}\,r + \tfrac{5}{3}r^2)e^{-\sqrt{5}\,r}\\[2pt]\text{RBF}&e^{-r^2/2}\end{array}`;
const acquisitionMath = String.raw`\begin{array}{ll}\text{UCB (LCB)}&-\mu(x) + \beta\,\sigma(x)\\[2pt]\text{EI}&\mathbb{E}[\max(0,\,y^* - f(x) - \xi\,\sigma_y)]\end{array}`;

interface Props extends TuneControls {
  experiment: Extract<ShareExperiment, { sampler: "gp" }>;
  resolvedLengthScale: number;
  onChange: (settings: GpSettings) => void;
  seed: number;
  onNewSeed: () => void;
  trialLimit: number;
  children?: ReactNode;
  status?: ReactNode;
  seedLabel?: string;
  className?: string;
  seekHelpId?: string;
}

export function GpSettingsPanel({ experiment, resolvedLengthScale, onChange, seed, onNewSeed, trialLimit, children, status, seedLabel = "Search seed", className, seekHelpId, ...tune }: Props) {
  const id = useId();
  const settings = experiment.gpSettings;
  const auto = settings.lengthScaleRule === "auto";
  const ucb = settings.acquisition === "ucb";
  const exploreLabel = ucb ? "Explore β" : "Explore ξ";
  const exploreValue = ucb ? settings.beta : settings.xi;
  const lengthScaleText = auto ? `Auto · ${resolvedLengthScale.toFixed(2)}` : settings.lengthScale.toFixed(2);
  const lengthScaleValue = auto ? resolvedLengthScale : settings.lengthScale;
  return <SamplerSettingsShell
    {...tune} liveSummary={`ℓ ${lengthScaleValue.toFixed(2)} · ${ucb ? "β" : "ξ"} ${exploreValue.toFixed(ucb ? 1 : 2)}`}
    experiment={experiment} seed={seed} seedLabel={seedLabel} onNewSeed={onNewSeed} className={className}
    isDefault={matchesGpDefaults(settings)} onReset={() => onChange(gpDefaults)}
    isOptunaPreset={matchesOptunaGpPreset(settings)} onOptunaPreset={() => onChange(applyOptunaGpPreset(settings))}
    optunaPresetHelp="This preset selects Matérn 5/2, EI, automatic length scale, and 10 startup trials, the closest available settings to Optuna’s GPSampler defaults. Optuna fits a length scale per input (ARD), uses LogEI, and uses a different acquisition optimizer and random number generator, so trajectories can differ."
    experimentFields={children}
    modelFields={<>
      <fieldset className="settings-fields"><legend>GP model</legend>
        <div className="parameter">
          <div className="parameter-label">
            <div><label htmlFor={`${id}-kernel`}>Kernel</label><Help label="kernel">
              The covariance function {m("k(x,x')")} relates objective values at scaled distance {m(String.raw`r=\lVert x-x'\rVert/\ell`)}. <strong>Matérn 5/2</strong> allows rougher landscapes. <strong>RBF</strong> assumes an infinitely smooth function.
              <HelpMath tex={kernelMath} />
            </Help></div>
          </div>
          <select id={`${id}-kernel`} value={settings.kernel} onChange={(event) => onChange({ ...settings, kernel: event.target.value as GpSettings["kernel"] })}>
            {gpKernelOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div className="parameter">
          <div className="parameter-label">
            <div><label htmlFor={`${id}-acquisition`}>Acquisition</label><Help label="acquisition">
              Scores the next evaluation using the posterior mean {m(String.raw`\mu(x)`)} and uncertainty {m(String.raw`\sigma(x)`)}. <strong>UCB (LCB)</strong> uses {m(String.raw`\beta`)} to balance low predicted values against high uncertainty. <strong>EI</strong> rewards the expected gain beyond the best observed value {m("y^*")}, with a margin {m(String.raw`\xi`)} scaled by the observed standard deviation {m(String.raw`\sigma_y`)}.
              <HelpMath tex={acquisitionMath} />
            </Help></div>
          </div>
          <select id={`${id}-acquisition`} value={settings.acquisition} onChange={(event) => onChange({ ...settings, acquisition: event.target.value as GpSettings["acquisition"] })}>
            {gpAcquisitionOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div className="parameter">
          <div className="parameter-label">
            <div><label htmlFor={`${id}-rule`}>Length scale rule</label><Help label="length scale rule">
              Chooses the kernel length scale {m(String.raw`\ell`)}. <strong>Auto (MLE)</strong> fits it after each trial by maximizing the log marginal likelihood. <strong>Manual</strong> holds it at the slider value so you can see the effects of over- or under-smoothing.
            </Help></div>
          </div>
          <select id={`${id}-rule`} value={settings.lengthScaleRule} onChange={(event) => onChange({ ...settings, lengthScaleRule: event.target.value as GpSettings["lengthScaleRule"] })}>
            {gpLengthScaleRules.map((rule) => <option key={rule} value={rule}>{rule === "auto" ? "Auto (MLE)" : "Manual"}</option>)}
          </select>
        </div>
        <div className="parameter">
          <div className="parameter-label">
            <div><label htmlFor={`${id}-noise`}>Observation noise σₙ</label><Help label="observation noise">
              The assumed noise standard deviation on standardized observations adds {m(String.raw`\sigma_n^2 I`)} to the kernel matrix {m("K")}. Smaller noise makes the fit pass closer to past trials. Larger noise smooths over fluctuations and preserves uncertainty at observed points.
            </Help></div>
          </div>
          <select id={`${id}-noise`} value={settings.noise} onChange={(event) => onChange({ ...settings, noise: Number(event.target.value) })}>
            {gpNoiseOptions.map((noise) => <option key={noise} value={noise}>{noise}</option>)}
          </select>
        </div>
      </fieldset>
      <fieldset className="settings-fields"><legend>Search</legend>
        <div className="parameter">
          <div className="parameter-label">
            <div><label htmlFor={`${id}-startup`}>Startup trials</label><Help label="startup trials">Number of uniform random trials before the GP starts choosing points. More startup trials can stabilize the initial kernel fit before acquisition guides the search.</Help></div>
          </div>
          <select id={`${id}-startup`} value={settings.startupTrials} onChange={(event) => onChange({ ...settings, startupTrials: Number(event.target.value) })}>
            {gpStartupTrialCounts(trialLimit).map((count) => <option key={count} value={count}>{count === trialLimit ? `${count} · Random only` : count}</option>)}
          </select>
        </div>
      </fieldset>
    </>}
    status={seekHelpId ? <>{status}<span id={seekHelpId} className="sr-only">Seeking back discards later trials.</span></> : status}
    liveControlsLabel="Live GP settings"
    liveControls={<>
      <div className="parameter">
        <div className="parameter-label">
          <div><label htmlFor={`${id}-length`}>Length scale ℓ</label><Help label="length scale">A larger ℓ keeps objective values correlated across wider distances, while a smaller ℓ lets predictions bend more quickly between trials. Dragging switches to Manual.</Help></div>
          <output>{lengthScaleText}</output>
        </div>
        <input id={`${id}-length`} type="range" {...gpLengthScaleRange} value={Math.min(gpLengthScaleRange.max, lengthScaleValue)}
          aria-valuetext={lengthScaleText} onChange={(event) => onChange({ ...settings, lengthScaleRule: "manual", lengthScale: Number(event.target.value) })} />
        <span className="gp-length-rule">{auto ? "Auto rule · MLE" : "Manual rule"}</span>
      </div>
      <div className="parameter">
        <div className="parameter-label">
          <div><label htmlFor={`${id}-explore`}>{exploreLabel}</label><Help label={exploreLabel}>
            {ucb ? <>In {m(String.raw`-\mu(x)+\beta\sigma(x)`)}, β = 0 favors the lowest predicted mean. Higher β gives uncertain regions more weight.</>
              : "ξ is the margin, in standardized units, by which a point must beat the best observation to count as an improvement. Higher ξ shifts EI toward more uncertain regions."}
          </Help></div>
          <output>{exploreValue.toFixed(ucb ? 1 : 2)}</output>
        </div>
        <input id={`${id}-explore`} type="range" {...(ucb ? gpBetaRange : gpXiRange)} value={exploreValue}
          onChange={(event) => onChange({ ...settings, [ucb ? "beta" : "xi"]: Number(event.target.value) })} />
      </div>
    </>}
  />;
}
