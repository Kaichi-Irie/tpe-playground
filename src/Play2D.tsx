import { PerformanceSummary } from "./PerformanceSparkline";
import { RandomSettingsPanel } from "./RandomSettingsPanel";
import { formatBest, gpRunLabel } from "./comparison";
import { usePlotSize } from "./usePlotSize";
import { PlaybackControls } from "./PlaybackControls";
import { PlotLegend, type PlotLayerItem } from "./PlotLegend";
import LabHintBubble from "./LabHintBubble";
import { playGuides } from "./playGuides";
import { usePlayGuide } from "./usePlayGuide";
import { ModelSettingsPanel } from "./ModelSettingsPanel";
import type { SharedSearch } from "./shareSearch";
import { useCallback, useMemo, useState, type PointerEvent } from "react";
import { trialLimit, buildOneParamView, prior, searchDefaults, defaults, domain, proposeTrial, oneParamProposalFromTrace, type Trial } from "./oneParamTpe";
import { getObjective, objectivePresets, type ObjectivePreset } from "./objectives";
import { Help } from "./Help";
import { HelpMath } from "./HelpMath";
import { ProgressComparison } from "./ProgressComparison";
import { logTruncatedNormalPeak } from "./model/tpe/truncnorm";
import { GpSettingsPanel } from "./GpSettingsPanel";
import { samplersForPage } from "./samplers";
import { usePlayOverlays } from "./usePlayOverlays";
import { domainWidth, usePlay2DSearch } from "./usePlay2DSearch";
import { confidenceBandPath, plotLine, posteriorPath } from "./play2dPaths";

const grid = Array.from({ length: 501 }, (_, i) => domain[0] + i / 50);
const defaultSearch: SharedSearch<ObjectivePreset> = {
  seed: 42,
  preset: "multimodal",
  settings: { ...defaults, priorWeight: prior.weight, ...searchDefaults },
};

type Play2DProps = {
  active: boolean;
  hidden: boolean;
  sharedSettings: URLSearchParams | null;
  visit: number;
  navigation: number;
};

const layers = [
  { key: "objective", label: "Objective f(x)", short: "f(x)" },
  { key: "good", label: "Good KDE ℓ(x)", short: "Good" },
  { key: "bad", label: "Bad KDE g(x)", short: "Bad" },
  { key: "observations", label: "Observations", short: "Points" },
  { key: "acquisition", label: "Acquisition", short: "Acq" },
] as const satisfies readonly PlotLayerItem[];

const gpLayers = [
  layers[0],
  { key: "mean", label: "Mean μ(x)", short: "μ(x)" },
  { key: "band", label: "Band ±2σ", short: "±2σ" },
  layers[3],
  layers[4],
] as const satisfies readonly PlotLayerItem[];

const randomLayers = [layers[0], layers[3]] as const satisfies readonly PlotLayerItem[];

