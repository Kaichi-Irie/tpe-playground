import { afterEach, describe, expect, it, vi } from "vitest";
import { fixedExample } from "./explanation";
import { clearSeenHints, completedTaskGuides, describeLabGuide, guidePlacement, hintsForStage, labHintIds, lessonGuideContext, loadSeenHints, nextHint, nextLabGuide, recordShownHint, saveSeenHints, taskGuideIds, withIds, type GuideContext, type LabHintId, type LabTaskGuideId } from "./labHints";
import { createLesson, jumpToLessonStage } from "./labLesson";

const storageKey = "tpe-lab-hints-seen";

function stubStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
  });
  return store;
}

function blockedStorage(): never {
  throw new Error("blocked");
}

describe("lab hints", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("introduces each control in the stage where it first appears", () => {
    expect(hintsForStage({ stage: 2, taskPending: false })).toEqual(["gamma"]);
    expect(hintsForStage({ stage: 3, taskPending: false })).toEqual([]);
    expect(hintsForStage({ stage: 5, taskPending: false })).toEqual(["prior", "weights"]);
    expect(hintsForStage({ stage: 7, taskPending: false })).toEqual(["candidates"]);
    expect(hintsForStage({ stage: 8, taskPending: false })).toEqual([]);
  });

  it("waits for the kernel task and leaves the dice stage to its task", () => {
    expect(hintsForStage({ stage: 4, taskPending: true })).toEqual([]);
    expect(hintsForStage({ stage: 4, taskPending: false })).toEqual(["bandwidth"]);
    expect(hintsForStage({ stage: 6, taskPending: true })).toEqual([]);
    expect(hintsForStage({ stage: 6, taskPending: false })).toEqual([]);
  });

  it("shows one unseen hint at a time, in order", () => {
    const context = { stage: 5, taskPending: false };
    expect(nextHint(context, new Set())).toBe("prior");
    expect(nextHint(context, new Set<LabHintId>(["prior"]))).toBe("weights");
    expect(nextHint(context, new Set<LabHintId>(["prior", "weights"]))).toBeNull();
  });

  it("remembers seen hints and ignores unknown or corrupt storage", () => {
    const store = stubStorage();
    saveSeenHints(new Set<LabHintId>(["gamma", "prior"]));
    expect([...loadSeenHints()]).toEqual(["gamma", "prior"]);
    store.set(storageKey, JSON.stringify(["gamma", "unknown", 3]));
    expect([...loadSeenHints()]).toEqual(["gamma"]);
    store.set(storageKey, "{not json");
    expect(loadSeenHints().size).toBe(0);
    saveSeenHints(new Set());
    expect(store.has(storageKey)).toBe(false);
  });

  it("clears the seen hints stored for this tab", () => {
    const store = stubStorage();
    saveSeenHints(new Set(["gamma"]));
    expect(loadSeenHints()).toEqual(new Set(["gamma"]));

    clearSeenHints();

    expect(store.has(storageKey)).toBe(false);
    expect(loadSeenHints().size).toBe(0);
  });

  it("works without storage", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: blockedStorage,
      setItem: blockedStorage,
      removeItem: blockedStorage,
    });
    expect(loadSeenHints().size).toBe(0);
    expect(() => saveSeenHints(new Set<LabHintId>(["gamma"]))).not.toThrow();
    expect(() => clearSeenHints()).not.toThrow();
  });
});

