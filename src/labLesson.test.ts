import { describe, expect, it } from "vitest";
import { exampleFor, explanationDefaults, fixedExample } from "./explanation";
import { advanceRound, changeLessonPreset, changeLessonSettings, chooseInitialInput, createLesson, jumpToLessonStage, restartLesson, startLesson, stepLesson, type LabLesson } from "./labLesson";
import { stepperStops } from "./labStages";

const customExample = { ...fixedExample, trials: fixedExample.trials.slice(0, 5) };
const evaluated = { id: 99, x: 1.25, y: 1.1 };

// A lesson mid-round with edited settings, a completed mission and partial progress everywhere.
function midRound(): LabLesson {
  const lesson = changeLessonSettings(startLesson(createLesson(fixedExample, 0), fixedExample), { candidates: 24, gamma: 0.5 });
  return {
    ...lesson,
    stage: 6,
    round: { chosen: [1, 2, 3], autoShown: 7, initialComplete: true, splitConfirmed: true, placed: [1, 2], allKernels: true, drawn: 5 },
  };
}

describe("createLesson", () => {
  it("opens the intro with nothing revealed", () => {
    const lesson = createLesson(fixedExample, 0);
    expect(lesson).toMatchObject({ preset: "multimodal", intro: true, stage: 0, historyVersion: 0, settings: explanationDefaults });
    expect(lesson.history).toEqual(fixedExample.trials);
    expect(lesson.history).not.toBe(fixedExample.trials);
    expect(lesson.round).toEqual({ chosen: [], autoShown: 0, initialComplete: false, splitConfirmed: false, placed: [], allKernels: false, drawn: 0 });
    expect(lesson.progress.round).toBe(0);
  });

  it.each([
    [1, { initialComplete: false, splitConfirmed: false, allKernels: false, drawn: 0 }],
    [2, { initialComplete: true, splitConfirmed: true, allKernels: false, drawn: 0 }],
    [5, { initialComplete: true, splitConfirmed: true, allKernels: true, drawn: 0 }],
    [7, { initialComplete: true, splitConfirmed: true, allKernels: true, drawn: explanationDefaults.candidates }],
  ])("satisfies deep-link prerequisites for stage %i", (stage, round) => {
    const lesson = createLesson(fixedExample, stage);
    expect(lesson.intro).toBe(false);
    expect(lesson.stage).toBe(stage);
    expect(lesson.round).toMatchObject(round);
  });
});

describe("startLesson", () => {
  it("loads the preset example in Observe with initial inputs complete", () => {
    const lesson = startLesson(createLesson(customExample, 0), customExample);
    expect(lesson).toMatchObject({ intro: false, stage: 1, historyVersion: 1 });
    expect(lesson.history).toEqual(customExample.trials);
    expect(lesson.round).toEqual({ chosen: [], autoShown: 0, initialComplete: true, splitConfirmed: false, placed: [], allKernels: false, drawn: 0 });
  });

  it("retains settings, completed missions and split confirmation", () => {
    const before = { ...midRound(), intro: true, stage: 0 };
    before.progress = { ...before.progress, completedMissions: ["candidateScout"] };
    const lesson = startLesson(before, fixedExample);
    expect(lesson.settings).toBe(before.settings);
    expect(lesson.progress.completedMissions).toEqual(["candidateScout"]);
    expect(lesson.round.splitConfirmed).toBe(true);
    expect(lesson.round.drawn).toBe(0);
  });
});

describe("changeLessonPreset", () => {
  it("replaces history and returns to Observe after the intro", () => {
    const before = midRound();
    const lesson = changeLessonPreset(before, exampleFor("quadratic"));
    expect(lesson).toMatchObject({ preset: "quadratic", intro: false, stage: 1, historyVersion: before.historyVersion + 1 });
    expect(lesson.history).toEqual(exampleFor("quadratic").trials);
    expect(lesson.settings).toBe(before.settings);
    expect(lesson.progress.completedMissions).toEqual(["candidateScout"]);
    expect(lesson.progress.round).toBe(0);
    expect(lesson.round).toEqual({ chosen: [], autoShown: 0, initialComplete: true, splitConfirmed: false, placed: [], allKernels: false, drawn: 0 });
  });

  it("stays in the intro", () => {
    const lesson = changeLessonPreset(createLesson(fixedExample, 0), exampleFor("quadratic"));
    expect(lesson).toMatchObject({ intro: true, stage: 0, preset: "quadratic" });
    expect(lesson.round.initialComplete).toBe(true);
  });

  it("ignores the current preset", () => {
    const before = midRound();
    expect(changeLessonPreset(before, fixedExample)).toBe(before);
  });
});