export default function Play2D({ active, hidden, sharedSettings, visit, navigation }: Play2DProps) {
  const { ref: chartRef, width, height, typeScale } = usePlotSize();
  const W = Math.max(240, width), H = Math.max(96 * typeScale, height);
  const compactChart = W < 600;
  // Short plots keep their full-size labels with a tighter bottom gutter and fewer y-axis labels.
  const shortChart = H < 160 * typeScale;
  const yTickLabels = shortChart ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1];
  const box = {
    left: 28 * typeScale,
    right: W - (compactChart ? 12 : 92) * typeScale,
    top: 32 * typeScale,
    bottom: H - (shortChart ? 36 : 48) * typeScale,
  };
  const {
    search, isGp, isRandom, randomProposal, trials, tpeTrials, tpeConfig, comparedTrials, tpeProposals: proposals, gpProposals, gpModel, gpProposal,
    controls, seekError, selected, hoverX, select, hover,
    cancelSeek, changeCompare, changeSampler, focusSampler, editTpe, editGp, changeObjective, newSeed,
  } = usePlay2DSearch({ active, sharedSettings, navigation, defaultSearch, grid });
  const { step, targetStep: seekTarget } = controls;
  const { seed, preset: objectivePreset, settings, gpSettings, sampler, compare } = search;
  const isTpe = sampler === "tpe";
  const { priorWeight, startupTrials, candidates, gamma, bandwidth } = settings;
  const objectiveDefinition = getObjective(objectivePreset);
  const objectiveValues = useMemo(() => grid.map(objectiveDefinition.evaluate), [objectiveDefinition]);
  const activeStartupTrials = isRandom ? undefined : isGp ? gpSettings.startupTrials : startupTrials;
  const overlays = usePlayOverlays();

  const [visible, setVisible] = useState({ objective: true, good: true, bad: true, observations: true, acquisition: false });
  const [gpVisible, setGpVisible] = useState({ objective: true, mean: true, band: true, observations: true, acquisition: true });
  const [randomVisible, setRandomVisible] = useState({ objective: true, observations: true });
  const guide = usePlayGuide<HTMLDivElement>({ page: "play-2d", step, startupTrials, acquisitionVisible: visible.acquisition, seeking: seekTarget !== null }, active && !isGp && !isRandom && !overlays.suppressGuide);
  const guideAcquisition = guide.active === "acquisition";
  const model = useMemo(() => buildOneParamView(tpeTrials, grid, priorWeight, tpeConfig),
    [tpeTrials, priorWeight, tpeConfig]);
  const proposal = useMemo(() => {
    if (!isTpe || step >= trialLimit) return undefined;
    if (proposals[step]) return proposals[step];
    return model.fitted && step >= startupTrials
      ? oneParamProposalFromTrace(model.fitted.propose(seed))
      : proposeTrial(tpeTrials, seed, priorWeight, tpeConfig);
  }, [isTpe, step, proposals, model.fitted, tpeTrials, seed, priorWeight, startupTrials, tpeConfig]);
  const nextX = isGp ? gpProposal?.x : isRandom ? randomProposal?.x : proposal?.x;
  const nextPrediction = gpProposal?.trace.method === "gp" ? gpProposal.trace.prediction : gpProposal && gpModel?.evaluate?.(gpProposal.x);
  const showCandidateTicks = !compactChart && isTpe && (proposal?.candidates.length ?? 0) > 0;
  const bestValue = trials.length ? formatBest(Math.min(...trials.map((trial) => trial.y))) : "—";

  const gpChart = useMemo(() => {
    if (!gpModel) return null;
    const bounds = (sigma: number) => {
      const upper = gpModel.mean.map((mean, i) => mean + sigma * gpModel.std[i]);
      const lower = gpModel.mean.map((mean, i) => mean - sigma * gpModel.std[i]);
      return { upper, lower };
    };
    const outer = bounds(2);
    const sampleValues = gpModel.posteriorSamples.flat();
    return {
      outer, inner: bounds(1),
      low: Math.floor(Math.min(0, ...outer.lower, ...sampleValues)),
      high: Math.ceil(Math.max(8, ...objectiveValues, ...outer.upper, ...sampleValues)),
    };
  }, [gpModel, objectiveValues]);
  const yMin = gpChart?.low ?? 0;
  const yMax = gpChart?.high ?? 8;
  const { left, right, top, bottom } = box;
  const acquisitionX = isGp ? right : W - 38 * typeScale;
  const sx = useCallback((x: number) => left + (x - domain[0]) / domainWidth * (right - left), [left, right]);
  const sy = useCallback((y: number) => bottom - (y - yMin) / (yMax - yMin) * (bottom - top), [top, bottom, yMin, yMax]);
  const objectivePath = useMemo(() => plotLine(grid, objectiveValues, sx, sy), [objectiveValues, sx, sy]);
  const path = (ys: number[], scale: (y: number) => number) => plotLine(grid, ys, sx, scale);
  const area = (line: string) => `${line} L${right},${bottom} L${left},${bottom} Z`;
  const acquisition = gpModel?.acquisition ?? model.acquisition;
  const isEi = isGp && gpSettings.acquisition === "ei";
  const acquisitionLow = isEi ? 0 : isGp && acquisition.length ? Math.min(...acquisition) : Math.min(0, ...acquisition);
  const acquisitionHigh = isGp && acquisition.length ? Math.max(...acquisition) : Math.max(1, ...acquisition);
  const acquisitionPadding = isEi ? 0 : Math.max(isGp ? 0.001 : 0, (acquisitionHigh - acquisitionLow) * 0.12);
  const acquisitionMin = acquisitionLow - acquisitionPadding;
  const acquisitionMax = isEi ? Math.max(1e-6, acquisitionHigh * 1.12) : acquisitionHigh + acquisitionPadding;
  const sa = useCallback((value: number) => bottom - (value - acquisitionMin) / (acquisitionMax - acquisitionMin) * (bottom - top),
    [top, bottom, acquisitionMin, acquisitionMax]);
  const acquisitionName = gpSettings.acquisition.toUpperCase();
  const gpPaths = useMemo(() => {
    if (!gpModel?.fitted || !gpChart) return null;
    const band = ({ upper, lower }: typeof gpChart.outer) => confidenceBandPath(grid, upper, lower, sx, sy);
    return {
      outer: band(gpChart.outer),
      inner: band(gpChart.inner),
      mean: plotLine(grid, gpModel.mean, sx, sy),
      samples: gpModel.posteriorSamples.map((sample) => posteriorPath(gpModel.sampleGrid, sample, sx, sy)),
      acquisition: plotLine(grid, gpModel.acquisition, sx, sa),
    };
  }, [gpModel, gpChart, sx, sy, sa]);
  const hoverPrediction = hoverX === null ? null : gpModel?.evaluate?.(hoverX);
  function inspectGp(event: PointerEvent<SVGSVGElement>) {
    if (!gpModel?.fitted || event.pointerType === "touch") return;
    if (event.target instanceof Element && event.target.closest(".gp-point")) {
      hover(null);
      return;
    }
    const svg = event.currentTarget;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const { x, y } = point.matrixTransform(matrix.inverse());
    hover(x < left || x > right || y < top || y > bottom ? null : domain[0] + (x - left) / (right - left) * domainWidth);
  }

  const group = model.fitted?.snapshot.groups[0];
  const goodWidths = group?.good.kernels.filter((kernel) => kernel.source.kind === "observation").map((kernel) => kernel.bandwidths.x) ?? [];
  const peak = useMemo(() => {
    if (!group) return Math.exp(logTruncatedNormalPeak(prior.mean, bandwidth, ...domain));
    return Math.max(...[...group.good.kernels, ...group.bad.kernels].map((kernel) =>
      Math.exp(logTruncatedNormalPeak(kernel.center.x, kernel.bandwidths.x, ...domain)),
    ));
  }, [group, bandwidth]);
  const densityMax = Math.ceil(peak * 10) / 10;
  const groupName = (trial: Trial) => step < 2 ? "Unclassified" : goodIds.has(trial.id) ? "Good" : "Bad";
  const sd = (d: number) => box.bottom - d / densityMax * (box.bottom - box.top);
  const goodIds = new Set(model.good.map((t) => t.id));
  const showGood = isTpe && visible.good && model.good.length > 0;
  const showBad = isTpe && visible.bad && model.bad.length > 0;
  const goodPath = showGood ? path(model.goodDensity, sd) : "";
  const badPath = showBad ? path(model.badDensity, sd) : "";
  const showAcquisition = isGp ? gpVisible.acquisition : isTpe && visible.acquisition;
  const objectivePicker = <section className="search-toolbar" aria-label="Search controls">
    <div className="plot-header">
      <div className="objective-picker parameter">
        <div className="parameter-label"><label htmlFor="objective-preset">Objective</label><Help label={`${objectiveDefinition.label} preset`}><strong>{objectiveDefinition.label}</strong><br />{objectiveDefinition.description}<HelpMath tex={objectiveDefinition.formula} />The constant <HelpMath inline tex="c" /> shifts the minimum to 1. Changing it restarts the search.</Help></div>
        <select id="objective-preset" value={objectivePreset} onChange={(event) => changeObjective(event.target.value as ObjectivePreset)}>{(Object.keys(objectivePresets) as ObjectivePreset[]).map((preset) => <option key={preset} value={preset}>{objectivePresets[preset].label}</option>)}</select>
      </div>
    </div>
  </section>;

  return (
    <div hidden={hidden} className="visual-workspace play-2d" data-sampler={sampler} ref={guide.workspaceRef} onKeyDown={(event) => {
      if (seekTarget !== null && event.key === "Escape" && !event.defaultPrevented && !(event.target as Element).closest("dialog")) {
        event.preventDefault();
        cancelSeek();
      } else if (!overlays.suppressGuide) guide.onKeyDown(event);
    }}>
      <section className="canvas-plot" aria-labelledby="plot-heading">
        <div className="canvas-controls">
          <PlaybackControls {...controls} startupTrials={activeStartupTrials} guidePlay={guide.active === "playback"} guideDescribedBy={guide.textId} />
          <div className="sampler-controls">
            <div className="sampler-toggle" role="group" aria-label="Play 2D sampler">
              {samplersForPage("play-2d").map(({ id, label }) => <button key={id} type="button" aria-pressed={sampler === id} onClick={() => changeSampler(id)}>{label}</button>)}
            </div>
          </div>
        </div>

        <h2 id="plot-heading" className="sr-only">Minimize the objective function</h2>
        <div className="plot-tools">
          {isGp ? <PlotLegend ariaLabel="Plot layers" className="gp-legend" visible={gpVisible} items={gpLayers}
            onToggle={(key) => { hover(null); setGpVisible((current) => ({ ...current, [key]: !current[key] })); }} />
            : isRandom ? <PlotLegend ariaLabel="Plot layers" className="random-legend" visible={randomVisible} items={randomLayers} onToggle={(key) => setRandomVisible((current) => ({ ...current, [key]: !current[key] }))} />
            : <PlotLegend ariaLabel="Plot layers" visible={visible}
            items={layers.map((item) => item.key === "acquisition" && guideAcquisition
              ? { ...item, guideTarget: true, describedBy: guide.textId }
              : item)}
            onToggle={(key) => setVisible((current) => ({ ...current, [key]: !current[key] }))} />}
        <div className="plot-guide"><Help label="how to read this plot"><strong>How to read this plot</strong>
        {isGp ? <span className="plot-guide-description">Violet shading shows ±1σ and ±2σ around the predicted mean. Four faint curves show possible objective functions drawn from the posterior. {acquisitionName} uses a separate scale, with higher scores preferred. Vertical gray dashes mark the next evaluation. During random startup, the acquisition curve is a preview.</span> : isRandom ? <span className="plot-guide-description">Each trial is drawn independently and uniformly across [−5, 5], without using past observations. Vertical gray dashes mark the next evaluation. Select an observation to inspect it.</span> : <>
        <span className="line-key"><span><i className="split-key" /> Horizontal gray dashes: good/bad split</span><span><i className="next-key" /> Vertical gray dashes: next evaluation</span>{showCandidateTicks && <span>Gray ticks: sampled candidates</span>}</span>
        <span className="plot-guide-description">{compactChart ? "Objective: left axis. Good and bad KDEs share one scale. Acquisition uses its own scale, higher is better. Density and acquisition tick labels are omitted to leave more space for the plot." : <>Objective: left axis · KDEs: right axis · acquisition <HelpMath inline tex={String.raw`\log\bigl(\ell(x)/g(x)\bigr)`} />: far-right axis, higher is better.</>} KDEs appear after 2 observations. {step < startupTrials ? "Acquisition is a preview during initial random exploration." : `The selected point is best among ${candidates} sampled candidate${candidates === 1 ? "" : "s"}, not necessarily the curve’s global maximum.`}</span></>}</Help></div>
        </div>
        <div className="plot-stage">
        <div className="chart-scroll"><svg ref={chartRef} viewBox={`0 0 ${W} ${H}`} aria-labelledby="chart-title chart-description" role="img" onPointerMove={isGp ? inspectGp : undefined} onPointerLeave={isGp ? () => hover(null) : undefined}>
          <title id="chart-title">{isRandom ? `Objective function and ${step} uniform random observations` : `Objective function, ${step} observations, ${isGp ? "GP posterior" : "good and bad KDEs"}, and acquisition`}</title><desc id="chart-description">Search parameter x from -5 to 5. {isRandom ? "Vertical gray dashes mark the next evaluation. Select an observation to inspect it." : isGp ? "The mean, uncertainty bands and possible objective curves share the objective axis. The acquisition curve uses its own scale. Vertical dashes mark the next evaluation. Select an observation to inspect it." : <>{compactChart ? "Left axis: objective value. Density and acquisition tick labels are omitted in this compact view. Good and bad densities share one scale; the log density ratio uses a separate scale, higher is better." : "Left axis: objective value. Right axis: probability density. Far-right axis: log density ratio, higher is better."} Horizontal gray dashes mark the split; vertical gray dashes mark the next evaluation. Select an observation to inspect it.</>}</desc>
          <defs><clipPath id="plot-clip"><rect x={box.left} y={box.top} width={box.right - box.left} height={box.bottom - box.top} /></clipPath></defs>
          <text x={box.left} y={20 * typeScale} className="axis-title">Minimize f(x) ↓</text>
          {isTpe && <text x={box.right} y={20 * typeScale} textAnchor="end" className="axis-title">{compactChart ? (visible.acquisition ? "KDE · log ℓ/g" : "Good / Bad KDE") : "Probability density"}</text>}
          {showAcquisition && acquisition.length > 0 && (!compactChart || isGp) && <g className="acquisition-axis">
            <text x={compactChart ? right : W - 4 * typeScale} y={20 * typeScale} textAnchor="end" className="axis-title">{isGp ? `${acquisitionName} ↑` : "log ℓ/g ↑"}</text>
            {!compactChart && <>
              <line x1={acquisitionX} x2={acquisitionX} y1={top} y2={bottom} />
              {yTickLabels.map((fraction) => {
                const raw = acquisitionMin + fraction * (acquisitionMax - acquisitionMin);
                const value = Math.abs(raw) < 1e-12 ? 0 : raw;
                const span = acquisitionMax - acquisitionMin;
                const label = isGp && span < 0.01 ? (value === 0 ? "0" : value.toExponential(1)) : value.toFixed(isGp && span < 1 ? 3 : 1);
                return <text key={fraction} x={acquisitionX + 5 * typeScale} y={sa(value) + 4 * typeScale}>{label}</text>;
              })}
            </>}
          </g>}
          {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
            const y = yMin + fraction * (yMax - yMin);
            return <g key={fraction}>
              <line x1={left} x2={right} y1={sy(y)} y2={sy(y)} className="grid" />
              {yTickLabels.includes(fraction) && <>
                <text x={left - (isGp ? 4 : 14) * typeScale} y={sy(y) + 4 * typeScale} textAnchor="end">{Number(y.toFixed(1))}</text>
                {isTpe && !compactChart && <text x={right + 14 * typeScale} y={sy(y) + 4 * typeScale}>{(densityMax * fraction).toFixed(2)}</text>}
              </>}
            </g>;
          })}
          {(compactChart ? [-5, 0, 5] : [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5]).map((x) => <g key={x}><line x1={sx(x)} x2={sx(x)} y1={box.top} y2={box.bottom} className="grid vertical" /><text x={sx(x)} y={box.bottom + (shortChart ? 10 : 22) * typeScale} textAnchor="middle">{x}</text></g>)}
          <g clipPath="url(#plot-clip)">
            {showBad && <><path d={area(badPath)} className="bad-area" /><path d={badPath} className="bad-line" /></>}
            {showGood && <><path d={area(goodPath)} className="good-area" /><path d={goodPath} className="good-line" /></>}
            {isTpe && visible.acquisition && model.acquisition.length > 0 && <path d={path(model.acquisition, sa)} className="acquisition-line" />}
            {isTpe && model.threshold !== null && <line x1={box.left} x2={box.right} y1={sy(model.threshold)} y2={sy(model.threshold)} className="threshold" />}
            {gpPaths && gpVisible.band && <>
              <path d={gpPaths.outer} className="gp-band-outer" />
              <path d={gpPaths.inner} className="gp-band-inner" />
              {gpPaths.samples.map((sample, i) => <path key={i} d={sample} className="gp-sample-line" />)}
            </>}
            {(isGp ? gpVisible.objective : isRandom ? randomVisible.objective : visible.objective) && <path d={objectivePath} className="objective-line" />}
            {gpPaths && gpVisible.mean && <path d={gpPaths.mean} className="gp-mean-line" />}
            {gpPaths && gpVisible.acquisition && <path d={gpPaths.acquisition} className="gp-acq-line" />}
            {nextX !== undefined && <g aria-label={isTpe ? "Proposed point and candidate positions" : "Proposed point"}>
              {showCandidateTicks && proposal?.candidates.map((candidate, i) => <line key={i} x1={sx(candidate.x)} x2={sx(candidate.x)} y1={box.bottom - 12} y2={box.bottom} className="candidate-tick"><title>Candidate {i + 1}: x = {candidate.x.toFixed(3)}, log ℓ/g = {candidate.logRatio.toFixed(3)}</title></line>)}
              <line x1={sx(nextX)} x2={sx(nextX)} y1={box.top} y2={box.bottom} className="proposal-line"><title>Next x = {nextX.toFixed(3)}</title></line>
            </g>}
            {hoverX !== null && hoverPrediction && <g aria-hidden="true" className="gp-hover">
              <line x1={sx(hoverX)} x2={sx(hoverX)} y1={top} y2={bottom} className="gp-hover-line" />
              <line x1={sx(hoverX)} x2={sx(hoverX)} y1={sy(hoverPrediction.mean + 2 * hoverPrediction.std)} y2={sy(hoverPrediction.mean - 2 * hoverPrediction.std)} className="gp-hover-bar" />
              <circle cx={sx(hoverX)} cy={sy(hoverPrediction.mean)} r={3.5} className="gp-hover-dot" />
            </g>}
            {(isGp ? gpVisible.observations : isRandom ? randomVisible.observations : visible.observations) && trials.map((trial) => <circle key={trial.id} cx={sx(trial.x)} cy={sy(trial.y)} r={selected?.id === trial.id ? 7 : 4.5} className={`point ${isGp ? "gp-point" : isRandom ? "random-point" : step < 2 ? "unclassified-point" : goodIds.has(trial.id) ? "good-point" : "bad-point"}`} tabIndex={0} role="button" aria-label={`Trial ${trial.id}, x ${trial.x.toFixed(3)}, objective ${trial.y.toFixed(3)}${isTpe ? `, ${groupName(trial)}` : ""}`} onMouseEnter={() => { hover(null); select(trial); }} onFocus={() => { hover(null); select(trial); }} onClick={() => { hover(null); select(trial); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(trial); } }}><title>Trial {trial.id}: x = {trial.x.toFixed(3)}, f(x) = {trial.y.toFixed(3)}</title></circle>)}
          </g>
          <text x={(box.left + box.right) / 2} y={H - 6 * typeScale} textAnchor="middle" className="axis-title">Search parameter · x</text>
        </svg></div>
        {!overlays.suppressGuide && guide.active && <LabHintBubble textId={guide.textId} message={playGuides[guide.active].action} phase="action" placement="bottom" onDismiss={guide.dismiss} />}
        </div>

        <div className="plot-inspection" data-selected={selected !== null || hoverPrediction != null} aria-live={hoverPrediction ? "off" : "polite"}>
          {hoverX !== null && hoverPrediction
            ? `x = ${hoverX.toFixed(3)} · f(x) = ${objectiveDefinition.evaluate(hoverX).toFixed(3)} · μ ± 2σ = ${hoverPrediction.mean.toFixed(3)} ± ${(2 * hoverPrediction.std).toFixed(3)} · ${acquisitionName} = ${hoverPrediction.acquisition.toFixed(3)}`
            : selected ? `Trial ${selected.id} · x = ${selected.x.toFixed(3)} · f(x) = ${selected.y.toFixed(3)}${isTpe ? ` · ${groupName(selected)}` : ""}` : null}
        </div>
        {seekTarget !== null && <div className="gp-seek-status" role="status">Moving to trial {seekTarget} <button type="button" onClick={cancelSeek}>Cancel</button></div>}
        {seekError && <div className="gp-seek-status" role="status">Could not finish moving to the requested trial.</div>}
      </section>
      {isGp ? <GpSettingsPanel {...overlays.tune} key={active ? visit : "hidden"}
        experiment={{ page: "play-2d", preset: objectivePreset, sampler: "gp", gpSettings, compare }}
        seed={seed} onNewSeed={newSeed} trialLimit={trialLimit} onChange={editGp}
        resolvedLengthScale={gpModel?.resolvedLengthScale ?? gpSettings.lengthScale}
        status={<div className="proposal">
          <h3>{!gpProposal ? "Search complete" : gpProposal.method === "random" ? `Random start · ${step + 1} / ${gpSettings.startupTrials}` : `GP · trial ${step + 1}`}</h3>
          {gpProposal && <p><strong>Next x = {gpProposal.x.toFixed(3)}</strong>{nextPrediction && ` · μ = ${nextPrediction.mean.toFixed(3)} ± ${(2 * nextPrediction.std).toFixed(3)}`}</p>}
        </div>}>
        {objectivePicker}
      </GpSettingsPanel> : isRandom ? <RandomSettingsPanel {...overlays.tune} key={active ? visit : "hidden"} experiment={{ page: "play-2d", preset: objectivePreset, sampler: "random", compare }} seed={seed} onNewSeed={newSeed} status={<div className="proposal"><h3>{!randomProposal ? "Search complete" : `Random · trial ${step + 1}`}</h3>{randomProposal && <p><strong>Next x = {randomProposal.x.toFixed(3)}</strong></p>}</div>} note="Draws each trial uniformly from [−5, 5] without hyperparameters.">{objectivePicker}</RandomSettingsPanel> : <ModelSettingsPanel {...overlays.tune} guideTuneTarget={guide.active === "gamma" || guide.active === "bandwidth"} guideTuneDescribedBy={guide.textId} key={active ? visit : "hidden"}
        experiment={{ page: "play-2d", preset: objectivePreset, settings, compare }}
        defaultSettings={defaultSearch.settings} guide={guide.settingsGuide}
        onChange={(next) => {
          if (next.gamma !== gamma) guide.retire("gamma");
          if (next.bandwidth !== bandwidth) guide.retire("bandwidth");
          editTpe(next);
        }}
        seed={seed} onNewSeed={newSeed}
        trialLimit={trialLimit} widths={[{ label: "x", values: goodWidths }]} domainWidth={domainWidth}
        status={<>
          <div className="proposal">
            <h3>{!proposal ? "Search complete" : proposal.method === "random" ? `Random start · ${step + 1} / ${startupTrials}` : `TPE · trial ${step + 1}`}</h3>
            <Help label="trial selection">
              {!proposal ? `Search complete. All ${trialLimit} trials evaluated. Replay reruns the search from trial 0 with the current settings.` : proposal.method === "random"
                ? `Initial random exploration · ${step + 1} / ${startupTrials}. ${startupTrials === trialLimit ? "Every trial in this search is random." : `Uniform random draw until TPE starts at trial ${startupTrials + 1}.`}`
                : `TPE proposal · trial ${step + 1}. Drew ${candidates} candidate${candidates === 1 ? "" : "s"} from ℓ(x) and picked the largest ℓ(x)/g(x). ${showCandidateTicks ? "Gray ticks show candidates. " : ""}The dashed line marks the pick.`}
            </Help>
            {proposal && <p><strong>Next x = {proposal.x.toFixed(3)}</strong>{proposal.method === "tpe" && ` · log ℓ/g = ${Math.max(...proposal.candidates.map((candidate) => candidate.logRatio)).toFixed(3)}`}</p>}
          </div>
          <div className="stats"><span className="good-text"><strong>{model.good.length}</strong> good</span><span className="bad-text"><strong>{model.bad.length}</strong> bad</span></div>
        </>}>
        {objectivePicker}
      </ModelSettingsPanel>}
      <details className="performance-monitor" {...overlays.performance}>
        <PerformanceSummary bestValue={bestValue} sampler={sampler} compare={compare} trials={active ? trials : []} comparedTrials={comparedTrials} />
        <ProgressComparison trials={trials} proposals={isTpe ? proposals : undefined} randomOnly={activeStartupTrials !== undefined && activeStartupTrials >= trialLimit} seed={seed}
          objectivePreset={objectivePreset} compare={compare} onCompareChange={changeCompare} onFocusSampler={focusSampler} onSeek={controls.onMove} active={overlays.performanceOpen} comparedTrials={comparedTrials} currentSampler={sampler} currentLabel={isGp ? gpRunLabel(gpProposals, gpSettings.startupTrials >= trialLimit) : isRandom ? "Random" : undefined} />
      </details>
    </div>
  );
}
