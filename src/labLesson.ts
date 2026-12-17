import { completeInitialInputs, explanationDefaults, type ExplanationExample, type ExplanationSettings } from "./explanation";
import type { ObjectivePreset } from "./objectives";
import type { Trial } from "./oneParamTpe";
import { samplingReducer } from "./labSampling";
import { createProgressState, reduceProgress, type LabProgressState } from "./labMissions";
import { prerequisitesFor } from "./labStages";

type LessonExample = Pick<ExplanationExample, "objectivePreset" | "trials">;

/** Learner progress within the current round of the TPE lesson. */
export interface LabRound {
  /** First three inputs picked in Observe before the remaining seven are added. */
  chosen: readonly number[];
  autoShown: number;
  initialComplete: boolean;
  splitConfirmed: boolean;
  /** Trials whose kernels were placed by hand in Kernels. */
  placed: readonly number[];
  allKernels: boolean;
  /** Revealed candidate draws, managed by `samplingReducer`. */
  drawn: number;
}

/** Committed TPE lesson state. Prediction, audio, focus and playhead stay in React. */
export interface LabLesson {
  preset: ObjectivePreset;
  intro: boolean;
  stage: number;
  history: readonly Trial[];
  /** Bumped whenever history is replaced or extended, so derived batches can be invalidated. */
  historyVersion: number;
  progress: LabProgressState;
  settings: ExplanationSettings;
  round: LabRound;
}

const emptyRound: LabRound = {
  chosen: [], autoShown: 0, initialComplete: false, splitConfirmed: false, placed: [], allKernels: false, drawn: 0,
};

/** Opens the lesson at the intro, or at a linked stage with its prerequisites already met. */
export function createLesson(example: LessonExample, stage: number): LabLesson {
  const prerequisites = prerequisitesFor(stage);
  return {
    preset: example.objectivePreset,
    intro: stage === 0,
    stage,
    history: [...example.trials],
    historyVersion: 0,
    progress: createProgressState(example.trials),
    settings: explanationDefaults,
    round: {
      ...emptyRound,
      initialComplete: prerequisites.completeInitial,
      splitConfirmed: prerequisites.confirmSplit,
      allKernels: prerequisites.revealAllKernels,
      drawn: prerequisites.revealAllCandidates ? explanationDefaults.candidates : 0,
    },
  };
}

/** Leaves the intro with the preset example complete. Settings, missions and split confirmation are retained. */
export function startLesson(lesson: LabLesson, example: LessonExample): LabLesson {
  return {
    ...lesson,
    intro: false,
    stage: 1,
    history: [...example.trials],
    historyVersion: lesson.historyVersion + 1,
    progress: reduceProgress(lesson.progress, { type: "lessonStarted", preset: lesson.preset }, { trials: example.trials }),
    round: {
      ...emptyRound, initialComplete: true, splitConfirmed: lesson.round.splitConfirmed,
    },
  };
}

/** Replaces history with another objective's example. Stays in the intro, otherwise returns to Observe. */
export function changeLessonPreset(lesson: LabLesson, example: LessonExample): LabLesson {
  const preset = example.objectivePreset;
  if (preset === lesson.preset) return lesson;
  return {
    ...lesson,
    preset,
    stage: lesson.intro ? lesson.stage : 1,
    history: [...example.trials],
    historyVersion: lesson.historyVersion + 1,
    progress: reduceProgress(lesson.progress, { type: "lessonReset", preset }, { trials: example.trials }),
    round: { ...emptyRound, initialComplete: true },
  };
}

/** Restores the original example, default settings and an empty mission list at the intro. */
export function restartLesson(lesson: LabLesson, example: LessonExample): LabLesson {
  return { ...createLesson(example, 0), historyVersion: lesson.historyVersion + 1 };
}

/** Forward from Evaluate: appends exactly one trial and starts the next round in Observe. */
export function advanceRound(lesson: LabLesson, trial: Trial): LabLesson {
  return {
    ...lesson,
    stage: 1,
    history: [...lesson.history, trial],
    historyVersion: lesson.historyVersion + 1,
    progress: reduceProgress(lesson.progress, { type: "trialEvaluated", trial }),
    round: {
      ...lesson.round, splitConfirmed: false, placed: [], allKernels: false,
      drawn: samplingReducer(lesson.round.drawn, { type: "reset" }),
    },
  };
}

// Unlike a direct jump, an ordinary step leaves first-round tasks to the learner.
export function stepLesson(lesson: LabLesson, stage: number): LabLesson {
  let { round, history } = lesson;
  if (lesson.progress.round > 0 && stage > lesson.stage) {
    if (lesson.stage === 4) round = { ...round, allKernels: true };
    if (lesson.stage === 6) {
      const drawn = samplingReducer(round.drawn, { type: "rollRest", limit: lesson.settings.candidates });
      round = { ...round, drawn };
    }
    if (lesson.stage === 1 && !round.initialComplete) {
      history = completeInitialInputs(round.chosen, lesson.preset);
      round = { ...round, initialComplete: true };
    }
  }
  return { ...lesson, history, round, stage, progress: reduceProgress(lesson.progress, { type: "stageEntered", stage }) };
}

/** Direct navigation satisfies the target's prerequisites and leaves the intro. */
export function jumpToLessonStage(lesson: LabLesson, stage: number): LabLesson {
  if (stage === lesson.stage) return lesson;
  const prerequisites = prerequisitesFor(stage);
  const { round } = lesson;
  return {
    ...lesson,
    intro: false,
    stage,
    round: {
      ...round,
      initialComplete: round.initialComplete || prerequisites.completeInitial,
      splitConfirmed: round.splitConfirmed || prerequisites.confirmSplit,
      allKernels: round.allKernels || prerequisites.revealAllKernels,
      drawn: prerequisites.revealAllCandidates
        ? samplingReducer(round.drawn, { type: "rollRest", limit: lesson.settings.candidates }) : round.drawn,
    },
  };
}

/** Records one of the first three Observe inputs; the objective fills in the remaining initial trials. */
export function chooseInitialInput(lesson: LabLesson, value: number): LabLesson {
  const chosen = [...lesson.round.chosen, value];
  const history = completeInitialInputs(chosen, lesson.preset);
  return {
    ...lesson,
    history,
    historyVersion: lesson.historyVersion + 1,
    progress: { ...createProgressState(history), completedMissions: lesson.progress.completedMissions },
    round: { ...lesson.round, chosen },
  };
}

/** Applies a settings patch and the missions it may complete. */
export function changeLessonSettings(lesson: LabLesson, patch: Partial<ExplanationSettings>, winnerShifted?: boolean): LabLesson {
  // Preserve the sampled prefix when M temporarily hides some candidates.
  const settings = { ...lesson.settings, ...patch };
  const reveal = lesson.stage === 7;
  let { round } = lesson;
  if (patch.seed !== undefined) {
    round = { ...round, drawn: reveal ? settings.candidates : 0 };
  } else if (patch.candidates !== undefined) {
    round = { ...round, drawn: samplingReducer(round.drawn, { type: "resize", limit: settings.candidates, reveal }) };
  }
  return {
    ...lesson,
    round,
    settings,
    progress: reduceProgress(lesson.progress, { type: "settingsChanged", patch }, { winnerShifted }),
  };
}