describe("restartLesson", () => {
  it("restores the original example, defaults and intro", () => {
    const before = changeLessonPreset(midRound(), exampleFor("quadratic"));
    const lesson = restartLesson(before, customExample);
    expect(lesson).toMatchObject({ preset: "multimodal", intro: true, stage: 0, historyVersion: before.historyVersion + 1 });
    expect(lesson.history).toEqual(customExample.trials);
    expect(lesson.settings).toBe(explanationDefaults);
    expect(lesson.progress.completedMissions).toEqual([]);
    expect(lesson.round).toEqual({ chosen: [], autoShown: 0, initialComplete: false, splitConfirmed: false, placed: [], allKernels: false, drawn: 0 });
  });
});

describe("advanceRound", () => {
  it("appends exactly one trial and starts the next round in Observe", () => {
    const before = { ...midRound(), stage: 8 };
    const lesson = advanceRound(before, evaluated);
    expect(lesson.history).toEqual([...before.history, evaluated]);
    expect(lesson).toMatchObject({ stage: 1, intro: false, historyVersion: before.historyVersion + 1 });
    expect(lesson.settings).toBe(before.settings);
    expect(lesson.progress).toMatchObject({ round: 1, bestY: evaluated.y, isNewBest: true });
    expect(lesson.progress.completedMissions).toEqual(["candidateScout", "valleyFinder"]);
    expect(lesson.round).toEqual({ chosen: [1, 2, 3], autoShown: 7, initialComplete: true, splitConfirmed: false, placed: [], allKernels: false, drawn: 0 });
  });
});

describe("jumpToLessonStage", () => {
  it("leaves the intro and reveals every candidate up to the current M", () => {
    const lesson = jumpToLessonStage(changeLessonSettings(createLesson(fixedExample, 0), { candidates: 12 }), 7);
    expect(lesson).toMatchObject({ intro: false, stage: 7 });
    expect(lesson.round).toMatchObject({ initialComplete: true, splitConfirmed: true, allKernels: true, drawn: 12 });
  });

  it("never undoes progress when backtracking", () => {
    const before = midRound();
    const lesson = jumpToLessonStage(before, 1);
    expect(lesson.stage).toBe(1);
    expect(lesson.round).toEqual(before.round);
    expect(lesson.history).toBe(before.history);
  });

  it("is a no-op for the current stage", () => {
    const before = createLesson(fixedExample, 0);
    expect(jumpToLessonStage(before, 0)).toBe(before);
  });

  it("matches deep-link prerequisites at every stepper stop", () => {
    for (const stage of stepperStops) {
      const { round } = jumpToLessonStage(createLesson(fixedExample, 0), stage);
      expect(round).toEqual(createLesson(fixedExample, stage).round);
    }
  });
});

describe("chooseInitialInput", () => {
  it("completes initial trials from the picks and keeps completed missions", () => {
    let lesson = startLesson(createLesson(fixedExample, 0), fixedExample);
    lesson = { ...lesson, round: { ...lesson.round, initialComplete: false }, progress: { ...lesson.progress, completedMissions: ["sharpshooter"] } };
    lesson = chooseInitialInput(chooseInitialInput(lesson, -2), 3);
    expect(lesson.round.chosen).toEqual([-2, 3]);
    expect(lesson.history.slice(0, 2).map((trial) => trial.x)).toEqual([-2, 3]);
    expect(lesson.historyVersion).toBe(3);
    expect(lesson.progress.completedMissions).toEqual(["sharpshooter"]);
  });
});

it("leaves first-round tasks pending and completes later rounds only on forward steps", () => {
  const first = createLesson(fixedExample, 4);
  expect(stepLesson(first, 5).round.allKernels).toBe(false);
  const second = advanceRound(jumpToLessonStage(first, 8), evaluated);
  const kernels = jumpToLessonStage(second, 4);
  expect(stepLesson(kernels, 2).round.allKernels).toBe(false);
  expect(stepLesson(kernels, 5).round.allKernels).toBe(true);
  const sample = jumpToLessonStage(second, 6);
  expect(stepLesson(sample, 7).round.drawn).toBe(sample.settings.candidates);
  expect(stepLesson(sample, 5).round.drawn).toBe(0);
});

it("preserves a hidden prefix on resize and resets draws on resampling", () => {
  const sample = changeLessonSettings(midRound(), { candidates: 2 });
  expect(sample.round.drawn).toBe(5);
  expect(changeLessonSettings(sample, { seed: 51 }).round.drawn).toBe(0);
  const choose = jumpToLessonStage(sample, 7);
  expect(changeLessonSettings(choose, { candidates: 12 }).round.drawn).toBe(12);
  expect(changeLessonSettings(choose, { seed: 51 }).round.drawn).toBe(2);
});
