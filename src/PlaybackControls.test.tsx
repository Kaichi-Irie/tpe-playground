import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { PlaybackControls } from "./PlaybackControls";

const base = {
  step: 0, limit: 20, playing: false, speed: 1 as const,
  onSpeedChange: () => {}, onMove: () => {}, onToggle: () => {},
};

test("offers the startup shortcut when ready", () => {
  const html = renderToStaticMarkup(<PlaybackControls {...base} startupTrials={10} />);
  expect(html).toContain("Try 10 trials");
  expect(html).toContain("Evaluate 10 random trials and pause to inspect the next proposal");
});

test("hides the startup shortcut when it is unavailable", () => {
  for (const props of [
    {}, { startupTrials: 0 }, { startupTrials: -1 }, { startupTrials: 1.5 },
    { startupTrials: 20 }, { startupTrials: 21 }, { startupTrials: NaN },
    { startupTrials: 10, step: 1 }, { startupTrials: 10, playing: true },
    { startupTrials: 10, disabled: true }, { startupTrials: 10, targetStep: 0 },
  ]) {
    expect(renderToStaticMarkup(<PlaybackControls {...base} {...props} />)).not.toContain("startup-shortcut");
  }
});
