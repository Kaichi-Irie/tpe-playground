import { alphaGestureHandlers } from "./alphaGesture";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useEffectEvent, useId, useMemo, useReducer, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode, type ToggleEvent } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { acquisitionPlot, completeInitialInputs, buildExplanation, exampleFor, explanationCandidateLimit, explanationDefaults, explanationGrid, fixedExample, kernelContribution, evaluateExplanation, splitAtThreshold, fractionForCount, type ExplanationExample, type ExplanationSettings } from "./explanation";
import { getObjective, type ObjectivePreset } from "./objectives";
import "./step-explanation.css";
import { samplingReducer } from "./labSampling";
import LabIntro from "./LabIntro";
import LabObjectivePicker from "./LabObjectivePicker";
import LabStepper from "./LabStepper";
import { splitTrials, type Trial } from "./oneParamTpe";
import { LabAudio } from "./labAudio";
import { computeSplitPreview, didSplitPreviewChange, type SplitPreview } from "./labSplitPreview";
import { createStrumState, startStrum, stepStrum, endStrum, type StrumDot, type StrumState } from "./labStrum";
import LabSoundControls from "./LabSoundControls";
import { densityPriorLabelOffset, labBottomInset, labLayout } from "./labLayout";
import { journeyStops, labStageNames, prerequisitesFor, stepperStops } from "./labStages";
import { labHashForStage } from "./shareSearch";
import { usePlotSize } from "./usePlotSize";
import { clearSeenHints, completedTaskGuides, guidePlacement, labHintIds, labHints, loadSeenHints, nextLabGuide, saveSeenHints, taskGuideIds, taskGuides, type LabHintId, type LabTaskGuideId } from "./labHints";
import LabHintBubble, { labHintElementId } from "./LabHintBubble";
import LabChooseChallenge from "./LabChooseChallenge";
import { createPredictionState, describeSettingDelta, getCandidateMetrics, resetPredictions, skipPrediction, startChoosePrediction, submitPrediction } from "./labPrediction";
import { Help } from "./Help";
import { HelpMath } from "./HelpMath";
import { createProgressState, reduceProgress } from "./labMissions";
import { LabNewBestBadge, LabProgressHud } from "./LabProgressHud";

export type LabEvent =
  | { type: "lessonStarted"; preset: ObjectivePreset }
  | { type: "lessonReset"; preset: ObjectivePreset }
  | { type: "stageEntered"; stage: number }
  | { type: "settingsChanged"; patch: Partial<ExplanationSettings> }
  | { type: "candidateSampled"; index: number; x: number }
  | { type: "candidatePredicted"; hit: boolean; streak: number }
  | { type: "trialEvaluated"; trial: Trial };

export interface LabGeometry {
  width: number;
  height: number;
  bottom: number;
  lane: number;
  minimumPlotHeight: number;
  laneTitleOffset: number;
  curveHeight: number;
}

function clientToPlot(svg: SVGSVGElement | null, clientX: number, clientY: number): { x: number; y: number } | null {
  const matrix = svg?.getScreenCTM();
  return matrix ? new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse()) : null;
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * clamp(t);
const ease = (t: number) => t * t * (3 - 2 * t);
const goodMath = String.raw`\htmlClass{journey-good}{\ell}`;
const badMath = String.raw`\htmlClass{journey-bad}{g}`;
const ratioMath = String.raw`\htmlClass{journey-ratio}{r}`;
const h = String.raw`\htmlClass{journey-accent}{h}`;
const compactLabQuery = "(max-width: 800px)";
const acquisitionFormula = String.raw`${ratioMath}(x)=\frac{${goodMath}(x)}{${badMath}(x)}`;
const inlineAcquisition = String.raw`${ratioMath}(x)=${goodMath}(x)/${badMath}(x)`;
const nextFormula = String.raw`x_{\mathrm{next}}=\underset{z_j}{\arg\max}\;${ratioMath}(z_j)`;
const normalKernel = String.raw`k_i(x;${h})=\mathcal N_{[-5,5]}(x\mid x_i,${h}^2)`;
const kernelScale = String.raw`\frac{1}{Z_i${h}\sqrt{2\pi}}`;
export const kernelFormula = String.raw`${normalKernel}=${kernelScale}\exp\!\left(-\frac{(x-x_i)^2}{2${h}^2}\right)`;
export const kernelFormulaCompact = String.raw`\begin{gathered}${normalKernel}\\=${kernelScale}\,e^{-(x-x_i)^2/(2${h}^2)}\end{gathered}`;

interface PlotBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function overlaps(a: PlotBounds, b: PlotBounds) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

export function JourneyMath({ tex, inline = false }: { tex: string; inline?: boolean }) {
  const html = useMemo(() => katex.renderToString(tex, {
    displayMode: !inline, throwOnError: true, strict: false,
    // Only authored class annotations are needed; no links or external resources.
    trust: (context) => context.command === "\\htmlClass",
  }), [tex, inline]);
  return <span className="journey-math" dangerouslySetInnerHTML={{ __html: html }} />;
}

function LabStageFormula({ stage, tex, fullTex, onToggle }: { stage: number; tex: string; fullTex?: string; onToggle: (event: ToggleEvent<HTMLElement>) => void }) {
  const popoverId = useId();
  if (!tex) return null;

  return <div className="journey-formula">
    <span className="lab-inline-formula"><JourneyMath tex={tex} inline /></span>
    <button type="button" className="lab-formula-trigger" data-expanded={Boolean(fullTex)}
      aria-label="Show full formula" popoverTarget={popoverId}>ƒx</button>
    <aside className="lab-formula-popover" id={popoverId} popover="auto" aria-label="Stage formula" onToggle={onToggle}>
      <div className="lab-formula-header">
        <strong>{labStageNames[stage]} formula</strong>
        <button type="button" aria-label="Close formula" popoverTarget={popoverId} popoverTargetAction="hide">×</button>
      </div>
      <JourneyMath tex={fullTex ?? tex} />
      {stage === 4 && <p>Zᵢ is the Gaussian mass on [−5, 5].</p>}
    </aside>
  </div>;
}

// Keep the canvas mounted. All geometry follows one reversible playhead.
function usePlayhead(target: number, replay: number, preview: boolean) {
  const [position, setPosition] = useState(target);
  const current = useRef(target);
  const frame = useRef<number | null>(null);
  const cancelFrame = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);
  useEffect(() => {
    const start = current.current;
    if (start === target) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      current.current = target;
      setPosition(target);
      return;
    }
    let started: number | undefined;
    const duration = preview ? 1400 : target < start ? 650 : target === 4 ? 1200 : target === 5 ? 3000 : target === 6 ? 1200 : target === 8 ? 2600 : 1150;
    const tick = (now: number) => {
      started ??= now;
      const elapsed = clamp((now - started) / duration);
      current.current = mix(start, target, (target === 1 && start === 0) || target === 4 || target === 5 || target === 6 ? elapsed : ease(elapsed));
      setPosition(current.current);
      frame.current = elapsed < 1 ? requestAnimationFrame(tick) : null;
    };
    frame.current = requestAnimationFrame(tick);
    return cancelFrame;
  }, [target, replay, preview, cancelFrame]);
  const jump = useCallback((value: number) => {
    cancelFrame();
    current.current = value;
    setPosition(value);
  }, [cancelFrame]);
  return { position, jump };
}

function LabInfo({ id, disabled, children }: { id: LabHintId; disabled: boolean; children?: ReactNode }) {
  const { label, meaning } = labHints[id];
  return <Help className="journey-info" label={label} disabled={disabled}>{meaning}{children}</Help>;
}

export function LabTutorialButton({ onReplay }: { onReplay: () => void }) {
  return <button type="button" className="algorithm-trigger lab-hints-trigger" onClick={onReplay} aria-label="Replay the Lab tutorial" title="Replay the Lab tutorial">
    <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path d="M6 12.5h4M6.5 14.5h3M5.2 10.2A4.5 4.5 0 1 1 10.8 10.2c-.5.4-.8 1-.8 1.6V12H6v-.2c0-.6-.3-1.2-.8-1.6Z" /></svg><span>Tutorial</span>
  </button>;
}

export function Range({ name, symbol, value, min, max, step, onChange, audio, hinted, hint, infoDisabled }: {
  name: string; symbol: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; audio?: LabAudio;
  hinted?: boolean; hint: LabHintId; infoDisabled: boolean;
}) {
  const inputId = useId();
  return <div className={`journey-range ${symbol === "γ" ? "journey-gamma-control" : symbol === "h" ? "journey-h-control" : ""}`}>
    <span><label htmlFor={inputId}><span className="lab-range-name">{name}</span> <i>{symbol}</i></label><LabInfo id={hint} disabled={infoDisabled} /></span>
    <input {...(audio ? alphaGestureHandlers(audio) : {})} id={inputId} data-guide-target={hinted || undefined} aria-describedby={hinted ? labHintElementId : undefined} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    <output htmlFor={inputId}>{Number(value.toFixed(2))}</output></div>;
}

