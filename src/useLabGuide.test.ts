import { createElement, useRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { fixedExample } from "./explanation";
import { createLesson, type LabLesson } from "./labLesson";
import { lessonGuideContext } from "./labHints";
import { useLabGuide } from "./useLabGuide";

afterEach(() => { vi.unstubAllGlobals(); });

function renderGuide(lesson: LabLesson, { visible = true, obscured = false } = {}) {
  let result: ReturnType<typeof useLabGuide> | undefined;
  function Probe() {
    const sectionRef = useRef<HTMLElement>(null);
    result = useLabGuide({ context: lessonGuideContext(lesson, visible), obscured, sectionRef });
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return result!;
}

it("server-renders the first eligible hint without touching tab storage", () => {
  const storage = vi.fn(() => { throw new Error("storage during render"); });
  vi.stubGlobal("sessionStorage", { getItem: storage, setItem: storage, removeItem: storage });
  const guide = renderGuide(createLesson(fixedExample, 2));
  expect(storage).not.toHaveBeenCalled();
  expect(guide).toMatchObject({
    guide: { kind: "control", id: "gamma" }, activeHint: "gamma", actionHint: "gamma", phase: "action",
    region: "control", placement: "dock", announcement: "",
  });
});

it("hides an obscured guide but keeps its place for later", () => {
  const lesson = createLesson(fixedExample, 5);
  expect(renderGuide(lesson).activeHint).toBe("prior");
  expect(renderGuide(lesson, { obscured: true })).toMatchObject({ guide: null, activeHint: null, message: undefined, region: undefined });
});

it("pauses guides while the lesson is hidden or on the intro", () => {
  expect(renderGuide(createLesson(fixedExample, 2), { visible: false })).toMatchObject({ guide: null, announcement: "" });
  expect(renderGuide(createLesson(fixedExample, 0)).guide).toBeNull();
});

it("guides the Sample task first on an unsampled Sample stage", () => {
  const lesson = createLesson(fixedExample, 6);
  const guide = renderGuide({ ...lesson, round: { ...lesson.round, drawn: 0 } });
  expect(guide).toMatchObject({ activeTask: "sample", region: "task", actionHint: null });
});
