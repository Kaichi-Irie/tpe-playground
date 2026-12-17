import { useEffect, useRef, useState, type RefObject } from "react";
import {
  clearSeenHints, completedTaskGuides, describeLabGuide, guidePlacement, labHintIds, loadSeenHints, nextLabGuide,
  recordShownHint, saveSeenHints, taskGuideIds, withIds, type LabHintId, type LabTaskGuideId, type ShownHints, type GuideContext,
} from "./labHints";

const compactLabQuery = "(max-width: 800px)";
const noHints: ReadonlySet<LabHintId> = new Set();

interface LabGuideOptions {
  context: GuideContext;
  /** Animation or a page overlay temporarily covers the guide without changing its place in the sequence. */
  obscured: boolean;
  sectionRef: RefObject<HTMLElement | null>;
}

/** TPE Lab tutorial lifecycle: task cues and control hints, their dismissal, persistence and announcements. */
export function useLabGuide({ context, obscured, sectionRef }: LabGuideOptions) {
  const [seen, setSeen] = useState<ReadonlySet<LabHintId>>(noHints);
  const [used, setUsed] = useState<ReadonlySet<LabHintId>>(noHints);
  const [doneTasks, setDoneTasks] = useState<ReadonlySet<LabTaskGuideId>>(() => new Set());
  const [announced, setAnnounced] = useState("");
  const shown = useRef<ShownHints>({ stage: context.stage, ids: noHints });

  const eligible = nextLabGuide(context, seen, doneTasks);
  const guide = obscured ? null : eligible;
  const view = describeLabGuide(guide, used, context.drawnCount);
  const actionHint = view.phase === "action" ? view.activeHint : null;

  useEffect(() => { setSeen(loadSeenHints()); }, []);
  useEffect(() => {
    setDoneTasks((current) => withIds(current, completedTaskGuides(context)));
  }, [context]);

  // An obscured guide keeps its announcement; only a guide that is no longer eligible clears it.
  const hasEligibleGuide = eligible !== null;
  useEffect(() => {
    if (!hasEligibleGuide) setAnnounced("");
    else if (view.announcement) setAnnounced(view.announcement);
  }, [view.announcement, hasEligibleGuide]);

  // Retire the previous stage's displayed hints before recording one at the new stage.
  useEffect(() => {
    const { shown: next, retired } = recordShownHint(shown.current, context.stage, view.activeHint);
    shown.current = next;
    if (retired.length) markSeen(retired);
  }, [context.stage, view.activeHint, seen]);

  useEffect(() => {
    if (!actionHint || !window.matchMedia(compactLabQuery).matches) return;
    const target = sectionRef.current?.querySelector("[data-guide-target]");
    // On short screens, bring the full control into view without interrupting keyboard focus.
    if (target && target.getBoundingClientRect().bottom + 8 > window.innerHeight) {
      target.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }, [actionHint, sectionRef]);

  function markSeen(ids: Iterable<LabHintId>) {
    const next = withIds(seen, ids);
    if (next === seen) return;
    saveSeenHints(next);
    setSeen(next);
  }
  function finishTasks(ids: Iterable<LabTaskGuideId>) {
    setDoneTasks((current) => withIds(current, ids));
  }
  function preserveFocus() {
    const section = sectionRef.current;
    if (section?.querySelector(".lab-guide")?.contains(document.activeElement)) section.focus({ preventScroll: true });
  }

  return {
    guide,
    ...view,
    actionHint,
    placement: view.region && guidePlacement(view.region),
    announcement: context.paused ? "" : announced,
    /** Keeps keyboard focus in the lesson when an action is about to remove the focused guide. */
    preserveFocus,
    finishTask(id: LabTaskGuideId) {
      finishTasks([id]);
    },
    noteControlUsed(id: LabHintId) {
      if (view.activeHint === id && !used.has(id)) setUsed((current) => withIds(current, [id]));
    },
    dismiss(keyboard: boolean) {
      if (!guide) return;
      const section = sectionRef.current;
      // The dismiss button unmounts; keep keyboard focus on the control it described.
      const target = section?.querySelector<HTMLElement | SVGElement>("[data-guide-target]");
      // A pointer dismissal should leave all observation dots equally visible.
      const restoreTarget = keyboard || view.activeTask !== "kernels";
      (restoreTarget ? target ?? section : section)?.focus({ preventScroll: true });
      if (guide.kind === "control") markSeen([guide.id]);
      else finishTasks([guide.id]);
    },
    skip() {
      preserveFocus();
      markSeen(labHintIds);
      finishTasks(taskGuideIds);
    },
    replay() {
      clearSeenHints();
      setSeen(new Set());
      setUsed(noHints);
      setDoneTasks(new Set());
      shown.current = { stage: context.stage, ids: noHints };
    },
  };
}
