import { useId, type ReactNode } from "react";
import { Help } from "./Help";
import { HelpMath } from "./HelpMath";
import { SamplerSettingsShell, type TuneControls } from "./SamplerSettingsShell";
import type { ShareExperiment } from "./shareSearch";
import { cmaEsPopulationSizeRange, cmaEsSigma0Range, cmaEsX0Range, matchesOptunaCmaEsPreset, matchesTwoParamCmaEsDefaults, optunaCmaEsPreset, twoParamCmaEsDefaults, type TwoParamCmaEsSettings } from "./twoParamCmaEs";

const m = (tex: string) => <HelpMath inline tex={tex} />;

interface Props extends TuneControls {
  children: ReactNode;
  experiment: Extract<ShareExperiment, { sampler: "cmaes" }>;
  draftSettings?: TwoParamCmaEsSettings | null;
  onChange: (settings: TwoParamCmaEsSettings) => void;
  seed: number;
  onNewSeed: () => void;
  status: string;
}

const meanOptions = Array.from(
  { length: (cmaEsX0Range.max - cmaEsX0Range.min) / cmaEsX0Range.step + 1 },
  (_, index) => cmaEsX0Range.min + index * cmaEsX0Range.step,
);
const populationOptions = Array.from(
  { length: cmaEsPopulationSizeRange.max - cmaEsPopulationSizeRange.min + 1 },
  (_, index) => cmaEsPopulationSizeRange.min + index,
);

export function CmaEsSettingsPanel({ children, experiment, draftSettings, onChange, seed, onNewSeed, status, ...tune }: Props) {
  const id = useId();
  const committedSettings = experiment.cmaEsSettings ?? twoParamCmaEsDefaults;
  const settings = draftSettings ?? committedSettings;
  const { sigma0, populationSize, x0 } = settings;
  const populationText = populationSize === twoParamCmaEsDefaults.populationSize ? "6 · Auto" : String(populationSize);
  const changeSigma = (value: number) => onChange({ ...settings, sigma0: value });
  const changePopulation = (value: number) => onChange({ ...settings, populationSize: value });
  return (
    <SamplerSettingsShell
      {...tune} liveSummary={`σ₀ ${committedSettings.sigma0.toFixed(2)} · λ ${committedSettings.populationSize}`}
      className="cmaes-model-controls"
      experiment={experiment}
      seed={seed}
      seedLabel="Play 3D Search seed"
      onNewSeed={onNewSeed}
      isDefault={matchesTwoParamCmaEsDefaults(committedSettings)}
      onReset={() => onChange(twoParamCmaEsDefaults)}
      isOptunaPreset={matchesOptunaCmaEsPreset(committedSettings)}
      onOptunaPreset={() => onChange(optunaCmaEsPreset)}
      optunaPresetHelp={<>
        On this domain, Optuna’s CmaEsSampler defaults give {m(String.raw`\sigma_0=\mathrm{span}/6\approx1.67`)}, {m(String.raw`\lambda=6`)}, and {m("x_0=(0,0)")}. Optuna starts with one random trial and uses a different random number stream, so the same seed can give a different trajectory.
      </>}
      experimentFields={children}
      modelFields={
        <fieldset className="settings-fields"><legend>CMA-ES</legend>
          <div className="parameter">
            <div className="parameter-label">
              <div><label htmlFor={`${id}-sigma-settings`}>Initial σ₀</label><Help label="initial step size">
                Sets the initial spread of the search distribution {m(String.raw`\mathcal{N}(x_0,\sigma_0^2 I)`)}. Larger {m(String.raw`\sigma_0`)} explores a wider area in the first generation, while smaller values keep samples closer to {m("x_0")}. CMA-ES adapts {m(String.raw`\sigma`)} after each generation.
              </Help></div>
            </div>
            <input key={sigma0} id={`${id}-sigma-settings`} type="number" {...cmaEsSigma0Range} defaultValue={sigma0.toFixed(2)}
              onBlur={(event) => {
                const input = event.currentTarget;
                const value = input.valueAsNumber;
                if (input.validity.valid && Number.isFinite(value) && value !== sigma0) changeSigma(value);
                else input.value = sigma0.toFixed(2);
              }}
              onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
          </div>
          <div className="parameter">
            <div className="parameter-label">
              <div><label htmlFor={`${id}-population-settings`}>Population size λ</label><Help label="population size">
                Sets the number of trials per generation. CMA-ES updates the mean, covariance, and step size using the best {m(String.raw`\mu=\lfloor\lambda/2\rfloor`)} points. A larger population can make each update more reliable and costs more trials per update. Auto uses {m(String.raw`4+\lfloor3\ln d\rfloor=6`)} in two dimensions.
              </Help></div>
            </div>
            <select id={`${id}-population-settings`} value={populationSize} onChange={(event) => changePopulation(Number(event.target.value))}>
              {populationOptions.map((value) => <option key={value} value={value}>{value === twoParamCmaEsDefaults.populationSize ? "6 · Auto" : value}</option>)}
            </select>
          </div>
          <fieldset className="settings-fields cmaes-mean-settings">
            <legend>Initial mean x₀ <Help label="initial mean">
              Sets the starting center {m("x_0=(x_1,x_2)")} of the search distribution. The default is {m("(0,0)")}. Move the center to see how CMA-ES recovers from an off-center start.
            </Help></legend>
            {(["x1", "x2"] as const).map((axis) => <div className="parameter" key={axis}>
              <div className="parameter-label"><label htmlFor={`${id}-${axis}`}>{axis === "x1" ? "x₁" : "x₂"}</label></div>
              <select id={`${id}-${axis}`} value={x0[axis]} onChange={(event) => onChange({ ...settings, x0: { ...x0, [axis]: Number(event.target.value) } })}>
                {meanOptions.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </div>)}
          </fieldset>
        </fieldset>
      }
      status={<>{status}<span id="trial-seek-help-play-3d" className="sr-only">Seeking back discards later trials.</span></>}
      liveControlsLabel="Live CMA-ES settings"
      liveControls={<>
          <div className="parameter">
            <div className="parameter-label">
              <div><label htmlFor={`${id}-sigma`}>Initial σ₀</label><Help label="initial σ₀">A larger initial σ₀ spreads samples over a wider area in the first generation. CMA-ES adapts σ automatically after each generation.</Help></div>
              <output>{sigma0.toFixed(2)}</output>
            </div>
            <input id={`${id}-sigma`} type="range" {...cmaEsSigma0Range} value={sigma0} onChange={(event) => changeSigma(Number(event.target.value))} />
          </div>
          <div className="parameter">
            <div className="parameter-label">
              <div><label htmlFor={`${id}-population`}>Population λ</label><Help label="population λ">Number of trials per generation before updating the distribution. A larger λ can make each update more reliable and costs more trials per generation.</Help></div>
              <output>{populationText}</output>
            </div>
            <input id={`${id}-population`} type="range" {...cmaEsPopulationSizeRange} value={populationSize} aria-valuetext={populationText} onChange={(event) => changePopulation(Number(event.target.value))} />
          </div>
      </>}
    />
  );
}