export default function StepExplanation({
  example = fixedExample, algorithmContainer, visible = true, initialStage, stageNavigation,
}: {
  example?: ExplanationExample;
  algorithmContainer?: HTMLElement | null;
  visible?: boolean;
  initialStage?: number | null;
  stageNavigation?: number;
}) {
  const requestedStage = stepperStops.find((stop) => stop === initialStage);
  const [startingStage] = useState(requestedStage ?? 0);
  const startingPrerequisites = prerequisitesFor(startingStage);
  const [preset, setPreset] = useState(example.objectivePreset);
  const presetExample = useMemo(() => preset === example.objectivePreset ? example : exampleFor(preset), [example, preset]);
  const [audio] = useState(() => new LabAudio());
  // The Lab stays mounted on other tabs; release the audio thread until it is shown again.
  useEffect(() => {
    if (visible) audio.resume();
    else audio.suspend();
  }, [visible, audio]);
  useEffect(() => {
    const stop = () => audio.stop();
    document.addEventListener("visibilitychange", stop);
    window.addEventListener("hashchange", stop);
    return () => {
      document.removeEventListener("visibilitychange", stop);
      window.removeEventListener("hashchange", stop);
      audio.dispose();
    };
  }, [audio]);
  const sectionRef = useRef<HTMLElement>(null);
  const soundPromptRef = useRef<HTMLDivElement>(null);
  const [soundState, setSoundState] = useState<"off" | "pending" | "on" | "error">("off");
  const [soundPromptDismissed, setSoundPromptDismissed] = useState(false);
  const [intro, setIntro] = useState(startingStage === 0);
  useEffect(() => {
    if (!intro) sectionRef.current?.focus({ preventScroll: true });
  }, [intro]);
  const [stage, setStage] = useState(startingStage);
  const [prediction, setPrediction] = useState(createPredictionState);
  const [predictionBatchKey, setPredictionBatchKey] = useState<string | null>(null);
  const [sensitivity, setSensitivity] = useState<{ message: string } | null>(null);
  useEffect(() => {
    if (!sensitivity) return;
    const timer = window.setTimeout(() => setSensitivity(null), 3500);
    return () => window.clearTimeout(timer);
  }, [sensitivity]);
  const [chosen, setChosen] = useState<number[]>([]);
  const [autoShown, setAutoShown] = useState(0);
  const [inputX, setInputX] = useState(0);
  const [initialComplete, setInitialComplete] = useState(startingPrerequisites.completeInitial);
  const [splitConfirmed, setSplitConfirmed] = useState(startingPrerequisites.confirmSplit);
  const [splitPreview, setSplitPreview] = useState<SplitPreview | null>(null);
  const splitPreviewRef = useRef<SplitPreview | null>(null);
  const strumRef = useRef<StrumState>(createStrumState());
  const [strummedDot, setStrummedDot] = useState<{ id: number; key: number } | null>(null);
  const [placed, setPlaced] = useState<number[]>([]);
  const [allKernels, setAllKernels] = useState(startingPrerequisites.revealAllKernels);
  // Preserve the sampled prefix when M temporarily hides some candidates.
  const [drawn, dispatchSampling] = useReducer(samplingReducer, startingPrerequisites.revealAllCandidates ? explanationDefaults.candidates : 0);
  useEffect(() => {
    if (intro || stage !== 4 || placed.length < 3 || allKernels) return;
    const timer = window.setTimeout(() => { preserveLessonFocus(); setAllKernels(true); setFocused(null); }, 1000);
    return () => window.clearTimeout(timer);
  }, [intro, stage, placed.length, allKernels]);
  useEffect(() => {
    if (intro || chosen.length !== 3 || initialComplete) return;
    const timer = window.setTimeout(() => {
      setAutoShown((count) => count + 1);
      setFocused(null);
      if (autoShown === 6) { preserveLessonFocus(); setInitialComplete(true); }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [intro, chosen.length, initialComplete, autoShown]);
  const [replay, setReplay] = useState(0);
  const lastStageRequest = useRef({ requestedStage, stageNavigation });
  const followStageLink = useEffectEvent((targetStage: number) => jumpToStage(targetStage, false));
  useEffect(() => {
    if (!visible || typeof window === "undefined") return;
    const previous = lastStageRequest.current;
    lastStageRequest.current = { requestedStage, stageNavigation };
    if ((requestedStage !== previous.requestedStage || stageNavigation !== previous.stageNavigation)
      && requestedStage !== undefined) {
      followStageLink(requestedStage);
      if (intro || requestedStage !== stage) return;
    }
    const hash = labHashForStage(intro ? 0 : stage);
    if (window.location.hash !== hash) window.history.replaceState(null, "", hash);
  }, [visible, requestedStage, stageNavigation, intro, stage]);
  // Coach hints: point at a control, then explain it once the learner uses it.
  const [seenHints, setSeenHints] = useState<ReadonlySet<LabHintId>>(() => new Set());
  const [usedHints, setUsedHints] = useState<ReadonlySet<LabHintId>>(() => new Set());
  const shownHints = useRef(new Set<LabHintId>());
  const [doneTasks, setDoneTasks] = useState<ReadonlySet<LabTaskGuideId>>(() => new Set());
  const [announcedGuide, setAnnouncedGuide] = useState("");
  const [algorithmOpen, setAlgorithmOpen] = useState(false);
  useEffect(() => { if (!visible) setAlgorithmOpen(false); }, [visible]);
  const [formulaOpen, setFormulaOpen] = useState(false);
  useEffect(() => {
    sectionRef.current?.querySelector<HTMLElement>(".lab-formula-popover:popover-open")?.hidePopover?.();
    setFormulaOpen(false);
  }, [visible, stage]);
  useEffect(() => { setSeenHints(loadSeenHints()); }, []);
  const { position: p, jump } = usePlayhead(stage, replay, intro);
  const [history, setHistory] = useState(() => [...presetExample.trials]);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [progress, setProgress] = useState(() => createProgressState(history));
  const { round: rounds, bestY: currentBestY } = progress;
  const emitLabEvent = useCallback((event: LabEvent, context?: Parameters<typeof reduceProgress>[2]) => {
    setProgress((current) => reduceProgress(current, event, context));
  }, []);
  const playedNewBest = useRef<number | null>(null);
  const [settings, setSettings] = useState(explanationDefaults);
  const batchKey = `${historyVersion}:${rounds}:${preset}:${settings.seed}:${settings.candidates}:${settings.gamma}:${settings.bandwidth}:${settings.priorWeight}:${settings.weights}`;
  if (stage === 7 && predictionBatchKey !== batchKey) {
    setPredictionBatchKey(batchKey);
    setPrediction(startChoosePrediction);
  }
  const acquisitionRevealed = stage === 0 || stage === 8
    || (stage >= 6 && predictionBatchKey === batchKey && prediction.phase === "revealed");
  const [focused, setFocused] = useState<number | null>(null);
  const [inspected, setInspected] = useState<number | null>(null);
  const canvas = usePlotSize();
  const { width: W, height: H, bottom, lane, minimumPlotHeight, laneTitleOffset, curveHeight: laneCurveHeight }: LabGeometry = labLayout(
    canvas.width, canvas.height, labBottomInset(p, canvas.typeScale), { fitWidth: true, typeScale: canvas.typeScale },
  );
  const left = 40, right = W - 32;
  const scoring = clamp((p - 5) / 0.25) * (1 - clamp(p - 7));
  const project = clamp(p - 2) * (1 - clamp((p - 7) / 0.45));
  const goodBase = mix(bottom, lane * 2, scoring);
  const badBase = mix(mix(bottom, H * 0.40, project), lane, scoring);
  const sampleBase = bottom;
  const screenScale = Math.max(1, W / canvas.width);
  // Text-coupled geometry (label offsets, pills) follows the fluid chart type size.
  const ui = screenScale * canvas.typeScale;
  const kernelPicking = !intro && stage === 4;
  const sx = (x: number) => left + (x + 5) / 10 * (right - left);
  const sy = (y: number) => bottom - y / 8 * (bottom - 35);
  const animating = Math.abs(p - stage) > 0.001;
  const splitTarget = !intro && ((stage === 1 && initialComplete) || stage === 2);
  const strummable = !intro && !animating && (stage === 4 || stage === 5);
  useEffect(() => {
    if (!splitTarget || animating) clearSplitPreview();
  }, [splitTarget, animating]);
  useEffect(() => {
    strumRef.current = createStrumState();
    setStrummedDot(null);
  }, [stage, strummable]);
  const lessonExample = useMemo(() => ({ ...presetExample, trials: history }), [presetExample, history]);
  const data = useMemo(() => buildExplanation(lessonExample, settings), [lessonExample, settings]);
  const metrics = useMemo(() => getCandidateMetrics(data), [data]);
  const goodIds = new Set(data.partition.good.map((t) => t.trialId));
  const strumDots: StrumDot[] = strummable ? history.map((trial) => ({
    id: trial.id, x: sx(trial.x), y: goodIds.has(trial.id) ? goodBase : badBase,
  })) : [];
  const previewY = splitPreview === null ? 0 : sy(splitPreview.threshold);
  const previewLabel = splitPreview === null ? "" : `Good ${splitPreview.goodCount} · Bad ${splitPreview.badCount}`;
  const previewPillWidth = (16 + 6.5 * previewLabel.length) * ui;
  const previewPillY = Math.max(48, Math.min(bottom - 18, previewY));
  const nextTrial = useMemo(() => evaluateExplanation(lessonExample, settings), [lessonExample, settings]);
  const visibleDrawn = Math.min(drawn, settings.candidates);
  const activeIndex = inspected !== null && inspected < data.candidates.length ? inspected : acquisitionRevealed ? data.selectedIndex : null;
  const active = activeIndex === null ? null : data.candidates[activeIndex];
  const densityVisibility = clamp((p - 3) * 8) * (1 - clamp((p - 7) / 0.4));
  const weighting = clamp((p - 4) / 0.35);
  const stacking = ease(clamp((p - 4.3) / 0.25));
  const sumVisibility = clamp((p - 4.55) / 0.1);
  const priorAddition = ease(clamp((p - 4.65) / 0.35));
  const stackLift = stacking * (1 - sumVisibility);
  const scoreVisibility = clamp(p - 6);
  const evaluation = clamp(p - 7);
  const revealNewBest = !intro && stage === 8 && evaluation > 0.85 && currentBestY - nextTrial.y > 1e-6;
  useEffect(() => {
    if (!visible || !revealNewBest || playedNewBest.current === nextTrial.id) return;
    playedNewBest.current = nextTrial.id;
    audio.play("newBest");
  }, [audio, nextTrial.id, revealNewBest, visible]);
  const densityMax = Math.max(0.001, ...data.goodDensity, ...data.badDensity);
  const kernelMax = useMemo(() => Math.max(...[...data.group.good.kernels, ...data.group.bad.kernels].map((kernel) =>
    kernelContribution({ ...kernel, mixtureWeight: 1 }, kernel.center.x),
  )), [data]);
  const densityScale = mix(H * 0.25, laneCurveHeight, scoring) / mix(kernelMax, densityMax, weighting);
  const ratioPlot = acquisitionPlot(data.logRatios, data.candidates.map((candidate) => candidate.score));
  const ratios = ratioPlot.curve;
  const ratioScale = laneCurveHeight;
  const orderedCandidates = data.candidates.map((candidate, index) => ({ candidate, index }));
  if (stage === 8 || (stage === 7 && acquisitionRevealed)) {
    orderedCandidates.sort((a, b) => Number(a.index === data.selectedIndex) - Number(b.index === data.selectedIndex));
  }
  // The first three queries have separate input, evaluation, and placement beats.
  const observationProgress = (index: number) => !intro && !initialComplete ? Number(index < chosen.length + autoShown) : index < 3
    ? clamp((p - index * 0.24) / 0.24)
    : clamp((p - 0.72 - (index - 3) / Math.max(1, history.length - 3) * 0.20) / 0.08);
  const queryingIndex = intro && stage === 1 && p < 0.72 ? Math.min(2, Math.floor(p / 0.24)) : -1;
  const querying = history[queryingIndex];
  const shownObservation = querying ?? (stage === 1 ? history.find((trial) => trial.id === focused) : undefined);
  const queryProgress = querying ? observationProgress(queryingIndex) : 0;
  const objectiveValues = useMemo(() => explanationGrid.map((x) => getObjective(preset).evaluate(x)), [preset]);
  const truthVisibility = (intro ? Number(p >= 1) : Number(initialComplete)) * (1 - project);
  const kernelProgress = (id: number) => {
    if (!intro && stage === 4) return allKernels || placed.includes(id) ? 1 : 0;
    const index = history.findIndex((trial) => trial.id === id);
    return index < 3 ? clamp((p - 3 - index * 0.22) / 0.22)
      : clamp((p - 3.66 - (index - 3) / Math.max(1, history.length - 3) * 0.22) / 0.12);
  };
  const growingKernel = p > 3 && p < 3.66 ? history[Math.min(2, Math.floor((p - 3) / 0.22))]?.id : null;
  const components = useMemo(() => (["good", "bad"] as const).map((kind) => data.group[kind].kernels.map((kernel) => ({
    kernel, values: explanationGrid.map((x) => kernelContribution(kernel, x)),
    unweighted: explanationGrid.map((x) => kernelContribution({ ...kernel, mixtureWeight: 1 }, x)),
  }))), [data]);
  const path = (values: readonly number[], base: number, scale: number, center = 0, spread = 1) => values.map((v, i) => `${i ? "L" : "M"}${sx(mix(center, explanationGrid[i], spread)).toFixed(2)},${(base - v * scale).toFixed(2)}`).join(" ");
  // List every option so the learner can compare them without switching.
  const weightMath = String.raw`\begin{array}{ll}\text{Uniform}&w_i\propto 1\\[2pt]\text{Recency}&w_i\propto r_i\\[2pt]\text{Improvement}&w_i\propto\max(0,\,y^*-y_i)\end{array}`;
  const messages = [
    "Minimize y = f(x)",
    rounds > 0 ? "New trial added · split again" : initialComplete ? "Tap the grid to split" : "Pick 3 points on x",
    "Split Good & Bad",
    "Model Good & Bad",
    "Place a kernel per point",
    "Sum kernels into densities",
    "Roll the dice",
    "Predict the winner",
    "Evaluate & add trial",
  ];
  const densityExpansion = (indices: string) => {
    const sum = String.raw`\sum_{${indices}}`;
    if (p < 4.3) return String.raw`${sum}\htmlClass{journey-formula-active}{w_i} k_i(x)`;
    if (p < 4.65) return String.raw`\htmlClass{journey-formula-active}{${sum}w_i k_i(x)}`;
    return String.raw`${sum}w_i k_i(x)+\htmlClass{journey-prior}{w_0p_0(x)}`;
  };
  const fullFormula = stage === 0 ? String.raw`\begin{gathered}\min_x y,\quad y=f(x)\\[4pt]f:\text{ black box}\end{gathered}`
    : stage === 4 ? kernelFormulaCompact
    : stage === 5 ? String.raw`\begin{aligned}p(x\mid\mathcal D_{\mathrm{Bad}})&\approx ${badMath}(x)=${densityExpansion(String.raw`i\in\mathrm{Bad}`)}\\[6pt]p(x\mid\mathcal D_{\mathrm{Good}})&\approx ${goodMath}(x)=${densityExpansion(String.raw`i\in\mathrm{Good}`)}\end{aligned}`
    : stage === 7 ? String.raw`\begin{gathered}${acquisitionFormula}\\[6pt]${nextFormula}\end{gathered}`
    : undefined;
  const formulas = [
    String.raw`\min_x y,\quad y=f(x)`,
    querying ? String.raw`x_{${querying.id}}=${querying.x.toFixed(1)},\qquad y_{${querying.id}}=f(x_{${querying.id}})${queryProgress > 0.65 ? `=${querying.y.toFixed(1)}` : ""}` : rounds > 0 ? String.raw`\mathcal D\leftarrow\mathcal D\cup\{(x_{\mathrm{next}},y_{\mathrm{next}})\}` : String.raw`y_i=f(x_i),\quad i=1,\ldots,${!intro && !initialComplete ? chosen.length + autoShown : history.length}`,
    String.raw`\htmlClass{journey-good}{\mathrm{Good}:\ y_i\leq y^*}\quad\htmlClass{journey-bad}{\mathrm{Bad}:\ y_i>y^*}`,
    "",
    normalKernel,
    String.raw`${goodMath}(x),\,${badMath}(x)=${densityExpansion(String.raw`i\in\mathrm{group}`)}`,
    String.raw`z_1,\ldots,z_M\sim ${goodMath}(x)`,
    String.raw`${inlineAcquisition},\quad x_{\mathrm{next}}=\arg\max_{z_j}\,${ratioMath}(z_j)`,
    p < 7.95 || !acquisitionRevealed ? String.raw`y_{\mathrm{next}}=f(x_{\mathrm{next}})` : String.raw`(x_{\mathrm{next}},y_{\mathrm{next}})=(${nextTrial.x.toFixed(1)},${nextTrial.y.toFixed(1)})`,
  ];

  const taskPending = !intro && ((stage === 1 && !initialComplete) || (stage === 4 && !allKernels) || (stage === 6 && drawn < settings.candidates));
  const showSoundPrompt = !intro && stage === 1 && rounds === 0 && !soundPromptDismissed;
  const guideContext = useMemo(() => ({
    stage, taskPending, initialComplete, splitConfirmed, chosenCount: chosen.length, placedCount: placed.length,
    drawnCount: visibleDrawn, candidateCount: settings.candidates,
    paused: !visible || intro,
  }), [stage, taskPending, initialComplete, splitConfirmed, chosen.length, placed.length, visibleDrawn, settings.candidates, visible, intro]);
  const eligibleGuide = nextLabGuide(guideContext, seenHints, doneTasks);
  const guide = animating || showSoundPrompt || algorithmOpen || formulaOpen ? null : eligibleGuide;
  const activeHint = guide?.kind === "control" ? guide.id : null;
  const activeTask = guide?.kind === "task" ? guide.id : null;
  const hint = activeHint ? labHints[activeHint] : null;
  const hintPhase = activeHint && usedHints.has(activeHint) ? "meaning" : "action";
  const guideMessage = activeTask === "sample" && visibleDrawn > 0
    ? "Select the die to roll again, or choose Roll rest."
    : activeTask ? taskGuides[activeTask].action : hint?.[hintPhase];
  const infoDisabled = false;
  const guideAnnouncement = activeTask ? taskGuides[activeTask].announcement
    : hint ? hintPhase === "meaning" ? hint.meaning : `Hint available for ${hint.label}.` : "";
  const actionHint = hintPhase === "action" ? activeHint : null;
  const guideRegion = activeTask ? activeTask === "sample" ? "task" : "plot" : activeHint ? "control" : undefined;
  const placement = guideRegion && guidePlacement(guideRegion);
  const guidedTrial = activeTask === "kernels" ? history.find((trial) => !placed.includes(trial.id))?.id : undefined;

  const hasEligibleGuide = eligibleGuide !== null;
  useEffect(() => {
    if (!hasEligibleGuide) setAnnouncedGuide("");
    else if (guideAnnouncement) setAnnouncedGuide(guideAnnouncement);
  }, [guideAnnouncement, hasEligibleGuide]);

  useEffect(() => {
    if (!actionHint || !window.matchMedia(compactLabQuery).matches) return;
    const target = sectionRef.current?.querySelector("[data-guide-target]");
    // On short screens, bring the full control into view without interrupting keyboard focus.
    if (target && target.getBoundingClientRect().bottom + 8 > window.innerHeight) {
      target.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }, [actionHint]);

  function markHintsSeen(ids: Iterable<LabHintId>) {
    const next = new Set([...seenHints, ...ids]);
    if (next.size === seenHints.size) return;
    saveSeenHints(next);
    setSeenHints(next);
  }
  const finishTasks = useCallback((ids: Iterable<LabTaskGuideId>) => {
    setDoneTasks((current) => {
      const next = new Set([...current, ...ids]);
      return next.size === current.size ? current : next;
    });
  }, []);
  function skipTutorial() {
    preserveGuideFocus();
    markHintsSeen(labHintIds);
    finishTasks(taskGuideIds);
  }
  useEffect(() => {
    finishTasks(completedTaskGuides(guideContext));
  }, [finishTasks, guideContext]);

  function dismissGuide(keyboard: boolean) {
    if (!guide) return;
    const section = sectionRef.current;
    // The dismiss button unmounts; keep keyboard focus on the control it described.
    const target = section?.querySelector<HTMLElement | SVGElement>("[data-guide-target]");
    // A pointer dismissal should leave all observation dots equally visible.
    const restoreTarget = keyboard || activeTask !== "kernels";
    (restoreTarget ? target ?? section : section)?.focus({ preventScroll: true });
    if (guide.kind === "control") markHintsSeen([guide.id]);
    else finishTasks([guide.id]);
  }
  function noteControlUsed(id: LabHintId) {
    if (activeHint === id && !usedHints.has(id)) setUsedHints((current) => new Set([...current, id]));
  }
  function resetHints() {
    clearSeenHints();
    setSeenHints(new Set());
    setUsedHints(new Set());
    shownHints.current.clear();
    setDoneTasks(new Set());
  }
  // Retire the previous stage's hints before recording any hint at the new stage.
  useEffect(() => {
    markHintsSeen(shownHints.current);
    shownHints.current.clear();
  }, [stage]);
  useEffect(() => {
    if (activeHint) shownHints.current.add(activeHint);
  }, [activeHint, seenHints, stage]);
  function pickAt(clientX: number, clientY: number) {
    const point = clientToPlot(canvas.ref.current, clientX, clientY);
    if (!point) return;
    if (point.x >= left && point.x <= right && point.y >= 30 && point.y <= bottom + 20) {
      chooseInput((point.x - left) / (right - left) * 10 - 5);
    }
  }
  function splitAt(clientX: number, clientY: number) {
    if (animating) return;
    const point = clientToPlot(canvas.ref.current, clientX, clientY);
    if (!point) return;
    if (point.x < left || point.x > right || point.y < 35 || point.y > bottom) return;
    applySplit((bottom - point.y) / (bottom - 35) * 8);
  }
  function confirmSplit(goodCount = data.partition.good.length) {
    clearSplitPreview();
    setSplitConfirmed(true);
    preserveGuideFocus();
    setFocused(null);
    setSoundPromptDismissed(true);
    enterStage(2);
    audio.play("split", goodCount);
  }
  function applySplit(value: number) {
    const { gamma } = splitAtThreshold(history, value);
    setSettings((current) => ({ ...current, gamma }));
    emitLabEvent({ type: "settingsChanged", patch: { gamma } });
    // The tap target persists in Split, so keyboard focus stays on the grid.
    confirmSplit(splitTrials(history, gamma).good.length);
  }
  function inspectSplitPoint(clientX: number, clientY: number) {
    const point = clientToPlot(canvas.ref.current, clientX, clientY);
    if (!point) return;
    const distance = (trial: typeof history[number]) => Math.hypot(point.x - sx(trial.x), point.y - sy(trial.y));
    const nearest = history.reduce((best, trial) => distance(trial) < distance(best) ? trial : best);
    setFocused(distance(nearest) <= 14 * screenScale ? nearest.id : null);
    return point;
  }
  function clearSplitPreview() {
    splitPreviewRef.current = null;
    setSplitPreview(null);
  }
  function previewSplitPoint(event: PointerEvent<SVGGElement>) {
    const point = inspectSplitPoint(event.clientX, event.clientY);
    if (!point || animating || (event.pointerType === "touch" && event.buttons === 0)) return;
    if (point.x < left || point.x > right || point.y < 35 || point.y > bottom) {
      clearSplitPreview();
      return;
    }
    const next = computeSplitPreview(history, (bottom - point.y) / (bottom - 35) * 8);
    const previous = splitPreviewRef.current;
    const changed = didSplitPreviewChange(previous, next);
    if (next && changed) {
      audio.play("splitHover", previous ? next.goodCount - previous.goodCount : 0);
    }
    if (!changed && next?.threshold === previous?.threshold && next?.badCount === previous?.badCount) return;
    splitPreviewRef.current = next;
    setSplitPreview(next);
  }
  function chooseInput(x: number) {
    if (intro || stage !== 1 || initialComplete || chosen.length >= 3) return;
    const value = Math.round(Math.max(-5, Math.min(5, x)) * 10) / 10;
    if (chosen.includes(value)) return;
    const inputs = [...chosen, value];
    if (inputs.length === 3) preserveGuideFocus();
    setChosen(inputs); setInputX(value);
    const trials = completeInitialInputs(inputs, preset);
    setHistory(trials);
    setHistoryVersion((version) => version + 1);
    setPredictionBatchKey(null);
    setProgress((current) => ({ ...createProgressState(trials), completedMissions: current.completedMissions }));
    setFocused(inputs.length);
  }
  function strumAt(event: PointerEvent<SVGElement>) {
    if (!strummable || strumRef.current.pointerId !== event.pointerId) return;
    const point = clientToPlot(canvas.ref.current, event.clientX, event.clientY);
    if (!point) return;
    const { state, triggeredId } = stepStrum(strumRef.current, event.pointerId, point, strumDots, 24 * screenScale);
    strumRef.current = state;
    if (triggeredId === null) return;
    placeKernel(triggeredId);
    setStrummedDot((current) => ({ id: triggeredId, key: (current?.key ?? 0) + 1 }));
  }
  function beginKernelStrum(event: PointerEvent<SVGGElement>) {
    if (!strummable || event.button !== 0 || strumRef.current.pointerId !== null) return;
    event.preventDefault();
    strumRef.current = startStrum(strumRef.current, event.pointerId);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    strumAt(event);
  }
  function finishKernelStrum(event: PointerEvent<SVGSVGElement>) {
    strumRef.current = endStrum(strumRef.current, event.pointerId);
  }
  function placeKernel(id: number) {
    setFocused(id);
    if (intro || animating || (stage !== 4 && stage !== 5)) return;
    audio.play("kernel", history.find((trial) => trial.id === id)?.x);
    if (stage === 4 && !allKernels && !placed.includes(id)) {
      if (placed.length === 2) preserveGuideFocus();
      setPlaced((current) => current.includes(id) ? current : [...current, id]);
    }
  }
  function enterStage(nextStage: number) {
    if (nextStage === stage) return;
    setSensitivity(null);
    setStage(nextStage);
    emitLabEvent({ type: "stageEntered", stage: nextStage });
  }
  function jumpToStage(targetStage: number, animate = true) {
    if (targetStage === stage) {
      if (!animate || animating) jump(stage);
      return;
    }
    const prerequisites = prerequisitesFor(targetStage);
    if (prerequisites.completeInitial) setInitialComplete(true);
    if (prerequisites.confirmSplit) setSplitConfirmed(true);
    if (prerequisites.revealAllKernels) setAllKernels(true);
    if (prerequisites.revealAllCandidates) dispatchSampling({ type: "rollRest", limit: settings.candidates });
    preserveLessonFocus();
    setFocused(null);
    setInspected(null);
    setIntro(false);
    const targetIndex = journeyStops.findIndex((stop) => stop === targetStage);
    const currentIndex = journeyStops.findIndex((stop) => stop === stage);
    if (!animate) jump(targetStage);
    else if (Math.abs(targetIndex - currentIndex) > 1) jump(journeyStops[targetIndex - 1]);
    enterStage(targetStage);
  }
  function startLab() {
    sectionRef.current?.focus({ preventScroll: true });
    emitLabEvent({ type: "lessonStarted", preset }, { trials: presetExample.trials });
    setIntro(false); enterStage(1); jump(1);
    setHistory([...presetExample.trials]);
    setHistoryVersion((version) => version + 1);
    setPredictionBatchKey(null);
    setSensitivity(null);
    setChosen([]); setAutoShown(0); setInitialComplete(true); setPlaced([]); setAllKernels(false); dispatchSampling({ type: "reset" });
    setFocused(null); setInspected(null);
  }
  function dismissSoundPrompt() {
    if (soundPromptRef.current?.contains(document.activeElement)) {
      sectionRef.current?.focus({ preventScroll: true });
    }
    setSoundPromptDismissed(true);
  }
  async function toggleSound() {
    if (soundState === "pending") return;
    if (soundState === "on") {
      audio.disable();
      setSoundState("off");
      return;
    }
    setSoundState("pending");
    const enabled = await audio.enable();
    if (enabled) dismissSoundPrompt();
    setSoundState(enabled ? "on" : "error");
  }
  function change(patch: Partial<ExplanationSettings>) {
    if (intro || controlDisabled) return;
    const nextSettings = { ...settings, ...patch };
    setSettings((current) => ({ ...current, ...patch }));
    if (patch.seed === undefined) {
      const includeWinner = stage >= 6 && acquisitionRevealed && nextSettings.candidates === settings.candidates;
      const next = patch.gamma !== undefined || includeWinner ? buildExplanation(lessonExample, nextSettings) : data;
      const winner = next.candidates[next.selectedIndex];
      const delta = describeSettingDelta({
        goodCount: data.partition.good.length,
        totalCount: history.length,
        candidateCount: settings.candidates,
        winner: includeWinner ? metrics[data.selectedIndex] : undefined,
      }, {
        goodCount: next.partition.good.length,
        totalCount: history.length,
        candidateCount: nextSettings.candidates,
        winner: includeWinner ? { x: winner.params.x, ratio: Math.exp(winner.score) } : undefined,
      });
      let message = delta;
      if (patch.bandwidth !== undefined && patch.bandwidth !== settings.bandwidth) {
        message = `Bandwidth h = ${patch.bandwidth.toFixed(2)}`;
      }
      if (patch.priorWeight !== undefined && patch.priorWeight !== settings.priorWeight) {
        message = `Prior α = ${patch.priorWeight.toFixed(2)}`;
      }
      if (patch.weights !== undefined && patch.weights !== settings.weights) {
        const labels = { uniform: "Uniform", recency: "Recency", ei: "Improvement" };
        message = `Weighting · ${labels[patch.weights]}`;
      }
      if (message) setSensitivity({ message });
    } else {
      setSensitivity(null);
    }
    if (patch.bandwidth !== undefined && patch.bandwidth !== settings.bandwidth && (allKernels || placed.length > 0)) audio.play("bandwidth", patch.bandwidth);
    if (patch.gamma !== undefined && patch.gamma !== settings.gamma) audio.adjustSplit(splitTrials(history, patch.gamma).good.length, splitTrials(history, settings.gamma).good.length);
    if (patch.priorWeight !== undefined && patch.priorWeight !== settings.priorWeight) audio.play("alpha", patch.priorWeight);
    setInspected(null);
    if (patch.seed !== undefined) dispatchSampling({ type: "reset", revealed: stage === 7 ? settings.candidates : 0 });
    else if (patch.candidates !== undefined) dispatchSampling({ type: "resize", limit: patch.candidates, reveal: stage === 7 });
    let winnerShifted = false;
    if (patch.priorWeight !== undefined && patch.priorWeight !== settings.priorWeight) {
      const changed = buildExplanation(lessonExample, { ...settings, priorWeight: patch.priorWeight });
      const winningX = changed.candidates[changed.selectedIndex].params.x;
      winnerShifted = Math.abs(winningX - data.candidates[data.selectedIndex].params.x) >= 0.05;
    }
    emitLabEvent({ type: "settingsChanged", patch }, { winnerShifted });
  }
  function activateCandidate(index: number) {
    if (animating) return;
    setInspected(index);
    if (stage !== 7 || acquisitionRevealed) return;
    const next = submitPrediction(prediction, index, data.selectedIndex);
    const hit = index === data.selectedIndex;
    if (hit && canvas.ref.current?.contains(document.activeElement)) preserveLessonFocus();
    setPrediction(next);
    audio.play(hit ? "predictHit" : "predictMiss");
    emitLabEvent({ type: "candidatePredicted", hit, streak: next.streak });
  }
  function revealAcquisition() {
    preserveLessonFocus();
    if (animating) jump(stage);
    setPrediction(skipPrediction);
  }
  function roll(rest = false) {
    if (animating || visibleDrawn >= settings.candidates) return;
    const action = { type: rest ? "rollRest" : "roll", limit: settings.candidates } as const;
    const next = samplingReducer(drawn, action);
    if (next === settings.candidates) preserveLessonFocus();
    dispatchSampling(action);
    audio.play("sample");
    setInspected(next - 1);
    for (let index = visibleDrawn; index < next; index++) {
      emitLabEvent({ type: "candidateSampled", index, x: data.candidates[index].params.x });
    }
  }
  function preserveGuideFocus() {
    if (sectionRef.current?.querySelector(".lab-guide")?.contains(document.activeElement)) preserveLessonFocus();
  }
  function preserveLessonFocus(includeNavigation = false) {
    const section = sectionRef.current;
    if (section?.contains(document.activeElement)
      && (includeNavigation || !section.querySelector(".journey-navigation")?.contains(document.activeElement))) {
      section.focus({ preventScroll: true });
    }
  }
  function move(direction: number) {
    if (intro) return;
    if (animating && direction > 0) { jump(stage); return; }
    if (stage === 7 && !acquisitionRevealed && direction > 0) { revealAcquisition(); return; }
    if (stage === 1 && initialComplete && direction > 0) return;
    if (rounds === 0 && (animating || (direction > 0 && taskPending))) return;
    if (stage === 6 && direction > 0) finishTasks(["sample"]);
    if (rounds > 0 && direction > 0) {
      if (stage === 4) setAllKernels(true);
      if (stage === 6) dispatchSampling({ type: "resize", limit: settings.candidates, reveal: true });
      if (stage === 1 && !initialComplete) {
        setHistory(completeInitialInputs(chosen, preset));
        setInitialComplete(true);
      }
    }
    preserveLessonFocus();
    setInspected(null);
    if (stage === 8 && direction === 1) {
      skipTutorial();
      setHistory((current) => [...current, nextTrial]);
      setHistoryVersion((version) => version + 1);
      emitLabEvent({ type: "trialEvaluated", trial: nextTrial });
      setSplitConfirmed(false);
      dispatchSampling({ type: "reset" }); setPlaced([]); setAllKernels(false);
      jump(1); enterStage(1);
    } else {
      const stop = journeyStops.findIndex((entry) => entry === stage);
      enterStage(journeyStops[Math.max(0, Math.min(journeyStops.length - 1, stop + direction))]);
    }
  }
  function replayStep() {
    if (intro || stage === 0 || animating || (taskPending && stage !== 4)) return;
    preserveLessonFocus();
    setFocused(null); setInspected(null);
    if (stage === 4) { setPlaced([]); setAllKernels(false); }
    jump(journeyStops[journeyStops.findIndex((entry) => entry === stage) - 1]); setReplay((value) => value + 1);
  }
  function selectPreset(nextPreset: ObjectivePreset) {
    if (nextPreset === preset) return;
    audio.stop();
    const nextExample = nextPreset === example.objectivePreset ? example : exampleFor(nextPreset);
    setPreset(nextPreset);
    setHistory([...nextExample.trials]);
    setHistoryVersion((version) => version + 1);
    setPredictionBatchKey(null);
    setSensitivity(null);
    setChosen([]);
    setAutoShown(0);
    setInputX(0);
    setPlaced([]);
    setAllKernels(false);
    setFocused(null);
    setInspected(null);
    dispatchSampling({ type: "reset" });
    setSplitConfirmed(false);
    setInitialComplete(true);
    playedNewBest.current = null;
    if (!intro) {
      jump(1);
      enterStage(1);
    }
    emitLabEvent({ type: "lessonReset", preset: nextPreset }, { trials: nextExample.trials });
  }
  function restart() {
    audio.stop();
    preserveLessonFocus(true);
    resetHints();
    setPrediction(resetPredictions());
    setPredictionBatchKey(null);
    setSensitivity(null);
    setSplitConfirmed(false);
    setIntro(true); setChosen([]); setAutoShown(0); setInitialComplete(false); setPlaced([]); setAllKernels(false); dispatchSampling({ type: "reset" });
    setPreset(example.objectivePreset);
    setHistory([...example.trials]); setHistoryVersion((version) => version + 1); setSettings(explanationDefaults);
    playedNewBest.current = null;
    emitLabEvent({ type: "lessonReset", preset: example.objectivePreset }, { trials: example.trials, resetReason: "restart" });
    setFocused(null); setInspected(null); jump(0); enterStage(0); setReplay((v) => v + 1);
  }
  const pointStyle = (x: number, y: number, color: string, opacity = 1): CSSProperties => ({
    transform: `translate(${x}px, ${y}px)`, color, opacity,
    transition: "color 350ms ease, opacity 200ms ease",
  });
  const controlDisabled = animating || stage === 8;

  const observations = history.map((trial, i) => {
    const good = goodIds.has(trial.id);
    const base = good ? goodBase : badBase;
    const observed = observationProgress(i);
    const x = sx(trial.x);
    let y = sy(trial.y);
    if (p < 1) y = mix(bottom, y, ease(clamp((observed - 0.15) / 0.5)));
    y = mix(y, base, project);
    const kernel = data.group[good ? "good" : "bad"].kernels.find((k) => k.source.kind === "observation" && k.source.trialId === trial.id)!;
    const radius = mix(5.5, 3.5 + Math.sqrt(kernel.mixtureWeight) * 9, clamp(p - 4) * (1 - evaluation));
    const visibleRadius = kernelPicking ? Math.max(radius, 9 * screenScale) : radius;
    return { trial, good, base, observed, x, y, visibleRadius };
  });
  const visibleObservations = observations.filter(({ observed }) => observed > 0);
  // Use projected SVG positions and screen-scaled text bounds, including across density lanes.
  const occupied: PlotBounds[] = visibleObservations.map(({ x, y, visibleRadius }) => ({
    left: x - visibleRadius, right: x + visibleRadius, top: y - visibleRadius, bottom: y + visibleRadius,
  }));
  const observationLabels = new Map(visibleObservations.map(({ trial, x, y, visibleRadius }) => {
    const width = (7 * String(trial.id).length + 4) * ui;
    const gap = Math.max(10 * ui, visibleRadius + 4 * ui);
    const above = Math.max(9 * ui, visibleRadius + 3 * ui);
    const below = visibleRadius + 12 * ui;
    const positions = [
      [gap, -above], [-gap, -above], [gap, below], [-gap, below],
      [gap, -above - 14 * ui], [-gap, -above - 14 * ui],
      [gap, below + 14 * ui], [-gap, below + 14 * ui],
    ].map(([dx, dy]) => ({
      dx, dy, left: x + dx - (dx < 0 ? width : 0), right: x + dx + (dx > 0 ? width : 0),
      top: y + dy - 11 * ui, bottom: y + dy + 3 * ui,
    }));
    const inPlot = positions.filter((label) => label.left >= 0 && label.right <= W && label.top >= 0 && label.bottom <= H);
    const label = inPlot.find((position) => !occupied.some((bounds) => overlaps(position, bounds))) ?? inPlot[0] ?? positions[0];
    occupied.push(label);
    return [trial.id, label];
  }));

  function renderObservation({ trial, good, base, observed, x, y, visibleRadius }: typeof observations[number]) {
    const color = p < 1 ? "var(--acquisition)" : `color-mix(in srgb, var(--${good ? "good" : "bad"}) ${clamp(p - 1) * 100}%, var(--neutral-point))`;
    const label = observationLabels.get(trial.id);
    const guided = guidedTrial === trial.id;
    return <g key={trial.id} data-observation={trial.id} aria-hidden={observed === 0} style={{ ...pointStyle(x, y - base, color, observed === 0 ? 0 : !guided && focused !== null && focused !== trial.id ? 0.3 : 1), pointerEvents: observed === 0 ? "none" : undefined }}>
      <g className="journey-observation-control" data-strummable={strummable || undefined}
        data-guide-target={guided || undefined} aria-describedby={guided ? labHintElementId : undefined}
        tabIndex={observed === 0 ? -1 : 0} role="button" aria-label={`Observation at x ${trial.x.toFixed(1)}${p >= 1 ? `, f(x) ${trial.y.toFixed(1)}` : ""}`}
        onMouseEnter={() => setFocused(trial.id)} onMouseLeave={() => setFocused(null)} onFocus={() => setFocused(trial.id)} onBlur={() => setFocused(null)}
        onPointerDown={strummable ? beginKernelStrum : undefined}
        onClick={(event) => { if (animating) return; if (!strummable || event.detail === 0) placeKernel(trial.id); }}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); placeKernel(trial.id); } }}>
        {(kernelPicking || strummable) && <circle className="journey-observation-hit" r={22 * screenScale} />}
        <circle r={visibleRadius} className="journey-observation" />
        <title>{p < 1 ? `x = ${trial.x.toFixed(1)}` : `x = ${trial.x.toFixed(1)}, f(x) = ${trial.y.toFixed(1)}`}</title>
      </g>
      {strummable && strummedDot?.id === trial.id && <circle key={strummedDot.key} className="journey-strum-ripple"
        r={visibleRadius} pointerEvents="none" aria-hidden="true" />}
      {label && <text className="journey-point-index" x={label.dx} y={label.dy} textAnchor={label.dx < 0 ? "end" : undefined}>{trial.id}</text>}
      {guided && <circle className="journey-guide-ring" r={visibleRadius + 6 * screenScale} aria-hidden="true" />}
      {((p < 1 && observed > 0 && observed < 1) || (stage === 1 && focused === trial.id)) && <g className="journey-query-result">
        <line x1="0" x2="0" y1="0" y2={bottom - y} />
        {observed > 0.65 && <>
          <line x1="0" x2={(left - x) * clamp((observed - 0.65) / 0.25)} y1="0" y2="0" />
          <text x={left - x + 8} y="-12">{`y${String(trial.id).split("").map((digit) => "₀₁₂₃₄₅₆₇₈₉"[Number(digit)]).join("")} = ${trial.y.toFixed(1)}`}</text>
        </>}
      </g>}
    </g>;
  }

  return <>{intro && <LabIntro trials={presetExample.trials} nextX={nextTrial.x} objectivePreset={preset}
    onObjectiveChange={selectPreset} onExplore={startLab} />}
  <section hidden={intro} ref={sectionRef} data-stage={stage} data-guide-region={guideRegion} data-hint={actionHint ?? undefined}
    className={`journey${!intro && stage === 1 && !initialComplete ? " journey-picking" : ""}`}
    aria-label="Interactive TPE walkthrough" tabIndex={0} onKeyDown={(event) => {
    if (event.key === " " && animating && !event.defaultPrevented && event.target === event.currentTarget) {
      event.preventDefault();
      jump(stage);
      return;
    }
    if (event.target instanceof Element && event.target.closest("select, [popover]")) return;
    if (event.key === "Escape" && guide && !event.defaultPrevented
      && !event.currentTarget.querySelector(".lab-stage-bar :popover-open")) {
      event.preventDefault();
      dismissGuide(true);
      return;
    }
    if (event.target instanceof HTMLInputElement) return;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") { event.preventDefault(); move(event.key === "ArrowRight" ? 1 : -1); }
  }}>
    <span className="sr-only" role="status">{visible ? announcedGuide : ""}</span>
    {!intro && <div className="lab-stage-bar">
      <LabObjectivePicker value={preset} onChange={selectPreset} />
      <div className="journey-heading">
        <p className="journey-message">{messages[stage]}</p>
        <LabStageFormula stage={stage} tex={formulas[stage]} fullTex={fullFormula}
          onToggle={(event) => setFormulaOpen(event.currentTarget.matches(":popover-open"))} />
      </div>
      <LabProgressHud progress={progress} />
    </div>}
    {algorithmContainer ? createPortal(<><div className="header-algorithm">
      <button className="algorithm-trigger" popoverTarget="lab-algorithm" aria-label="TPE Algorithm" title="TPE Algorithm"><svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path d="M5 3L1 8l4 5M11 3l4 5-4 5" /></svg><span>Algorithm</span></button>
      <aside id="lab-algorithm" className="algorithm-popover" popover="auto" aria-label="TPE Algorithm" onToggle={(event) => setAlgorithmOpen(event.currentTarget.matches(":popover-open"))}>
        <div className="algorithm-popover-heading"><strong>TPE Algorithm</strong><button popoverTarget="lab-algorithm" popoverTargetAction="hide" aria-label="Close TPE Algorithm">×</button></div>
      <ol id="journey-algorithm-steps">{[
        "D ← observe initial inputs",
        "repeat:",
        "  Good, Bad ← split(D, γ)",
        "  l, g ← KDE(Good, Bad)",
        "  z₁, …, zₘ ∼ l",
        "  x_next ← argmax r(zⱼ), r = l/g",
        "  D ← D ∪ {(x_next, f(x_next))}",
      ].map((line, index) => <li key={line} aria-current={index === (stage <= 1 ? 0 : stage === 2 ? 2 : stage <= 5 ? 3 : stage === 6 ? 4 : stage === 7 ? 5 : 6) ? "step" : undefined}>{line}</li>)}</ol>
      </aside>
    </div><LabTutorialButton onReplay={resetHints} /><LabSoundControls enabled={soundState === "on"} pending={soundState === "pending"}
      error={soundState === "error" && !showSoundPrompt} onToggle={() => void toggleSound()} /></>, algorithmContainer) : null}
    <div className="journey-plot" style={{ "--lab-min-plot-height": `${minimumPlotHeight}px` } as CSSProperties}>
    {showSoundPrompt && <div className="lab-sound-prompt" ref={soundPromptRef}>
      <p>Hear sound effects as you interact.</p>
      <div className="lab-sound-prompt-actions">
        <button type="button" className="journey-action lab-enable-sound" aria-disabled={soundState === "pending"} onClick={() => void toggleSound()}>
          {soundState === "pending" ? "Turning sound on…" : "Turn sound on"}
        </button>
        <button type="button" className="journey-action" aria-disabled={soundState === "pending"} onClick={() => {
          if (soundState === "pending") return;
          setSoundState("off");
          dismissSoundPrompt();
        }}>Continue muted</button>
      </div>
      {soundState === "error" && <p className="lab-sound-prompt-error" role="alert">Sound unavailable. Try again.</p>}
    </div>}
    <svg ref={canvas.ref} onPointerMove={(event) => {
      strumAt(event);
      if (intro || stage !== 1 || initialComplete) return;
      const point = clientToPlot(event.currentTarget, event.clientX, event.clientY);
      if (!point) return;
      setInputX(Math.round(Math.max(-5, Math.min(5, (point.x - left) / (right - left) * 10 - 5)) * 10) / 10);
    }} onPointerUp={finishKernelStrum} onPointerCancel={finishKernelStrum} onLostPointerCapture={finishKernelStrum}
      onPointerLeave={finishKernelStrum} onClickCapture={(event) => {
      if (!animating) return;
      event.preventDefault();
      event.stopPropagation();
      jump(stage);
    }} onClick={(event) => {
      if (event.defaultPrevented || (event.target as Element).closest("[role=button], button, a, input, select, textarea")) return;
      if (stage !== 1 || intro || initialComplete) return;
      pickAt(event.clientX, event.clientY);
    }} className="journey-canvas" data-choose-revealed={stage === 7 && acquisitionRevealed || undefined} style={{ "--chart-zoom": screenScale } as CSSProperties} viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`${labStageNames[stage]}: ${stage === 0 ? 0 : !intro && !initialComplete ? chosen.length + autoShown : stage === 8 && !animating ? history.length + 1 : history.length} observations`}>
      <defs><clipPath id="journey-density-clip"><rect x={left} y="0" width={right - left} height={H + 20} /></clipPath></defs>
      <g className="journey-grid" opacity={(1 - project) * 0.3} aria-hidden="true">
        {[-4,-3,-2,-1,0,1,2,3,4].map((x) => <line key={x} x1={sx(x)} x2={sx(x)} y1="35" y2={bottom} />)}
        {[1,2,3,4,5,6,7,8].map((y) => <line key={y} x1={left} x2={right} y1={sy(y)} y2={sy(y)} />)}
      </g>
      {!intro && stage === 1 && !initialComplete && <g className="journey-pick-axis" role="button" tabIndex={0}
        data-guide-target={activeTask === "observe" || undefined} aria-describedby={activeTask === "observe" ? labHintElementId : undefined} aria-label={`Pick x = ${inputX.toFixed(1)}. Use left and right arrows to choose, then Enter.`} onClick={(event) => { event.stopPropagation(); pickAt(event.clientX, event.clientY); }} onKeyDown={(event) => {
        if (["ArrowLeft", "ArrowRight", "Enter", " "].includes(event.key)) {
          event.preventDefault(); event.stopPropagation();
          if (event.key === "Enter" || event.key === " ") chooseInput(inputX);
          else setInputX((value) => Math.round(Math.max(-5, Math.min(5, value + (event.key === "ArrowRight" ? 0.1 : -0.1))) * 10) / 10);
        }
      }}>
        <rect x={left} y={bottom - 13} width={right - left} height="26" rx="13" />
        <line x1={left} x2={right} y1={bottom} y2={bottom} />
        <circle cx={sx(inputX)} cy={bottom} r="9" />
        <text x={Math.min(right - 32, Math.max(left + 32, sx(inputX)))} y={bottom - 22} textAnchor="middle">x = {inputX.toFixed(1)}</text>
      </g>}
      <g className="journey-axis">
        <g opacity={1 - project} aria-hidden={project === 1}>
          <line x1={left} x2={left} y1="30" y2={bottom} />
          {[0,1,2,3,4,5,6,7,8].map((y) => <g key={y}><line x1={left - 4} x2={left} y1={sy(y)} y2={sy(y)} /><text x={left - 10} y={sy(y) + 4} textAnchor="end">{y}</text></g>)}
          <text className="journey-axis-title" x={left} y={Math.max(24, 20 * ui)}>y</text>
        </g>
      </g>
      <g opacity={truthVisibility} aria-hidden={truthVisibility === 0}>
        <path className="journey-truth" d={objectiveValues.map((value, index) => `${index ? "L" : "M"}${sx(explanationGrid[index])},${sy(value)}`).join(" ")} />
        {stage <= 1 && truthVisibility > 0 && <text className="journey-truth-label" x={right} y="24" textAnchor="end">True y = f(x) · shown for illustration</text>}
      </g>
      <g opacity={clamp(p - 1) * (1 - project) * (1 - evaluation)} aria-hidden={p < 2 || project === 1 || evaluation === 1}>
        <rect x={left} y={sy(data.partition.threshold)} width={right - left} height={Math.max(0, bottom - sy(data.partition.threshold))} fill="var(--good)" opacity="0.06" />
        <rect x={left} y="30" width={right - left} height={Math.max(0, sy(data.partition.threshold) - 30)} fill="var(--bad)" opacity="0.06" />
        <line x1={left} x2={mix(left, right, p - 1)} y1={sy(data.partition.threshold)} y2={sy(data.partition.threshold)} className="journey-threshold" />
        <text className="journey-threshold-label" x={left + 8 * ui} y={sy(data.partition.threshold) - 12 * ui}>y = y*</text>
        <text x={right - 10 * ui} y={sy(data.partition.threshold) - 12 * ui} textAnchor="end" className="journey-group-bad">Bad</text>
        <text x={right - 10 * ui} y={sy(data.partition.threshold) + 28 * ui} textAnchor="end" className="journey-group-good">Good</text>
      </g>
      {/* A lane owns the translation of its axis, densities, and observations.
          Geometry inside the lane uses a zero baseline and no second motion clock. */}
      {(["good", "bad"] as const).map((kind, row) => {
          const laneBase = row === 0 ? goodBase : badBase;
          const base = 0;
          const kernelLabels: PlotBounds[] = [];
          const values = row === 0 ? data.goodDensity : data.badDensity;
          const prior = components[row].find((component) => component.kernel.source.kind === "prior");
          const priorValues = prior?.values ?? explanationGrid.map(() => 0);
          const observedSum = values.map((value, index) => value - priorValues[index]);
          const combined = observedSum.map((value, index) => value + priorValues[index] * priorAddition);
          const sum = path(combined, base, densityScale);
          const observedReverse = explanationGrid.map((x, index) => `${sx(x)},${base - observedSum[index] * densityScale}`).reverse().join(" L");
          return <g key={kind} data-density-lane={kind} transform={`translate(0, ${laneBase})`}>
            <g className="journey-axis" opacity={(kind === "good" ? project : 1) * (1 - evaluation)} aria-hidden={evaluation === 1 || (kind === "good" && project === 0)}>
              <line data-lane-axis={kind} x1={left} x2={right} y1="0" y2="0" />
              {(kind === "bad" && (stage <= 2 || stage === 8) ? [-5,-4,-3,-2,-1,0,1,2,3,4,5] : [-5,0,5]).map((x) => <g key={x}>
                <line x1={sx(x)} x2={sx(x)} y1="0" y2="4" />
                <text x={sx(x)} y="23" textAnchor="middle">{x}</text>
              </g>)}
              {kind === "bad" && <text className="journey-axis-title" x={W - 4 * screenScale} y={-8 * ui} textAnchor="end">x</text>}
              <text x={left} y={mix(-H * 0.29, (kind === "good" ? lane + laneTitleOffset : laneTitleOffset) - laneBase, scoring)} className={`journey-${kind}`} opacity={project}>{p < 4.5 ? (kind === "good" ? "Good" : "Bad") : kind === "good" ? "ℓ(x)" : "g(x)"}</text>
            </g>
            <g className={`journey-${kind}`} opacity={densityVisibility} aria-hidden={stage < 4 || stage === 8}>
            {components[row].map(({ kernel, values, unweighted }, i) => {
              if (kernel.source.kind !== "observation") return null;
              const id = kernel.source.trialId;
              const lower = explanationGrid.map((_, index) => components[row].slice(0, i).reduce((total, component) => total + (component.kernel.source.kind === "prior" ? 0 : component.values[index]), 0) * stackLift);
              const upper = values.map((value, index) => lower[index] + mix(unweighted[index], value, weighting));
              const growth = kernelProgress(id);
              if (growth === 0) return null;
              const curve = path(upper, base, densityScale * growth, kernel.center.x, growth);
              const lowerCurve = explanationGrid.map((x, index) => `${sx(x).toFixed(2)},${(base - lower[index] * densityScale * growth).toFixed(2)}`).reverse().join(" L");
              const peak = kernelContribution({ ...kernel, mixtureWeight: mix(1, kernel.mixtureWeight, weighting) }, kernel.center.x);
              const indexLabel = String(id).split("").map((digit) => "₀₁₂₃₄₅₆₇₈₉"[Number(digit)]).join("");
              const labelOpacity = stage <= 5 ? growth * (1 - stacking) : 0;
              const peakX = sx(kernel.center.x);
              const peakY = base - peak * densityScale * growth;
              let labelX = peakX;
              let labelY = Math.max(18 * ui - laneBase, peakY - 10 * ui);
              if (labelOpacity > 0) {
                // Keep labels close to their peaks, lifting only when two labels overlap.
                const halfWidth = (weighting > 0 ? 16 + 6 * indexLabel.length : 7 + 3 * indexLabel.length) * ui;
                const boundsAt = (x: number, y: number) => ({
                  left: x - halfWidth, right: x + halfWidth, top: y - 12 * ui, bottom: y + 2 * ui,
                });
                labelX = Math.max(halfWidth, Math.min(W - halfWidth, peakX));
                let bounds = boundsAt(labelX, labelY);
                while (kernelLabels.some((label) => overlaps(label, bounds))) {
                  const raisedY = labelY - 14 * ui;
                  if (raisedY < 18 * ui - laneBase) {
                    const nearbyX = [labelX - 2 * halfWidth, labelX + 2 * halfWidth].find((x) =>
                      x >= halfWidth && x <= W - halfWidth && !kernelLabels.some((label) => overlaps(label, boundsAt(x, labelY))),
                    );
                    if (nearbyX !== undefined) {
                      labelX = nearbyX;
                      bounds = boundsAt(labelX, labelY);
                    }
                    break;
                  }
                  labelY = raisedY;
                  bounds = boundsAt(labelX, labelY);
                }
                kernelLabels.push(bounds);
              }
              return <g key={i} className={stage === 4 ? "journey-kernel-reveal" : undefined}>
                <path d={`${curve} L${lowerCurve} Z`} fill="currentColor" opacity={stackLift * 0.18} />
                {(stage === 4 || stage === 5) && <path className="journey-kernel-hit" d={`${curve} L${lowerCurve} Z`}
                  role="button" tabIndex={0} aria-label={`Play kernel for observation ${id}`}
                  style={{ strokeWidth: 20 * screenScale }}
                  onMouseEnter={() => setFocused(id)} onMouseLeave={() => setFocused(null)}
                  onFocus={() => setFocused(id)} onBlur={() => setFocused(null)}
                  onClick={(event) => { event.stopPropagation(); placeKernel(id); }}
                  onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); placeKernel(id); } }} />}
                <path className="kernel" d={curve}
                  style={{ opacity: focused === null ? mix(0.8, 0.55, sumVisibility) : focused === id ? 1 : 0.08, strokeWidth: focused === id ? 3 : 1.5 }} />
                <line className="journey-kernel-link" x1={peakX} x2={peakX} y1={base} y2={peakY} opacity={(1 - stackLift) * (focused === null || focused === id ? 0.5 : 0.08)} />
                {stage === 4 && id === (focused ?? growingKernel ?? history[0]?.id) && <g className="journey-bandwidth" opacity={growth}>
                  <line x1={sx(kernel.center.x)} x2={sx(Math.min(5, kernel.center.x + settings.bandwidth))} y1={base - 8 * screenScale} y2={base - 8 * screenScale} />
                  <path d={`M${sx(kernel.center.x)},${base - 11 * screenScale}v${6 * screenScale} M${sx(Math.min(5, kernel.center.x + settings.bandwidth))},${base - 11 * screenScale}v${6 * screenScale}`} />
                  <text x={(sx(kernel.center.x) + sx(Math.min(5, kernel.center.x + settings.bandwidth))) / 2} y={base - 16 * ui} textAnchor="middle">h</text>
                </g>}
                <text className="journey-kernel-label" x={labelX} y={labelY} textAnchor="middle" opacity={labelOpacity}>
                  {weighting > 0 ? `w${indexLabel} ` : ""}k{indexLabel}
                </text>
              </g>;
            })}
            <path d={`${sum} L${right},${base} L${left},${base} Z`} className="density-fill" opacity={sumVisibility * 0.1} />
            <path d={sum} className="density-line" opacity={sumVisibility} />
            {stage === 5 && <g className="journey-prior-addition" opacity={priorAddition}>
              <path d={`${sum} L${observedReverse} Z`} className="journey-prior-band" />
              <path d={path(observedSum, base, densityScale)} className="journey-before-prior" />
              <path d={path(priorValues, base, densityScale)} className="journey-prior-curve" />
              <text x={right - 8} y={base + densityPriorLabelOffset * ui} textAnchor="end">+ w₀ p₀(x)</text>
            </g>}
            {stage === 7 && active && <g className="journey-inspection-probe" opacity={scoreVisibility}>
              <line x1={sx(active.params.x)} x2={sx(active.params.x)} y1={base} y2={base - Math.exp(row === 0 ? active.logL : active.logG) * densityScale} className="journey-probe" />
              <circle cx={sx(active.params.x)} cy={base - Math.exp(row === 0 ? active.logL : active.logG) * densityScale} r="4" fill="currentColor" />
            </g>}
            </g>
            {observations.map((observation) => observation.good === (kind === "good") ? renderObservation(observation) : null)}
          </g>;
        })}
      <g className="journey-score-axis" opacity={clamp((p - 5) / 0.25)} aria-hidden={stage < 6}>
        <line x1={left} x2={right} y1={sampleBase} y2={sampleBase} />
        <g opacity={1 - evaluation}>
        {acquisitionRevealed && <path data-ratio-curve="true" d={path(ratios, sampleBase, ratioScale * scoreVisibility)} opacity={scoreVisibility} />}
        {(stage === 6 || acquisitionRevealed) && <text className="journey-acquisition-title" x={left} y={stage === 6 ? sampleBase - 40 : lane * 2 + laneTitleOffset}>{stage === 6 ? `Candidates zⱼ · M = ${settings.candidates}` : ratioPlot.logarithmic ? "Acquisition · log(1 + ℓ/g)" : "Acquisition r(x)"}</text>}
        </g>
        {[-5,-4,-3,-2,-1,0,1,2,3,4,5].map((x) => <g key={x}><line x1={sx(x)} x2={sx(x)} y1={sampleBase} y2={sampleBase + 6} /><text x={sx(x)} y={sampleBase + 23} textAnchor="middle">{x}</text></g>)}
        <text x={W - 4 * screenScale} y={sampleBase - 8 * ui} textAnchor="end">x</text>
      </g>
      <g aria-hidden={stage < 6 || stage === 8} style={{ pointerEvents: stage === 6 || stage === 7 ? "auto" : "none" }}>
        {orderedCandidates.map(({ candidate, index: i }) => {
          const isWinner = acquisitionRevealed && i === data.selectedIndex;
          const sampled = !intro ? Number(i < drawn) * clamp((p - 5) * 4) : i < 3 ? clamp((p - 5.25 - i * 0.18) / 0.18) : clamp((p - 5.79 - (i - 3) / Math.max(1, data.candidates.length - 3) * 0.12) / 0.09);
          const ratio = ratioPlot.candidates[i];
          let x = sx(candidate.params.x);
          let y = sampleBase;
          if (acquisitionRevealed) y -= ratio * ratioScale * scoreVisibility;
          if (evaluation > 0 && isWinner) {
            const startY = bottom - ratio * ratioScale;
            if (evaluation < 0.2) y = mix(startY, bottom, ease(evaluation / 0.2));
            else y = mix(bottom, sy(nextTrial.y), ease(clamp((evaluation - 0.35) / 0.5)));
          }
          const opacity = sampled * (isWinner ? 1 : (1 - clamp(evaluation / 0.25)));
          if (!intro && i >= drawn) return null;
          return <g key={`${settings.seed}-${i}`} data-candidate={i} style={{
            ...pointStyle(x, y, "var(--acquisition)", opacity),
            "--lab-choose-rise": stage === 7 && acquisitionRevealed ? `${sampleBase - y}px` : undefined,
          } as CSSProperties}>
            {stage === 6 && ((sampled > 0 && sampled < 1) || inspected === i || (!intro && i === visibleDrawn - 1)) && <g className="journey-draw-source">
              <circle cx="0" cy={goodBase - Math.exp(candidate.logL) * densityScale - y} r="7" />
              <line x1="0" x2="0" y1={sampleBase - y} y2={goodBase - Math.exp(candidate.logL) * densityScale - y} />
              <text x="10" y={goodBase - Math.exp(candidate.logL) * densityScale - y - 12}>z<tspan dy="0.27em" fontSize="73%">{i + 1}</tspan></text>
            </g>}
            {stage === 7 && !acquisitionRevealed && inspected === i && <text className="journey-candidate-label" x="0" y="-14" textAnchor="middle">z<tspan dy="0.27em" fontSize="73%">{i + 1}</tspan></text>}
            {isWinner && p >= 7 && <g className="journey-winner-halo" aria-hidden="true"><circle r="13" /><path d="M0,-24 L-5,-32 L5,-32 Z" /></g>}
            {isWinner && revealNewBest && <circle className="lab-new-best-ring" r="17" aria-hidden="true" />}
            <circle style={{ "--draw-offset": `${goodBase - Math.exp(candidate.logL) * densityScale - sampleBase}px` } as CSSProperties}
              className={`journey-candidate ${!intro && stage === 6 ? "journey-roll-in" : ""} ${isWinner && p >= 7 ? "winner" : ""}`}
              r={isWinner && p >= 7 ? 8 : 5} tabIndex={(stage === 6 || stage === 7) && !animating ? 0 : -1} role="button"
              aria-label={`Candidate z${i + 1} at x ${candidate.params.x.toFixed(1)}${acquisitionRevealed && stage >= 7 ? `, acquisition ${Math.exp(candidate.score).toPrecision(4)}${isWinner ? ", selected" : ""}` : ""}`}
              onClick={() => activateCandidate(i)} onFocus={() => setInspected(i)} onMouseEnter={() => setInspected(i)}
              onMouseLeave={(event) => { if (document.activeElement !== event.currentTarget) setInspected(null); }}
              onBlur={() => setInspected(null)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  if (!event.repeat) activateCandidate(i);
                }
              }} />
          </g>;
        })}
      </g>
      {acquisitionRevealed && p >= 7 && <g className="journey-next-input">
        <line x1={sx(nextTrial.x)} x2={sx(nextTrial.x)} y1={bottom} y2={stage === 8 ? sy(nextTrial.y) : bottom - ratioPlot.candidates[data.selectedIndex] * ratioScale} opacity={stage === 8 ? clamp((evaluation - 0.65) / 0.35) : 0.5} />
        {stage === 8 && evaluation > 0.85 && <g opacity={clamp((evaluation - 0.85) / 0.15)}>
          <line x1={sx(nextTrial.x)} x2={mix(sx(nextTrial.x), left, (evaluation - 0.85) / 0.15)} y1={sy(nextTrial.y)} y2={sy(nextTrial.y)} />
          <g className="journey-next-label journey-y-next-label" transform={`translate(${left + 8 * ui}, ${Math.max(40 * ui, sy(nextTrial.y))}) scale(${ui})`}>
            <text x="0" y="-14">y<tspan baselineShift="sub" fontSize="58%">next</tspan> = {nextTrial.y.toFixed(1)}</text>
          </g>
        </g>}
        <circle cx={sx(nextTrial.x)} cy={bottom} r="5" />
        <g className="journey-next-label" transform={`translate(${Math.max(left + 80 * ui, Math.min(right - 80 * ui, sx(nextTrial.x)))}, ${bottom}) scale(${ui})`}>
          <text x="0" y="38" textAnchor="middle">x<tspan baselineShift="sub" fontSize="58%">next</tspan> = {nextTrial.x.toFixed(1)}</text>
        </g>
      </g>}
      {shownObservation && <g className="journey-next-input">
        <circle cx={sx(shownObservation.x)} cy={bottom} r="4" />
        <text x={Math.max(50 * ui, Math.min(W - 50 * ui, sx(shownObservation.x)))} y={bottom + 27 * ui} textAnchor="middle">x<tspan baselineShift="sub" fontSize="65%">{shownObservation.id}</tspan> = {shownObservation.x.toFixed(1)}</text>
      </g>}
      {splitTarget && splitPreview && !animating && <g pointerEvents="none" aria-hidden="true">
        <line className="journey-split-preview-line" x1={left} x2={right} y1={previewY} y2={previewY} pointerEvents="none" />
        <g className="journey-split-preview-pill" transform={`translate(${right - 4 * ui}, ${previewPillY})`}>
          <rect x={-previewPillWidth} y={-10 * ui} width={previewPillWidth} height={20 * ui} rx={10 * ui} />
          <text x={-previewPillWidth / 2} y={3.5 * ui} textAnchor="middle">{previewLabel}</text>
        </g>
      </g>}
      {splitTarget && <g className="journey-split-target" role="button" tabIndex={0}
        data-guide-target={activeTask === "split" || undefined} aria-describedby={activeTask === "split" ? labHintElementId : undefined}
        aria-label="Split the observations here. Use up and down arrows to adjust the split, then Enter."
        onPointerDown={(event) => {
          event.preventDefault();
          if (event.pointerType === "touch") previewSplitPoint(event);
        }}
        onPointerMove={previewSplitPoint}
        onPointerLeave={() => { setFocused(null); clearSplitPreview(); }}
        onPointerCancel={() => { setFocused(null); clearSplitPreview(); }}
        onClick={(event) => {
          if (animating) return;
          if (event.detail === 0) confirmSplit();
          else splitAt(event.clientX, event.clientY);
        }}
        onKeyDown={(event) => {
          if (!["ArrowUp", "ArrowDown", "Enter", " "].includes(event.key)) return;
          event.preventDefault(); event.stopPropagation();
          if (animating) {
            if (event.key === " ") jump(stage);
            return;
          }
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            const count = Math.max(1, Math.min(history.length - 1, data.partition.good.length + (event.key === "ArrowUp" ? 1 : -1)));
            change({ gamma: fractionForCount(count, history.length) });
            setFocused(null);
          } else confirmSplit();
        }}>
        <rect x={left} y="35" width={right - left} height={bottom - 35} fill="transparent" />
        <circle className="journey-split-focus" cx={left + 14 * screenScale} cy={sy(data.partition.threshold)} r={10 * screenScale} aria-hidden="true" />
        {activeTask === "split" && <circle className="journey-guide-ring" cx={sx(0)} cy={sy(data.partition.threshold)} r={16 * screenScale} aria-hidden="true" />}
      </g>}
    </svg>
    {revealNewBest && <LabNewBestBadge improvement={currentBestY - nextTrial.y} />}
    {!intro && sensitivity && <span className="lab-choose-delta" role="status">{sensitivity.message}</span>}
    {!intro && (stage === 6 || stage === 7) && <LabChooseChallenge stage={stage} prediction={prediction}
      winner={metrics[data.selectedIndex]} guess={undefined} inspected={inspected === null ? undefined : metrics[inspected]}
      onReveal={revealAcquisition} placement="plot" showTelemetryHint={visibleDrawn > 0} />}
    </div>
    {/* lab-slot: coach-dock */}
    <div className="journey-coach-dock">
      {guideMessage && placement && <LabHintBubble message={guideMessage} phase={hintPhase} placement={placement} onDismiss={dismissGuide} onSkipAll={skipTutorial} />}
    </div>
    <div className="lab-control-deck" data-kernels-pending={stage === 4 && !allKernels || undefined}>
      {stage === 1 && !initialComplete && <strong className="lab-task-status" role="status">
        {chosen.length === 3 ? `Adding 7 spread-out inputs · ${autoShown} / 7` : `Pick 3 points on x · ${chosen.length} / 3`}
      </strong>}
      {stage === 4 && !allKernels && <strong className="lab-task-status" role="status">
        {placed.length >= 3 ? "Adding the remaining kernels…" : `Tap 3 dots · ${placed.length}/3`}
      </strong>}
      {stage === 6 && <div className="lab-roll-controls">
        <button className={visibleDrawn === 0 ? "journey-action journey-primary journey-first-roll" : "journey-die"}
          disabled={animating || visibleDrawn >= settings.candidates} onClick={() => roll()}
          data-guide-target={activeTask === "sample" || undefined} aria-describedby={activeTask === "sample" ? labHintElementId : undefined}
          aria-label={visibleDrawn === 0 ? "Roll the dice" : `${visibleDrawn >= settings.candidates ? "All candidates sampled" : "Roll next candidate"}. Latest roll: ${data.candidates[visibleDrawn - 1]?.params.x.toFixed(1)}`}>
          {visibleDrawn === 0 ? "⚄ Roll the dice" : <span className="journey-die-face" key={`${settings.seed}-${visibleDrawn}`}>
            <span>z<sub>{visibleDrawn}</sub> ·</span><strong>{data.candidates[visibleDrawn - 1]?.params.x.toFixed(1)}</strong>
          </span>}
        </button>
        <span className="journey-roll-status" role="status">{visibleDrawn}/{settings.candidates}<span className="sr-only"> candidates sampled</span></span>
        {visibleDrawn > 0 && visibleDrawn < settings.candidates && <button className="journey-action" disabled={animating} onClick={() => roll(true)}>Roll rest →</button>}
      </div>}
      {stage === 7 && <LabChooseChallenge stage={stage} prediction={prediction} winner={metrics[data.selectedIndex]}
        guess={prediction.guessedIndex === null ? undefined : metrics[prediction.guessedIndex]}
        inspected={undefined} onReveal={revealAcquisition} placement="controls" />}
      {stage >= 2 && stage <= 7 && <fieldset aria-disabled={controlDisabled}>
        {(stage === 2 || stage === 3) && <Range hint="gamma" infoDisabled={infoDisabled} hinted={activeHint === "gamma"} name="Good fraction" symbol="γ" value={settings.gamma} min={1 / history.length} max={(history.length - 1) / history.length} step={1 / history.length} onChange={(gamma) => { noteControlUsed("gamma"); change({ gamma: fractionForCount(Math.round(gamma * history.length), history.length) }); }} />}
        {stage === 4 && <Range hint="bandwidth" infoDisabled={infoDisabled} hinted={activeHint === "bandwidth"} name="Bandwidth" symbol="h" value={settings.bandwidth} min={0.2} max={1.5} step={0.05} onChange={(bandwidth) => { noteControlUsed("bandwidth"); change({ bandwidth }); }} />}
        {stage === 5 && <><Range audio={audio} hint="prior" infoDisabled={infoDisabled} hinted={activeHint === "prior"} name="Prior" symbol="α" value={settings.priorWeight} min={0} max={10} step={0.25} onChange={(priorWeight) => { noteControlUsed("prior"); change({ priorWeight }); }} />
          <div className="journey-weight">
            <label><span className="lab-weight-name">Weighting</span><select aria-label="Weighting" data-guide-target={activeHint === "weights" || undefined} aria-describedby={activeHint === "weights" ? labHintElementId : undefined} value={settings.weights} onChange={(e) => { noteControlUsed("weights"); change({ weights: e.target.value as ExplanationSettings["weights"] }); }}><option value="uniform">Uniform</option><option value="recency">Recency</option><option value="ei">Improvement</option></select></label>
            <LabInfo id="weights" disabled={infoDisabled}><span className="journey-weight-note"><HelpMath inline tex="r_i" /> is the trial-order rank in the group and <HelpMath inline tex="y^*" /> the split. Improvement applies to Good; Bad stays uniform. With the prior's <HelpMath inline tex={String.raw`w_0=\alpha/(n+\alpha)`} />, each group's weights sum to 1.</span><JourneyMath tex={weightMath} /></LabInfo>
          </div></>}
        {(stage === 6 || stage === 7) && <><Range hint="candidates" infoDisabled={infoDisabled} hinted={activeHint === "candidates"} name="Candidates" symbol="M" value={settings.candidates} min={1} max={explanationCandidateLimit} step={1} onChange={(candidates) => { noteControlUsed("candidates"); change({ candidates }); }} /><button className="journey-icon" aria-label="Resample candidates" title="Resample candidates" onClick={() => { if (controlDisabled) return; change({ seed: settings.seed + 1 }); }}>↻</button></>}
      </fieldset>}
    </div>
    <nav className="journey-navigation" aria-label="Walkthrough navigation">
      <button className="journey-reset" aria-label="Restart walkthrough" title="Reset all observations and settings" onClick={restart}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 3v4h4M4 7a5 5 0 1 1 1 5" /></svg>
        <span className="lab-nav-label">Start over</span>
      </button>
      <button className="journey-arrow" aria-label="Previous step" aria-disabled={stage === 0 || (rounds === 0 && animating)} onClick={() => move(-1)}>←</button>
      <LabStepper currentStage={stage} onSelect={jumpToStage} />
      <button className="journey-arrow" aria-label={stage === 8 ? "Continue with new observation" : "Next step"} title={stage === 8 ? "Continue with new observation" : "Next step"} aria-disabled={intro || (!animating && (stage === 1 || (rounds === 0 && taskPending)))} onClick={() => move(1)}>→</button>
      <button className="journey-replay" aria-label="Replay current step" title="Replay current step" aria-disabled={intro || stage === 0 || animating || (taskPending && stage !== 4)} onClick={replayStep}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M12 3v4H8m4 0a5 5 0 1 0-1 5" /></svg>
        <span className="lab-nav-label">Replay</span>
      </button>
    </nav>
  </section></>;
}
