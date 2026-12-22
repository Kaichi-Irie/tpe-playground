import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ReplayView } from "./ReplayView";
import type { Replay } from "./replay";

describe("ReplayView", () => {
  it("renders recorded values and a paused timeline at the end", () => {
    const replay: Replay = { page: "play-2d", preset: "multimodal", constraint: "none", runs: [{ id: "tpe", trials: [{ id: 1, x: 2, y: 3 }, { id: 2, x: 1, y: 2 }] }] };
    const html = renderToStaticMarkup(<ReplayView replay={replay} settingsHref="/settings" />);
    expect(html).toContain("Recorded trials");
    expect(html).toContain('aria-valuetext="Trial 2 of 2"');
    expect(html).toContain("<polyline");
    expect(html).toContain("Best so far · <strong>2.000");
    expect(html).toContain('href="/settings"');
    expect(html).toContain("Replay</button>");
  });
  it("excludes infeasible trials from the best", () => {
    const replay: Replay = { page: "play-3d", preset: "quadratic", constraint: "disk", runs: [{ id: "random", trials: [{ id: 1, x1: 1, x2: 2, value: 0, constraints: [1], violation: 1 }] }] };
    const html = renderToStaticMarkup(<ReplayView replay={replay} settingsHref="/" />);
    expect(html).toContain("Infeasible");
    expect(html).toContain("Small disk");
    expect(html).toContain('stroke-dasharray="4 2"');
    expect(html).toContain("Best feasible · <strong>—");
  });
});
