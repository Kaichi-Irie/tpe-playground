import { PerformanceSummary } from "./PerformanceSparkline";
import { proposeTwoParamRandom } from "./randomBaseline";
import { formatBest } from "./comparison";
import { domainWidth, usePlay3DSearch, type Play3DSearchSnapshot } from "./usePlay3DSearch";
import { Play3DPlot, type Play3DCamera } from "./Play3DPlot";
import type { Play3DSceneInput } from "./usePlay3DScene";
import type { TwoParamConstraintPreset } from "./twoParamConstraints";
import { measurePlay3D } from "./play3dProfiling";
import type { Play3DViewMode } from "./play3dTopView";
import { PlaybackControls } from "./PlaybackControls";
import { Play3DPerformance } from "./Play3DPerformance";
import LabHintBubble from "./LabHintBubble";
import { playGuides } from "./playGuides";
import { usePlayGuide } from "./usePlayGuide";
import { ModelSettingsPanel } from "./ModelSettingsPanel";
import { GpSettingsPanel } from "./GpSettingsPanel";
import { prepareTwoParamGpView, proposeTwoParamGp } from "./twoParamGp";
import { CmaEsSettingsPanel } from "./CmaEsSettingsPanel";
import { RandomSettingsPanel } from "./RandomSettingsPanel";
import { Help } from "./Help";
import { HelpMath } from "./HelpMath";
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { buildTwoParamView, twoParamDefaultModelSettings, getTwoParamObjective, twoParamObjectivePresets, proposeTwoParamTrial, twoParamProposalFromTrace, twoParamSettings, type DensityMode, type TwoParamObjectivePreset, type TwoParamModelSettings } from "./twoParamTpe";
import type { TwoParamObjectiveDefinition } from "./twoParamObjectives";
import { getSampler, samplersForPage } from "./samplers";
import { buildTwoParamCmaEsView, type TwoParamSampler } from "./twoParamCmaEs";
import { Play3DConstraintSettings } from "./Play3DConstraintSettings";
import { usePlayOverlays } from "./usePlayOverlays";
import { PlotLegend, type PlotLayerItem } from "./PlotLegend";

export { buildPlay3DCandidateScene, type Play3DCandidateInspectorEntry } from "./play3dTpeScene";
export { Play3DConstraintSettings } from "./Play3DConstraintSettings";

type Surface = "objective" | "good" | "bad" | "acquisition";
type Layer = Surface | "observations" | "candidates";
const layers: readonly PlotLayerItem<Layer>[] = [
  { key: "objective", label: "Objective contours", short: "f(x)" },
  { key: "good", label: "Good KDE ℓ(x)", short: "Good" },
  { key: "bad", label: "Bad KDE g(x)", short: "Bad" },
  { key: "observations", label: "Observations", short: "Points" },
  { key: "candidates", label: "Candidates", short: "Cand." },
  {
    key: "acquisition",
    label: "Potential (−log ℓ/g)",
    short: "−log ℓ/g",
    title: "Negated acquisition −log(ℓ/g): lower blue valleys are preferred (ℓ > g); higher red ridges are avoided (g > ℓ)",
  },
];
const cmaEsLayers = ([
  { key: "objective", label: "Objective contours", short: "f(x)" },
  { key: "ellipse", label: "Distribution (1σ/2σ)", short: "Gauss", title: "Current CMA-ES Gaussian distribution with 1σ and 2σ contours" },
  { key: "generation", label: "Generation", short: "Gen" },
  { key: "meanPath", label: "Mean path", short: "Mean" },
  { key: "observations", label: "Observations", short: "Points" },
] as const satisfies readonly PlotLayerItem[]).map((item) => ({ ...item, ariaLabel: item.label }));
const gpLayers = ([
  { key: "objective", label: "Objective contours", short: "f(x)" },
  { key: "mean", label: "Mean μ(x)", short: "Mean" },
  { key: "uncertainty", label: "Uncertainty σ(x)", short: "Uncert." },
  { key: "observations", label: "Observations", short: "Points" },
  { key: "acquisition", label: "Acquisition", short: "Acq" },
] as const satisfies readonly PlotLayerItem[]).map((item) => ({ ...item, ariaLabel: item.label }));
const randomLayers = ([
  { key: "objective", label: "Objective contours", short: "f(x)" },
  { key: "observations", label: "Observations", short: "Points" },
] as const satisfies readonly PlotLayerItem[]).map((item) => ({ ...item, ariaLabel: item.label }));
const defaultRandomVisible: Play3DSceneInput["randomVisible"] = { objective: true, observations: true };
const constraintHintKey = "tpe-play-3d-constraint-hint-seen";
const constrainedModelDefaults = { ...twoParamDefaultModelSettings, infeasibleFilling: true };

