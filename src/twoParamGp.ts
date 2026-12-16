import { matchingGpProposal, type GpPreview } from "./gpPreview";
import { gpDefaults, type GpSettings, type GpTrainingSettings, type GpScoringSettings } from "./gpSettings";
import { fitGp, proposeGp } from "./model/gp/engine";
import type { FittedGpModel, GpPrediction, GpProposalTrace } from "./model/gp/types";
import { advanceHistory } from "./model/history";
import { getTwoParamObjective, twoParamDefaultSeed, twoParamObservations, twoParamProblem, twoParamTrialLimit, type TwoParamObjectivePreset, type TwoParamTrial } from "./twoParamProblem";

export interface TwoParamGpProposal {
  method: GpProposalTrace["method"];
  x1: number;
  x2: number;
  trace: GpProposalTrace;
}

export interface TwoParamGpPlayback {
  step: number;
  trials: TwoParamTrial[];
  proposals: TwoParamGpProposal[];
}

export const emptyTwoParamGpPlayback = (): TwoParamGpPlayback => ({ step: 0, trials: [], proposals: [] });

export function proposeTwoParamGp(
  trials: readonly TwoParamTrial[],
  seed = twoParamDefaultSeed,
  settings = gpDefaults,
  fitted?: FittedGpModel | null,
): TwoParamGpProposal {
  const trace = fitted && trials.length >= settings.startupTrials
    ? fitted.propose(seed)
    : proposeGp(twoParamProblem, twoParamObservations(trials), settings, seed);
  return { method: trace.method, x1: trace.selected.x1, x2: trace.selected.x2, trace };
}

export function moveTwoParamGpPlayback(
  state: TwoParamGpPlayback, next: number, seed = twoParamDefaultSeed, settings = gpDefaults,
  objectivePreset?: TwoParamObjectivePreset,
  preview?: GpPreview<TwoParamTrial, TwoParamGpProposal>,
): TwoParamGpPlayback {
  const proposal = matchingGpProposal(preview, state.trials, next, seed, settings, objectivePreset);
  const { evaluate } = getTwoParamObjective(objectivePreset);
  return advanceHistory(state.trials, state.proposals, next, twoParamTrialLimit,
    (past) => proposal ?? proposeTwoParamGp(past, seed, settings),
    ({ x1, x2 }, id) => ({ id, x1, x2, value: evaluate(x1, x2), constraints: [], violation: 0 }));
}

type GridPoint = GpPrediction & { x1: number; x2: number; objective: number };
type Scale = readonly [number, number];

export function buildTwoParamGpView(
  trials: readonly TwoParamTrial[],
  settings: GpSettings,
  objectivePreset?: TwoParamObjectivePreset,
) {
  return prepareTwoParamGpView(trials, settings, objectivePreset)(settings);
}

export function prepareTwoParamGpView(
  trials: readonly TwoParamTrial[], training: GpTrainingSettings, objectivePreset?: TwoParamObjectivePreset,
) {
  const trained = trials.length > 0 ? fitGp(twoParamProblem, twoParamObservations(trials), training) : null;
  let prepared: ReturnType<FittedGpModel["prepare"]> | undefined;
  const axes = () => twoParamProblem.parameters.map(({ low, high }) =>
    Array.from({ length: 25 }, (_, i) => low + (high - low) * i / 24));
  return (scoring: GpScoringSettings) => twoParamGpView(
    trials, trained?.withScoring(scoring) ?? null, training.lengthScale, objectivePreset,
    () => {
      const [xs, ys] = axes();
      const coordinates = xs.flatMap((x1) => ys.map((x2) => ({ x1, x2 })));
      prepared ??= trained?.prepare(coordinates);
      return { coordinates, predictions: prepared?.(scoring) ?? [] };
    },
  );
}

function twoParamGpView(
  trials: readonly TwoParamTrial[], fitted: FittedGpModel | null, lengthScale: number, objectivePreset: TwoParamObjectivePreset | undefined,
  prepareGrid: () => { coordinates: { x1: number; x2: number }[]; predictions: GpPrediction[] },
) {
  const objective = getTwoParamObjective(objectivePreset);
  const evaluate = (x1: number, x2: number): GridPoint => ({
    x1, x2, objective: objective.evaluate(x1, x2),
    ...(fitted?.predict([{ x1, x2 }])[0] ?? { mean: 0, std: 0, acquisition: 0 }),
  });
  let visualization: { grid: GridPoint[][]; scales: Record<"mean" | "uncertainty" | "acquisition", Scale> } | undefined;
  function getVisualization() {
    if (visualization) return visualization;
    const { coordinates, predictions } = fitted ? prepareGrid() : { coordinates: [], predictions: [] };
    const grid: GridPoint[][] = [];
    coordinates.forEach(({ x1, x2 }, i) => {
      if (i % 25 === 0) grid.push([]);
      grid[grid.length - 1].push({ x1, x2, objective: objective.evaluate(x1, x2), ...predictions[i] });
    });
    const points = grid.flat();
    const range = (field: keyof GpPrediction): Scale => {
      if (!points.length) return [0, 1];
      const values = points.map((point) => point[field]);
      const low = Math.min(...values), high = Math.max(...values);
      return [low, high === low ? low + 1 : high];
    };
    visualization = { grid, scales: { mean: range("mean"), uncertainty: range("std"), acquisition: range("acquisition") } };
    return visualization;
  }
  return {
    trials, fitted, hasModel: fitted !== null, evaluate,
    resolvedLengthScale: fitted?.snapshot.resolvedLengthScale ?? lengthScale,
    get grid() { return getVisualization().grid; },
    get scales() { return getVisualization().scales; },
  };
}