describe("Lab guide priority and milestones", () => {
  it.each(["plot", "control", "task"] as const)(
    "docks the guide for the %s region",
    (region) => expect(guidePlacement(region)).toBe("dock"),
  );

  const initial: GuideContext = {
    stage: 1, taskPending: true, paused: false, initialComplete: false, splitConfirmed: false,
    chosenCount: 0, placedCount: 0, drawnCount: 0, candidateCount: 3,
  };

  function guide(patch: Partial<GuideContext>, doneTasks: LabTaskGuideId[] = [], seen: LabHintId[] = []) {
    return nextLabGuide({ ...initial, ...patch }, new Set(seen), new Set(doneTasks));
  }

  it.each<[Partial<GuideContext>, LabTaskGuideId[]]>([
    [{ initialComplete: true }, ["observe"]],
    [{ splitConfirmed: true }, ["split"]],
    [{ stage: 4, placedCount: 3 }, ["kernels"]],
    [{ stage: 4, placedCount: 2 }, []],
    [{ stage: 6, drawnCount: 3 }, ["sample"]],
    [{ stage: 6, drawnCount: 4 }, ["sample"]],
    [{ stage: 6, drawnCount: 2 }, []],
    [{ stage: 7, drawnCount: 3 }, []],
  ])("recognizes completed tasks for %j", (patch, completed) => {
    expect(completedTaskGuides({ ...initial, ...patch })).toEqual(completed);
  });

  it("guides observation and then splitting, without resurfacing after a confirmed split", () => {
    expect(guide({ chosenCount: 2 })).toEqual({ kind: "task", id: "observe" });
    expect(guide({ chosenCount: 3 })).toBeNull();
    expect(guide({ initialComplete: true, taskPending: false })).toEqual({ kind: "task", id: "split" });
    expect(guide({ initialComplete: true, splitConfirmed: true, taskPending: false })).toBeNull();
  });

  it("waits for automatic kernel placement before introducing Bandwidth", () => {
    expect(guide({ stage: 4, placedCount: 2 })).toEqual({ kind: "task", id: "kernels" });
    expect(guide({ stage: 4, placedCount: 2 }, ["kernels"])).toBeNull();
    expect(guide({ stage: 4, placedCount: 3 })).toBeNull();
    expect(guide({ stage: 4, taskPending: false, placedCount: 3 }, ["kernels"])).toEqual({ kind: "control", id: "bandwidth" });
  });

  it("keeps one Sample cue through repeated rolls until all candidates are drawn", () => {
    expect(guide({ stage: 6, drawnCount: 0, candidateCount: 1 })).toEqual({ kind: "task", id: "sample" });
    expect(guide({ stage: 6, drawnCount: 1, candidateCount: 1 })).toBeNull();
    expect(guide({ stage: 6, drawnCount: 1 })).toEqual({ kind: "task", id: "sample" });
    expect(guide({ stage: 6, drawnCount: 2 }, ["sample"])).toBeNull();
    expect(guide({ stage: 6, drawnCount: 3 })).toBeNull();
  });

  it("does not reopen a completed Sample guide after the candidate count grows", () => {
    const patch = { stage: 6, drawnCount: 3, candidateCount: 10 };
    expect(guide(patch, ["sample"])).toBeNull();
    expect(guide(patch)).toEqual({ kind: "task", id: "sample" });
  });

  it.each([1, 2, 4, 5, 6, 7])("suppresses all guides in stage %i after the round ends", (stage) => {
    for (const taskPending of [true, false]) {
      expect(guide({ stage, taskPending }, taskGuideIds, labHintIds)).toBeNull();
      expect(guide({ stage, taskPending, initialComplete: true }, taskGuideIds, labHintIds)).toBeNull();
    }
  });

  it("suspends task and control cues while keeping their dismissal and sequence", () => {
    expect(guide({ stage: 6, paused: true })).toBeNull();
    expect(guide({ stage: 5, paused: true }, [], ["prior"])).toBeNull();
    expect(guide({ stage: 5 }, [], ["prior"])).toEqual({ kind: "control", id: "weights" });
    expect(guide({ initialComplete: true }, ["split"])).toBeNull();
    expect(guide({ initialComplete: true })).toEqual({ kind: "task", id: "split" });
  });
});