// Compact committed state that the App keeps while Play 3D is unmounted.
export interface Play3DSession {
  search: Play3DSearchSnapshot;
  viewMode: Play3DViewMode;
  visible: Play3DSceneInput["visible"];
  gpVisible: Play3DSceneInput["gpVisible"];
  cmaEsVisible: Play3DSceneInput["cmaEsVisible"];
  randomVisible?: Play3DSceneInput["randomVisible"];
  camera?: Play3DCamera;
}

type Play3DProps = {
  sharedSettings?: URLSearchParams | null;
  initialViewMode?: Play3DViewMode;
  /** Restores a previous visit; ignored for share links, which always start fresh at trial 0. */
  sessionRef?: React.RefObject<Play3DSession | null>;
  /** Starts a fresh unshared visit after the default startup trials; ignored for share links and retained sessions. */
  startWithStartup?: boolean;
};

export default function Play3D({ sharedSettings = null, initialViewMode = "3d", sessionRef, startWithStartup = true }: Play3DProps = {}) {
  // Only read the saved session in lazy initializers. Never capture a prior run in render callbacks.
  const restore = () => sharedSettings ? null : sessionRef?.current;
  const [inspection, setInspection] = useState("");
  const search = usePlay3DSearch(sharedSettings, setInspection, () => restore()?.search, startWithStartup);
  const {
    sampler, compare, mode, seed, objectivePreset, constraintPreset, settings, searchSettings, gpSettings, cmaEsSettings, cmaEsDraft,
    activePlayback, step, complete, unsupported, comparedTrials, controls,
    changeCompare, newSeed, editGpSettings, editCmaEsSettings, cancelSeek,
  } = search;
  const seekTarget = controls.targetStep;
  const isCmaEs = sampler === "cmaes", isGp = sampler === "gp", isRandom = sampler === "random";
  const [constraintHint, setConstraintHint] = useState(false);
  const [constraintHintSeen, setConstraintHintSeen] = useState(() => {
    try { return globalThis.sessionStorage?.getItem(constraintHintKey) === "1"; } catch { return false; }
  });
  const constrained = constraintPreset !== "none";
  const samplerDef = getSampler(sampler);
  function changeConstraint(preset: TwoParamConstraintPreset) {
    search.changeConstraint(preset);
    if (preset === "none") setConstraintHint(false);
    else if (sampler === "tpe" && !constraintHintSeen) {
      setConstraintHintSeen(true);
      setConstraintHint(true);
      try { globalThis.sessionStorage?.setItem(constraintHintKey, "1"); } catch { /* The page still remembers the hint. */ }
    }
  }

  function changeSampler(next: TwoParamSampler) {
    if (next !== sampler) setConstraintHint(false);
    search.changeSampler(next);
  }

  const objectiveDefinition: TwoParamObjectiveDefinition = getTwoParamObjective(objectivePreset);
  function editSettings(next: TwoParamModelSettings) {
    if (next.gamma !== settings.gamma) guide.retire("gamma");
    if (next.bandwidth !== settings.bandwidth) guide.retire("bandwidth");
    search.editTpeSettings(next);
  }
  const overlays = usePlayOverlays();
  // Defer the trial history and model settings as a single snapshot.
  // Restarting or switching samplers must never project an old run on a new objective.
  const live = useMemo(() => ({
    trials: activePlayback.trials, sampler, seed, settings: searchSettings, mode, gpSettings, cmaEsSettings,
  }), [activePlayback.trials, sampler, seed, searchSettings, mode, gpSettings, cmaEsSettings]);
  const deferred = useDeferredValue(live);
  const sceneInput = step === 0 || deferred.sampler !== sampler || deferred.seed !== seed
    || deferred.settings.objectivePreset !== objectivePreset || deferred.settings.constraintPreset !== constraintPreset
    ? live : deferred;
  const { trials, mode: sceneMode, settings: sceneSettings, gpSettings: sceneGp, cmaEsSettings: sceneCmaEs } = sceneInput;
  const model = useMemo(() => sampler === "tpe"
    ? measurePlay3D("model", () => buildTwoParamView(trials, sceneMode, sceneSettings)) : null,
  [sampler, trials, sceneMode, sceneSettings]);
  const { kernel, noise, lengthScaleRule, lengthScale } = sceneGp;
  const scoreGp = useMemo(() => isGp && !unsupported
    ? measurePlay3D("model", () => prepareTwoParamGpView(trials, { kernel, noise, lengthScaleRule, lengthScale }, objectivePreset))
    : null, [isGp, unsupported, trials, kernel, noise, lengthScaleRule, lengthScale, objectivePreset]);
  const gpModel = useMemo(() => scoreGp?.(sceneGp) ?? null, [scoreGp, sceneGp]);
  const gpAcquisitionName = sceneGp.acquisition.toUpperCase();
  const cmaEsModel = useMemo(() => isCmaEs && !unsupported
    ? measurePlay3D("model", () => buildTwoParamCmaEsView(trials, sceneCmaEs, objectivePreset)) : null,
  [isCmaEs, unsupported, trials, sceneCmaEs, objectivePreset]);
  const goodWidths = model?.fitted?.snapshot.groups.flatMap((group) => {
    const kernels = group.good.kernels.filter((kernel) => kernel.source.kind === "observation");
    return group.parameterIds.map((id) => ({
      label: id === "x1" ? "x₁" : "x₂",
      values: kernels.map((kernel) => kernel.bandwidths[id]),
    }));
  }) ?? [];
  const proposal = useMemo(() => {
    if (!model || trials.length === twoParamSettings.count) return null;
    return model.fitted && trials.length >= sceneSettings.startupTrials
      ? twoParamProposalFromTrace(model.fitted.propose(seed))
      : proposeTwoParamTrial(trials, seed, sceneMode, sceneSettings);
  }, [trials, sceneSettings, sceneMode, model, seed]);
  const gpProposal = useMemo(() => gpModel && trials.length < twoParamSettings.count
    ? proposeTwoParamGp(trials, seed, sceneGp, gpModel.fitted) : undefined, [gpModel, trials, seed, sceneGp]);
  const { gpPreview } = search;
  useLayoutEffect(() => {
    gpPreview.current = gpProposal && { trials, objectivePreset, proposal: gpProposal };
  }, [gpPreview, gpProposal, trials, objectivePreset]);
  const nextPoint = useMemo(() => {
    if (trials.length === twoParamSettings.count) return null;
    if (isRandom) return proposeTwoParamRandom(trials.length, seed, constraintPreset);
    if (gpProposal) return gpProposal;
    if (!cmaEsModel) return proposal;
    const { x1, x2 } = cmaEsModel.fitted.propose(seed).selected;
    return { x1, x2 };
  }, [trials, isRandom, constraintPreset, gpProposal, cmaEsModel, proposal, seed]);

  const [gpVisible, setGpVisible] = useState(() => restore()?.gpVisible ?? { objective: true, mean: true, uncertainty: true, observations: true, acquisition: false });
  const [visible, setVisible] = useState<Record<Layer, boolean>>(() => restore()?.visible ?? { objective: true, good: true, bad: true, observations: true, candidates: true, acquisition: false });
  const [cmaEsVisible, setCmaEsVisible] = useState(() => restore()?.cmaEsVisible ?? { objective: true, ellipse: true, generation: true, meanPath: true, observations: true });
  const [randomVisible, setRandomVisible] = useState(() => restore()?.randomVisible ?? defaultRandomVisible);
  const guide = usePlayGuide({ page: "play-3d", step: search.tpeStep, startupTrials: settings.startupTrials, acquisitionVisible: visible.acquisition, seeking: seekTarget !== null }, !constraintHint && !isCmaEs && !isGp && !isRandom && !overlays.suppressGuide);
  useEffect(() => {
    if (!constraintHint || overlays.suppressGuide) return;
    function onEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented && !guide.workspaceRef.current?.querySelector("dialog[open]")) {
        event.preventDefault();
        setConstraintHint(false);
        if (document.activeElement?.closest(".lab-guide")) guide.workspaceRef.current?.querySelector<HTMLElement>(".settings-toggle")?.focus();
      }
    }
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [constraintHint, guide.workspaceRef, overlays.suppressGuide]);
  const guideAcquisition = guide.active === "acquisition";
  const [viewMode, setViewMode] = useState(() => restore()?.viewMode ?? initialViewMode);
  const session = useMemo((): Play3DSession => ({ search: search.snapshot, viewMode, visible, gpVisible, cmaEsVisible, randomVisible }),
    [search.snapshot, viewMode, visible, gpVisible, cmaEsVisible, randomVisible]);
  // The camera changes on every drag frame; keep it in a ref so retaining it never re-renders Play 3D.
  const [initialCamera] = useState(() => restore()?.camera);
  const camera = useRef(initialCamera);
  useLayoutEffect(() => {
    if (sessionRef) sessionRef.current = { ...session, camera: camera.current };
  }, [sessionRef, session]);
  const { onRotate, retainCamera } = usePlotCallbacks(guide.retire, sessionRef, camera);
  const isTop = viewMode === "top";
  const showRotateGuide = !isTop && guide.active === "rotate";
  const cmaEsSnapshot = cmaEsModel?.snapshot;
  const feasibleTrials = constrained ? activePlayback.trials.filter((trial) => trial.violation === 0) : activePlayback.trials;
  const feasibleCount = `${feasibleTrials.length} / ${step} feasible`;
  const bestValue = feasibleTrials.length ? formatBest(Math.min(...feasibleTrials.map((trial) => trial.value))) : "—";
  const noFeasibleGood = proposal?.trace.method === "random" && proposal.trace.reason === "no-feasible-good";
  const cmaEsStatus = unsupported ? `${samplerDef.label} · constraints unsupported` : complete ? "Search complete"
    : cmaEsSnapshot ? `CMA-ES · gen ${cmaEsSnapshot.generation} (${cmaEsSnapshot.generationProgress}/${cmaEsSettings.populationSize}) · trial ${step + 1}` : "";
  const experimentSettings = <>
    <div className="scene-toolbar-group">
      <div className="objective-picker parameter">
        <div className="parameter-label"><label htmlFor="objective-preset-play-3d">Objective</label><Help label="Play 3D objective preset">
          <strong>{objectiveDefinition.label}</strong><br />
          Minimize over <HelpMath inline tex="[-5,5]^2" />:<HelpMath tex={objectiveDefinition.formula} />
          {objectiveDefinition.formulaNote && <>{objectiveDefinition.formulaNote}<br /></>}
          Changing it restarts the search.
        </Help></div>
        <select id="objective-preset-play-3d" value={objectivePreset} onChange={(event) => search.changeObjective(event.target.value as TwoParamObjectivePreset)}>{(Object.keys(twoParamObjectivePresets) as TwoParamObjectivePreset[]).map((preset) => <option key={preset} value={preset}>{twoParamObjectivePresets[preset].label}</option>)}</select>
        <p className="objective-prompt">{objectiveDefinition.description}</p>
      </div>
    </div>
    <Play3DConstraintSettings preset={constraintPreset} infeasibleFilling={settings.infeasibleFilling ?? true} onPresetChange={changeConstraint}
      onFillingChange={sampler === "tpe" ? (infeasibleFilling) => editSettings({ ...settings, infeasibleFilling }) : undefined} />
  </>;
  return <section className="visual-workspace play-3d" data-sampler={sampler} ref={guide.workspaceRef} onKeyDown={overlays.suppressGuide ? undefined : guide.onKeyDown} aria-labelledby="play-3d-heading">
    <div className="canvas-plot">
    <div className="canvas-controls">
    <PlaybackControls {...controls} startupTrials={isCmaEs || isRandom || unsupported ? undefined : isGp ? gpSettings.startupTrials : settings.startupTrials} guidePlay={guide.active === "playback"} guideDescribedBy={guide.textId} idSuffix="-play-3d" labelPrefix="Play 3D " describedBy="trial-seek-help-play-3d" />
    <div className="sampler-controls">
      <div className="sampler-toggle" role="group" aria-label="Play 3D sampler">
        {samplersForPage("play-3d").map(({ id, label }) => <button key={id} type="button" aria-pressed={sampler === id} onClick={() => changeSampler(id)}>{label}</button>)}
      </div>
    </div>
    </div>
    <div className="plot-tools">
    {isCmaEs
      ? <PlotLegend ariaLabel="Play 3D plot layers" className="cmaes-legend" items={cmaEsLayers} visible={cmaEsVisible}
        onToggle={(key) => { setCmaEsVisible((current) => ({ ...current, [key]: !current[key] })); setInspection(""); }} />
      : isGp ? <PlotLegend ariaLabel="Play 3D plot layers" className="gp-legend" items={gpLayers} visible={gpVisible}
        onToggle={(key) => { setGpVisible((current) => ({ ...current, [key]: !current[key] })); setInspection(""); }} />
      : isRandom ? <PlotLegend ariaLabel="Play 3D plot layers" className="random-legend" visible={randomVisible}
        items={randomLayers.map((item) => item.key === "observations" && constrained
          ? { ...item, label: "Observations · ✕ infeasible", ariaLabel: "Observations · ✕ infeasible" } : item)}
        onToggle={(key) => { setRandomVisible((current) => ({ ...current, [key]: !current[key] })); setInspection(""); }} />
      : <PlotLegend ariaLabel="Play 3D plot layers" className="tpe-legend" visible={visible}
        items={layers.map((item) => {
          if (item.key === "observations" && constrained) return { ...item, label: "Observations · ✕ infeasible" };
          if (item.key === "acquisition" && guideAcquisition) return { ...item, guideTarget: true, describedBy: guide.textId };
          return item;
        })}
        onToggle={(key) => setVisible((current) => ({ ...current, [key]: !current[key] }))} />}
    <details className="scaling-play-3d"><summary aria-label="How to read this view">?</summary><div className="scaling-content">
      <h3>How to read this view</h3>
      {isCmaEs ? <>
        <p>{isTop ? "Hover or tap the map to inspect coordinates, objective values, and log density when Distribution is visible." : "Drag or use arrow keys to rotate. Hover the bell to inspect relative density and log density."} Use + / − to zoom.</p>
        <p>The green bell in 3D shows the current CMA-ES multivariate Gaussian N(m, σ²C), normalized to a peak of 1. The solid 1σ and dashed 2σ rings appear on the bell and on the floor. In Top view, stronger green shading marks higher density.</p>
        <p>The Mean path traces how the distribution center m moved generation by generation (m₀ → m<sub>g</sub>). Each dot marks an earlier generation and the diamond marks the current mean. Focus it to inspect the generation and σ.</p>
        <p>Green points mark the active generation, or the last finished generation until a new trial arrives. CMA-ES updates its mean and covariance after each population. The hollow marker is the next evaluation.</p>
      </> : isGp ? <>
        <p>{isTop ? "Hover or tap the map to inspect coordinates and visible fields. Zoom in to pan." : "Drag or use arrow keys to rotate. Hover a surface to read its values."} Use + / − to zoom.</p>
        <p>The mean μ(x) predicts the objective. In 3D, it follows the same Linear or Log1p height scale as the objective, so the two surfaces can be compared directly.</p>
        <p>Uncertainty σ(x) forms craters near observations and rises in unexplored regions. In Top view, the same field acts as fog of war: stronger shading marks higher uncertainty.</p>
        <p>Acquisition peaks show where GP prefers to evaluate next. Purple points show observations and the hollow marker shows the next evaluation. During random startup, acquisition is a preview.</p>
      </> : isRandom ? <>
        <p>{isTop ? "Hover or tap the map to inspect coordinates and objective values. Zoom in to pan." : "Drag or use arrow keys to rotate. Hover the surface or focus an observation to read its values."} Use + / − to zoom.</p>
        <p>Random draws each trial uniformly over [−5, 5]², ignoring earlier results. Gray points show observations and the hollow marker shows the next evaluation.</p>
        <p>{constrained ? "The diamond marks the constrained optimum and the boundary outlines the feasible region. ✕ marks infeasible trials." : "The diamond marks the optimum (estimated for Multimodal)."}{isTop ? "" : " Heights follow the Linear or Log1p scale; hover shows original values."}</p>
      </> : isTop ? <>
        <p>Hover or tap the map to inspect coordinates and values. Use + / − to zoom, then drag or use arrow keys to pan.</p>
        <p>Lines trace equal values of the objective and visible fitted layers. Stronger shading marks higher density for ℓ(x) and g(x). Potential (−log ℓ/g) flips the acquisition sign so blue valleys mark preferred regions (ℓ &gt; g), red dashed ridges mark avoided regions (g &gt; ℓ), and the neutral boundary marks ℓ = g.</p>
        <p>{constrained ? "The diamond (or dashed plateau) marks the constrained optimum and the boundary outlines the feasible region. ✕ marks infeasible trials. KDEs appear after 2 observations if Good has trials or a prior." : "The diamond (or dashed plateau) marks the optimum. KDEs appear after 2 observations."} The hollow marker is the next evaluation. {mode === "univariate" ? "When TPE proposes, axis ticks show per-coordinate candidates and dashed lines combine their winners." : "When TPE proposes, dots show sampled candidates and the ringed anchor marks the winner."}</p>
      </> : <>
      <p>Drag or use arrow keys to rotate; + / − to zoom. Hover the surface or focus an observation to read its values.</p>
      <p>The faint surface is the objective; {constrained ? "the diamond (or dashed plateau) marks the constrained optimum and the boundary outlines the feasible region. ✕ marks infeasible trials. KDEs appear after 2 observations if Good has trials or a prior." : "the diamond (or dashed plateau) marks the optimum. KDEs appear after 2 observations."} The hollow marker is the next evaluation. {mode === "univariate" ? "When TPE proposes, axis ticks show per-coordinate candidates and dashed floor lines combine their winners." : "When TPE proposes, floor dots show sampled candidates and the ringed anchor marks the winner."}</p>
      <p>Potential (−log ℓ/g) flips the acquisition sign to match minimization: blue valleys dip below the neutral midpoint where ℓ &gt; g (preferred), and red ridges rise above it where g &gt; ℓ (avoided).</p>
      <p>Objective heights are rescaled to share one view: Linear keeps relative heights; Log1p expands the valley floor. Scaling never changes the optimizer, and hover shows original values.</p>
      </>}
    </div></details>
    </div>
    {unsupported && <div className="cmaes-constraint-notice" role="status">
      <span>{samplerDef.label} does not support constraints.</span>
      <span className="cmaes-constraint-actions">
        <button type="button" onClick={() => changeConstraint("none")}>Remove constraint</button>
        <button type="button" onClick={() => changeSampler("tpe")}>Switch to TPE</button>
      </span>
    </div>}
    <div className="scene-stage">
    <Play3DPlot viewMode={viewMode} setViewMode={setViewMode} setInspection={setInspection}
      initialCamera={initialCamera} onCameraChange={retainCamera}
      onRotate={onRotate} rotateGuideId={showRotateGuide ? guide.textId : undefined}
      objectivePreset={objectivePreset} constraintPreset={constraintPreset} sampler={sampler}
      model={model} gpModel={gpModel} cmaEsModel={cmaEsModel} gpAcquisitionName={gpAcquisitionName}
      proposal={proposal} nextPoint={nextPoint} randomTrials={isRandom ? trials : undefined}
      visible={visible} gpVisible={gpVisible} cmaEsVisible={cmaEsVisible} randomVisible={randomVisible} />
    {!overlays.suppressGuide && constraintHint && <LabHintBubble textId="constraint-hint-text-play-3d" message="✕ marks trials that break the constraint. TPE fills open spots in the Good group with the trials that break it least. Turn Infeasible filling off in Settings to compare." phase="meaning" placement="bottom" onDismiss={(keyboard) => {
      setConstraintHint(false);
      if (keyboard) guide.workspaceRef.current?.querySelector<HTMLElement>(".settings-toggle")?.focus();
    }} />}
    {!overlays.suppressGuide && guide.active && (guide.active !== "rotate" || showRotateGuide) && <LabHintBubble textId={guide.textId}
      message={guide.active === "acquisition" ? "Turn on Potential (−log ℓ/g) to see the negated acquisition. TPE favors the lowest blue valleys." : playGuides[guide.active].action}
      phase="action" placement="bottom" onDismiss={guide.dismiss} />}
    </div>
    <div className="scene-inspection" aria-live="polite">{seekTarget === null ? inspection : <>Moving to trial {seekTarget}… <button type="button" onClick={cancelSeek}>Cancel</button></>}</div>
    </div>

    <h2 id="play-3d-heading" className="sr-only">Explore two dimensions</h2>
    {isCmaEs ? <CmaEsSettingsPanel {...overlays.tune} experiment={{ page: "play-3d", sampler, preset: objectivePreset, constraint: constraintPreset, cmaEsSettings, compare }}
      draftSettings={cmaEsDraft} onChange={editCmaEsSettings} seed={seed} onNewSeed={newSeed} status={cmaEsStatus}>{experimentSettings}</CmaEsSettingsPanel>
    : isGp ? <GpSettingsPanel {...overlays.tune} experiment={{ page: "play-3d", sampler, preset: objectivePreset, constraint: constraintPreset, gpSettings, compare }}
      seedLabel="Play 3D Search seed" seekHelpId="trial-seek-help-play-3d"
      resolvedLengthScale={gpModel?.resolvedLengthScale ?? gpSettings.lengthScale} onChange={editGpSettings}
      seed={seed} onNewSeed={newSeed} trialLimit={twoParamSettings.count}
      status={unsupported ? "GP · constraints unsupported" : complete ? "Search complete"
        : step < gpSettings.startupTrials ? `Random start · ${step + 1} / ${gpSettings.startupTrials}` : `GP · trial ${step + 1}`}>{experimentSettings}</GpSettingsPanel>
    : isRandom ? <RandomSettingsPanel {...overlays.tune} experiment={{ page: "play-3d", sampler: "random", preset: objectivePreset, constraint: constraintPreset, compare }}
      seedLabel="Play 3D Search seed" seekHelpId="trial-seek-help-play-3d" seed={seed} onNewSeed={newSeed}
      status={complete ? "Search complete" : `Random · trial ${step + 1}${constrained ? ` · ${feasibleCount}` : ""}`}
      note={nextPoint ? `Next (x₁, x₂) = (${nextPoint.x1.toFixed(2)}, ${nextPoint.x2.toFixed(2)}) · Uniform draws over [−5, 5]².` : "Uniform draws over [−5, 5]²."}>{experimentSettings}</RandomSettingsPanel>
    : <ModelSettingsPanel {...overlays.tune} guideTuneTarget={guide.active === "gamma" || guide.active === "bandwidth"} guideTuneDescribedBy={guide.textId} experiment={{ page: "play-3d", preset: objectivePreset, mode, constraint: constraintPreset, settings, compare }} className="settings-play-3d" idSuffix="-play-3d" labelPrefix="Play 3D " defaultSettings={constrained ? constrainedModelDefaults : twoParamDefaultModelSettings} trialLimit={twoParamSettings.count} domainWidth={domainWidth} widths={goodWidths} disableEi={constrained} guide={guide.settingsGuide} onChange={editSettings} seed={seed} onNewSeed={newSeed}
      status={<div className="proposal">
        <span>{!proposal ? "Search complete" : noFeasibleGood ? `Uniform random · trial ${step + 1}` : proposal.method === "random" ? `Random start · ${step + 1} / ${settings.startupTrials}` : `TPE · trial ${step + 1}`}</span>
        <Help label="Play 3D trial playback">
          {!proposal ? `Search complete. All ${twoParamSettings.count} trials evaluated.` : noFeasibleGood ? "There is no Good group yet. The next trial is a uniform random draw." : proposal.method === "random"
            ? `Initial random exploration · ${step + 1} / ${settings.startupTrials}. ${settings.startupTrials === twoParamSettings.count ? "Every trial in this search is random." : `Uniform random draw until TPE starts at trial ${settings.startupTrials + 1}.`}`
            : `TPE proposal · trial ${step + 1}. Drew ${sceneInput.settings.candidates} candidate${sceneInput.settings.candidates === 1 ? "" : "s"}${sceneInput.mode === "univariate" ? " per coordinate from ℓ and picked the highest ℓ/g for each." : " from ℓ(x) and picked the highest ℓ(x)/g(x)."}`}{" "}
          <span id="trial-seek-help-play-3d">Seeking back discards later trials.</span>
        </Help>
        {constrained && <span> · {feasibleCount}</span>}
      </div>}>
      {experimentSettings}
      <div className="scene-toolbar-group">
        <div className="parameter density-picker"><div className="parameter-label"><label className="sr-only" htmlFor="density-mode">Density model</label><Help label="Play 3D density model"><strong>{mode === "multivariate" ? "Multivariate" : "Univariate"}</strong><br />Multivariate: kernels span both coordinates, keeping each (x₁, x₂) pair together. Univariate: each coordinate has its own KDE and candidate draw.</Help></div><select id="density-mode" value={mode} onChange={(event) => search.changeMode(event.target.value as DensityMode)}><option value="multivariate">Multivariate</option><option value="univariate">Univariate</option></select></div>
        </div>
    </ModelSettingsPanel>}
    <details className="performance-monitor" {...overlays.performance}>
      <PerformanceSummary bestValue={bestValue} sampler={sampler} compare={compare} trials={activePlayback.trials} comparedTrials={comparedTrials} />
      {overlays.performanceOpen && <Play3DPerformance compare={compare} onCompareChange={changeCompare}
        onFocusSampler={changeSampler} onSeek={controls.onMove} comparedTrials={comparedTrials} trials={activePlayback.trials} proposals={activePlayback.proposals} seed={seed} objectivePreset={objectivePreset} constraintPreset={constraintPreset} mode={mode} settings={settings} sampler={sampler} gpSettings={gpSettings} />}
    </details>
  </section>;
}

// These stable callbacks outlive a run. Keep their closure separate from the history and scene.
function usePlotCallbacks(retire: ReturnType<typeof usePlayGuide>["retire"], sessionRef: Play3DProps["sessionRef"],
  camera: React.RefObject<Play3DCamera | undefined>) {
  const onRotate = useCallback(() => retire("rotate"), [retire]);
  const retainCamera = useCallback((next: Play3DCamera) => {
    camera.current = next;
    if (sessionRef?.current) sessionRef.current = { ...sessionRef.current, camera: next };
  }, [sessionRef, camera]);
  return { onRotate, retainCamera };
}
