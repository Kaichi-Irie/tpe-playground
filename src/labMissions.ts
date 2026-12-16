import type { Trial } from "./oneParamTpe";
import type { ObjectivePreset } from "./objectives";
import type { ExplanationSettings } from "./explanation";

export type LabEvent =
  | { type: "lessonStarted"; preset: ObjectivePreset }
  | { type: "lessonReset"; preset: ObjectivePreset }
  | { type: "stageEntered"; stage: number }
  | { type: "settingsChanged"; patch: Partial<ExplanationSettings> }
  | { type: "candidateSampled"; index: number; x: number }
  | { type: "candidatePredicted"; hit: boolean; streak: number }
  | { type: "trialEvaluated"; trial: Trial };

export type LabMissionId = "sharpshooter" | "valleyFinder" | "priorExplorer" | "candidateScout";

export const labMissions: Readonly<Record<LabMissionId, { title: string; description: string }>> = {
  sharpshooter: { title: "Sharpshooter", description: "Predict the winning candidate in Choose." },
  valleyFinder: { title: "Valley Finder", description: "Reach y < 1.15 within 3 rounds." },
  priorExplorer: { title: "Prior Explorer", description: "Tune Prior α and shift the winning candidate." },
  candidateScout: { title: "Candidate Scout", description: "Compare with M ≥ 20 candidates in Sample or Choose." },
};

export interface LabProgressState {
  round: number;
  bestY: number;
  bestX: number;
  initialBestY: number;
  lastEvaluationDelta: number | null;
  isNewBest: boolean;
  completedMissions: readonly LabMissionId[];
  recentMission: LabMissionId | null;
}

interface LabProgressContext {
  trials?: readonly Trial[];
  resetReason?: "restart";
  winnerShifted?: boolean;
}

export function bestObservation(trials: readonly Trial[]): { x: number; y: number } {
  let best = { x: 0, y: Infinity };
  for (const { x, y } of trials) {
    if (y < best.y) best = { x, y };
  }
  return best;
}

export function optimumProximity(bestY: number, optimalY = 1, worstY = 8): number {
  if (bestY <= optimalY) return 1;
  if (bestY >= worstY || !Number.isFinite(bestY)) return 0;
  const fraction = (worstY - bestY) / (worstY - optimalY);
  return Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0;
}

export function createProgressState(trials: readonly Trial[]): LabProgressState {
  const { x, y } = bestObservation(trials);
  return {
    round: 0, bestY: y, bestX: x, initialBestY: y, lastEvaluationDelta: null,
    isNewBest: false, completedMissions: [], recentMission: null,
  };
}

function completeMission(state: LabProgressState, mission: LabMissionId): LabProgressState {
  if (state.completedMissions.includes(mission)) return state;
  return { ...state, completedMissions: [...state.completedMissions, mission], recentMission: mission };
}

export function reduceProgress(state: LabProgressState, event: LabEvent, context: LabProgressContext = {}): LabProgressState {
  switch (event.type) {
    case "lessonStarted":
    case "lessonReset": {
      if (!context.trials) return state;
      const next = createProgressState(context.trials);
      return context.resetReason === "restart" ? next : { ...next, completedMissions: state.completedMissions };
    }
    case "trialEvaluated": {
      const { x, y } = event.trial;
      const improvement = state.bestY - y;
      const round = state.round + 1;
      const improved = improvement > 0;
      const next = {
        ...state, round, bestY: improved ? y : state.bestY, bestX: improved ? x : state.bestX,
        lastEvaluationDelta: improvement, isNewBest: improvement > 1e-6,
      };
      return improved && next.bestY < 1.15 && round <= 3 ? completeMission(next, "valleyFinder") : next;
    }
    case "settingsChanged": {
      let next = state;
      if (event.patch.priorWeight !== undefined && context.winnerShifted) next = completeMission(next, "priorExplorer");
      if (event.patch.candidates !== undefined && event.patch.candidates >= 20) next = completeMission(next, "candidateScout");
      return next;
    }
    case "candidatePredicted":
      return event.hit ? completeMission(state, "sharpshooter") : state;
    default:
      return state;
  }
}