describe("Lab guide derivation and lifecycle", () => {
  it("derives guide inputs from lesson progress and pauses outside the visible lesson", () => {
    const intro = createLesson(fixedExample, 0);
    expect(lessonGuideContext(intro, true)).toMatchObject({ stage: 0, paused: true, taskPending: false });
    const sample = createLesson(fixedExample, 6);
    const context = lessonGuideContext({ ...sample, round: { ...sample.round, drawn: 0 } }, true);
    expect(context).toMatchObject({ stage: 6, paused: false, taskPending: true, drawnCount: 0 });
    expect(lessonGuideContext(sample, false)).toMatchObject({ paused: true, taskPending: true });
    expect(nextLabGuide(lessonGuideContext(sample, false), new Set(), new Set())).toBeNull();
    expect(nextLabGuide(context, new Set(), new Set())).toEqual({ kind: "task", id: "sample" });
  });

  it("caps drawn candidates at the current candidate count", () => {
    const sample = createLesson(fixedExample, 6);
    const shrunk = { ...sample, settings: { ...sample.settings, candidates: 2 }, round: { ...sample.round, drawn: 5 } };
    expect(lessonGuideContext(shrunk, true)).toMatchObject({ drawnCount: 2, candidateCount: 2, taskPending: false });
  });

  it("completes the tasks a stage jump satisfies", () => {
    const lesson = jumpToLessonStage(createLesson(fixedExample, 1), 5);
    const context = lessonGuideContext(lesson, true);
    expect(completedTaskGuides(context)).toEqual(["observe", "split"]);
    // Kernels were revealed by the jump, so their task never resurfaces on the way back.
    expect(nextLabGuide({ ...context, stage: 4 }, new Set(), new Set(completedTaskGuides(context)))).toEqual({ kind: "control", id: "bandwidth" });
  });

  it("describes a control hint as an action, then its meaning after use", () => {
    const hint = { kind: "control", id: "gamma" } as const;
    expect(describeLabGuide(hint, new Set(), 0)).toEqual({
      activeHint: "gamma", activeTask: null, phase: "action", region: "control",
      message: "Drag the Good fraction slider to move the Good/Bad line.", announcement: "Hint available for Good fraction.",
    });
    expect(describeLabGuide(hint, new Set(["gamma"]), 0)).toMatchObject({
      phase: "meaning", message: expect.stringContaining("γ sets"), announcement: expect.stringContaining("γ sets"),
    });
  });

  it("places task guides by region and updates the Sample message after the first roll", () => {
    expect(describeLabGuide({ kind: "task", id: "observe" }, new Set(), 0)).toMatchObject({ activeTask: "observe", region: "plot" });
    expect(describeLabGuide({ kind: "task", id: "sample" }, new Set(), 0)).toMatchObject({ region: "task", message: "Select Roll the dice to sample a candidate." });
    expect(describeLabGuide({ kind: "task", id: "sample" }, new Set(), 1).message).toBe("Select the die to roll again, or choose Roll rest.");
    expect(describeLabGuide(null, new Set(), 0)).toEqual({
      activeHint: null, activeTask: null, phase: "action", message: undefined, announcement: "", region: undefined,
    });
  });

  it("retires the previous stage's displayed hints before recording one at the new stage", () => {
    let record = recordShownHint({ stage: 5, ids: new Set() }, 5, "prior");
    expect(record.retired).toEqual([]);
    record = recordShownHint(record.shown, 5, "weights");
    expect([...record.shown.ids]).toEqual(["prior", "weights"]);
    const moved = recordShownHint(record.shown, 6, null);
    expect(moved.retired).toEqual(["prior", "weights"]);
    expect(moved.shown).toEqual({ stage: 6, ids: new Set() });
    const jumped = recordShownHint(record.shown, 7, "candidates");
    expect(jumped.retired).toEqual(["prior", "weights"]);
    expect(jumped.shown).toEqual({ stage: 7, ids: new Set(["candidates"]) });
  });

  it("keeps the same record when nothing new is shown", () => {
    const shown = { stage: 2, ids: new Set<LabHintId>(["gamma"]) };
    expect(recordShownHint(shown, 2, "gamma").shown).toBe(shown);
    expect(recordShownHint(shown, 2, null).shown).toBe(shown);
  });

  it("lets a stage's hint appear once its predecessor stage hints are retired", () => {
    const retired = recordShownHint({ stage: 2, ids: new Set(["gamma"]) }, 4, null).retired;
    const seen = withIds(new Set<LabHintId>(), retired);
    const context = { ...lessonGuideContext(createLesson(fixedExample, 5), true), stage: 4 };
    expect(nextLabGuide(context, seen, new Set())).toEqual({ kind: "control", id: "bandwidth" });
    expect(nextLabGuide({ ...context, stage: 2 }, seen, new Set())).toBeNull();
  });

  it("keeps set identity when ids are already present", () => {
    const current = new Set<LabHintId>(["gamma"]);
    expect(withIds(current, ["gamma"])).toBe(current);
    expect(withIds(current, ["prior"])).toEqual(new Set(["gamma", "prior"]));
  });
});
