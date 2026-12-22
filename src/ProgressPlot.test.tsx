import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { InputHTMLAttributes, KeyboardEvent, ReactElement, Ref } from "react";
import { ProgressPlot, type ProgressSeries } from "./ProgressPlot";
import { findElements, renderStatefully } from "./testRender";

vi.mock("react", { spy: true });

type PlotProps = Parameters<typeof ProgressPlot>[0];

const tpe: ProgressSeries = { id: "tpe", role: "current", label: "TPE", values: [4, 2, 1], colorToken: "--sampler-tpe", colorName: "blue", line: "solid" };
const gp: ProgressSeries = { id: "gp", role: "comparison", label: "GP", values: [7, 3, 2], colorToken: "--sampler-gp", colorName: "purple", line: "solid" };
const random: ProgressSeries = { id: "random", role: "comparison", label: "Random", values: [5, 3, 2], colorToken: "--sampler-random", colorName: "gray", line: "dashed" };
const alternate: ProgressSeries = { id: "alternate-filling", role: "alternate", label: "Filling off", values: [6, 4, 3], colorToken: "--acquisition", colorName: "purple", line: "dotted" };

const plot = (series: readonly ProgressSeries[], props: Partial<PlotProps> = {}) =>
  <ProgressPlot title="Best so far" definition="Gap to the optimum." series={series} {...props} />;
const markup = (series: readonly ProgressSeries[], props?: Partial<PlotProps>) => renderToStaticMarkup(plot(series, props));
const stateful = (props: () => Partial<PlotProps> & Pick<PlotProps, "series">) =>
  renderStatefully(() => ProgressPlot({ title: "Progress", definition: "", ...props() }));

/** Props of every element of `type` whose class list includes `className`, in document order. */
function marks(tree: ReactElement, type: string, className?: string) {
  return findElements(tree, (element) => element.type === type && (className === undefined || (element.props.className ?? "").split(" ").includes(className)))
    .map(({ props }) => props as Record<string, unknown>);
}
const endpoints = (tree: ReactElement) => marks(tree, "circle", "progress-point").filter(({ className }) => className === "progress-point");
const seriesIds = (props: readonly Record<string, unknown>[]) => props.map((item) => item["data-series-id"]);
const rows = (html: string) => html.match(/<tr data-series-id.*?<\/tr>/g) ?? [];
const cells = (row = "") => [...row.matchAll(/<td class="comparison-num">([^<]*)<\/td>/g)].map(([, text]) => text);

const scrub = (tree: ReactElement) => marks(tree, "input", "comparison-scrub")[0] as InputHTMLAttributes<HTMLInputElement>;
const pinWithKeyboard = (tree: ReactElement, trial: number) =>
  (scrub(tree).onChange as unknown as (event: unknown) => void)({ target: { value: String(trial) } });
// This position maps to trial 2 on the default 720px chart with a ten-trial axis.
const pinTrial2WithPointer = (tree: ReactElement) =>
  (marks(tree, "svg")[0].onClick as (event: unknown) => void)({
    clientX: 125.8, clientY: 100,
    currentTarget: { getScreenCTM: () => null, getBoundingClientRect: () => ({ left: 0, top: 0, width: 720, height: 400 }) },
  });

describe("ProgressPlot series", () => {
  const all = [tpe, alternate, gp, random];

  it("lists series in legend order and paints them in reverse", () => {
    const tree = stateful(() => ({ series: all }))();
    const legend = ["tpe", "alternate-filling", "gp", "random"];
    const painted = [...legend].reverse();
    expect(seriesIds(marks(tree, "tr").filter((row) => "data-series-id" in row))).toEqual(legend);
    expect(seriesIds(marks(tree, "path"))).toEqual(painted);
    expect(seriesIds(endpoints(tree))).toEqual(painted);
  });

  it("draws every role with its color, line style and radius", () => {
    const render = stateful(() => ({ series: all }));
    const tree = render();
    expect(marks(tree, "path", "progress-line").map((path) => [path["data-role"], path["data-line"], path.style])).toEqual([
      ["comparison", "dashed", { "--series-color": "var(--sampler-random)" }],
      ["comparison", "solid", { "--series-color": "var(--sampler-gp)" }],
      ["alternate", "dotted", { "--series-color": "var(--acquisition)" }],
      ["current", "solid", { "--series-color": "var(--sampler-tpe)" }],
    ]);
    expect(endpoints(tree).map(({ r }) => r)).toEqual([4, 4, 4, 3]);
    pinWithKeyboard(tree, 2);
    const inspected = marks(render(), "circle", "comparison-inspect-point");
    expect(inspected.map(({ r }) => r)).toEqual([5.5, 5.5, 5.5, 4.5]);
    expect(seriesIds(inspected)).toEqual(["random", "gp", "alternate-filling", "tpe"]);
    const html = markup(all);
    expect(rows(html).map((row) => row.match(/data-line="(\w+)"/)?.[1])).toEqual(["solid", "dotted", "solid", "dashed"]);
    expect(rows(html)[0]).toContain('style="--series-color:var(--sampler-tpe)"');
  });

  it("marks the current row and the best metric", () => {
    const html = markup(all);
    const [current, ...others] = rows(html);
    expect(current).toContain('data-current="true" data-best="true"');
    expect(current).toContain('TPE<span class="comparison-viewing-tag">Viewing</span>');
    for (const row of others) expect(row).not.toMatch(/data-current|data-best|Viewing/);
    // A single run has nothing to beat.
    expect(markup([tpe])).not.toContain("data-best");
  });

  it.each([
    { series: [tpe], title: "TPE", lines: "TPE is solid blue." },
    { series: [tpe, random], title: "TPE versus Random", lines: "TPE is solid blue. Random is dashed gray." },
    { series: [tpe, alternate], title: "TPE, Filling off", lines: "TPE is solid blue. Filling off is dotted purple." },
    { series: [tpe, gp, random], title: "TPE, GP, Random", lines: "TPE is solid blue. GP is solid purple. Random is dashed gray." },
  ])("titles and describes $title", ({ series, title, lines }) => {
    const html = markup(series);
    expect(html).toContain('<section class="progress-panel" aria-label="Best so far">');
    expect(html).toContain('aria-label="Best so far values"');
    expect(html).toContain(`role="img" aria-label="Best so far: ${title}"`);
    expect(html).toContain(`<title>Best so far: ${title}</title>`);
    expect(html).toContain(`Gap to the optimum. Shown through trial 3 on a logarithmic vertical axis. The horizontal axis spans trials 1 to 10 and adjusts in blocks of 10. ${lines}</desc>`);
  });

  it("prompts for playback before the first trial", () => {
    const empty = [tpe, random].map((item) => ({ ...item, values: [], bestValues: [], feasibleCounts: [] }));
    const html = markup(empty);
    expect(html).toContain("Shown through trial 0");
    expect(html).toContain("Play or step forward");
    expect(html).toContain("to compare progress.");
    expect(rows(html).map(cells)).toEqual([["—", "—", "0 / 0"], ["—", "—", "0 / 0"]]);
    expect(html).not.toMatch(/<path|<circle|comparison-scrub/);
  });

  it("describes and draws the infeasible prefix at infinity", () => {
    const html = markup([
      { ...tpe, values: [null, null, 1], bestValues: [null, null, 3], feasibleCounts: [0, 0, 1] },
      { ...random, values: [null, null, null], bestValues: [null, null, null], feasibleCounts: [0, 0, 0] },
    ]);
    expect(html).toContain("∞ marks trials before each run found its first feasible point.");
    expect(html).toContain(">∞</text>");
    expect(html).toContain("Feasible</th>");
    expect(rows(html).map(cells)).toEqual([["3.000", "1.000", "1 / 3"], ["—", "∞", "0 / 3"]]);
    expect(markup([tpe])).not.toContain("∞");
  });

  it("keeps the row of an unavailable alternate run without drawing it", () => {
    const tree = stateful(() => ({ series: [tpe, { ...alternate, values: [], bestValues: [], feasibleCounts: [] }, random] }))();
    expect(seriesIds(marks(tree, "path"))).toEqual(["random", "tpe"]);
    expect(seriesIds(endpoints(tree))).toEqual(["random", "tpe"]);
    const row = rows(renderToStaticMarkup(tree))[1];
    expect(row).toContain("Filling off");
    expect(cells(row)).toEqual(["—", "—", "—"]);
  });

  it("renders line and step curves with their numeric metrics", () => {
    const series = [{ ...tpe, values: [2, 1], bestValues: [4, 4] }, { ...random, values: [3, 2], bestValues: [5, 5] }];
    const currentPath = (curve: "line" | "step") => marks(stateful(() => ({ series, curve }))(), "path").at(-1)!.d;
    expect(currentPath("line")).toMatch(/^M[\d.,]+ L[\d.,]+$/);
    expect(currentPath("step")).toMatch(/^M[\d.,]+ H[\d.]+ V[\d.]+$/);
    const line = markup(series, { curve: "line" });
    expect(line).toContain("<th>Avg regret</th>");
    expect(rows(line).map(cells)).toEqual([["4.000", "1.000"], ["5.000", "2.000"]]);
    expect(markup(series)).toContain("<th>Gap</th>");
    expect(markup(series, { metricLabel: "Rel. gap" })).toContain("<th>Rel. gap</th>");
  });

  it("shows small signed best values in the scoreboard", () => {
    expect(cells(rows(markup([{ ...tpe, values: [1], bestValues: [-0.00001] }]))[0])[0]).toBe("-1.0e-5");
  });

  it("fits the log axis to the displayed series and expands it when smaller values appear", () => {
    const axis = (values: number[]) => markup([{ ...tpe, values }, { ...random, values: [3, 2] }]);
    const early = axis([0.4, 0.2]);
    expect(early).toContain(">1e-1</text>");
    expect(early).toContain(">1e+1</text>");
    expect(early).not.toContain("1e-12");
    expect(axis([0.4, 0.2, 0.0003])).toContain(">1e-4</text>");
    const zero = axis([0.4, 0]);
    expect(zero).toContain(">≤ 1e-2</text>");
    expect(zero).not.toMatch(/NaN|Infinity/);
  });
});

describe("ProgressPlot focus", () => {
  // Commits refs as React does: detach the previous buttons, attach the new ones, then run layout effects.
  function focusHarness(series: () => readonly ProgressSeries[]) {
    const render = stateful(() => ({ series: series() }));
    const focused: string[] = [];
    let attached: ((element: HTMLButtonElement | null) => void)[] = [];
    const commit = () => {
      const buttons = marks(render(), "button", "comparison-focus-button");
      attached.forEach((ref) => ref(null));
      attached = buttons.map(({ ref, title }) => {
        const attach = ref as Extract<Ref<HTMLButtonElement>, (...args: never[]) => unknown>;
        attach({ focus: () => focused.push(String(title)) } as unknown as HTMLButtonElement);
        return attach;
      });
      render.flushLayoutEffects();
      return buttons;
    };
    const click = (label: string) => {
      const button = commit().find(({ title }) => title === `Switch main view to ${label}`);
      if (!button) throw new Error(`Could not find the ${label} row button`);
      (button.onClick as () => void)();
      commit();
    };
    return { click, commit, focused };
  }

  const run = (item: ProgressSeries, role: "current" | "comparison", onSelect: () => void): ProgressSeries =>
    ({ ...item, role, onSelect: role === "current" ? undefined : onSelect });

  it("moves focus to the previous main view when two runs swap", () => {
    let current = "tpe";
    const { click, commit, focused } = focusHarness(() => {
      const pair = current === "tpe" ? [tpe, gp] : [gp, tpe];
      return pair.map((item, index) => run(item, index === 0 ? "current" : "comparison", () => { current = item.id; }));
    });
    commit();
    expect(focused).toEqual([]);
    click("GP");
    expect(focused).toEqual(["Switch main view to TPE"]);
    click("TPE");
    expect(focused).toEqual(["Switch main view to TPE", "Switch main view to GP"]);
    // Focus moves once per swap.
    commit();
    expect(focused).toHaveLength(2);
  });

  it("keeps focus on the swapped run when the alternate row disappears and returns", () => {
    let current = "tpe";
    const select = (id: string) => () => { current = id; };
    const { click, focused } = focusHarness(() => current === "tpe"
      ? [run(tpe, "current", select("tpe")), alternate, run(random, "comparison", select("random"))]
      : [run(random, "current", select("random")), run(tpe, "comparison", select("tpe"))]);
    click("Random");
    expect(focused).toEqual(["Switch main view to TPE"]);
    click("TPE");
    expect(focused).toEqual(["Switch main view to TPE", "Switch main view to Random"]);
  });

  it("offers described buttons only for selectable rows", () => {
    const html = markup([tpe, alternate, { ...random, onSelect: () => {} }]);
    expect(html.match(/class="comparison-focus-button"/g)).toHaveLength(1);
    expect(rows(html)[2]).toMatch(/<button type="button" class="comparison-focus-button" aria-describedby="([^"]+)-switch-hint" title="Switch main view to Random">/);
    expect(html).toContain("Switch main view to this sampler");
    const plain = markup([tpe, alternate, random]);
    expect(plain).not.toMatch(/comparison-focus-button|switch-hint/);
  });
});

describe("ProgressPlot inspection", () => {
  const truncated = (series: readonly ProgressSeries[], step: number) =>
    series.map((item) => ({ ...item, values: [...item.values, 0.5].slice(0, step) }));

  for (const series of [[tpe, random], [tpe, alternate, random]]) {
    for (const input of ["keyboard", "pointer"] as const) {
      it(`clears a ${input} pin when ${series.length} runs reset or rewind past it`, () => {
        let step = 3;
        const render = stateful(() => ({ series: truncated(series, step), onSeek: () => {} }));
        const html = () => renderToStaticMarkup(render());
        const pin = () => {
          if (input === "keyboard") pinWithKeyboard(render(), 2);
          else pinTrial2WithPointer(render());
          expect(html()).toContain("Rewind to trial 2");
        };
        pin();
        step = 4;
        expect(html()).toContain("Rewind to trial 2");
        step = 0;
        expect(html()).not.toContain("Rewind to trial 2");
        step = 3;
        expect(html()).not.toContain("comparison-inspect-line");
        expect(html()).not.toContain("Rewind to trial 2");
        pin();
        // The pinned trial is now the latest one, so there is nothing to rewind.
        step = 2;
        expect(html()).toContain('aria-label="Clear pinned trial"');
        expect(html()).not.toContain("Rewind to trial 2");
        step = 1;
        expect(html()).not.toContain('aria-label="Clear pinned trial"');
        step = 3;
        expect(html()).not.toContain("comparison-inspect-line");
        expect(html()).not.toContain("Rewind to trial 2");
      });
    }
  }

  it("shows the pinned trial, rewinds to it and clears it with Escape", () => {
    const onSeek = vi.fn();
    const render = stateful(() => ({ series: [{ ...tpe, bestValues: [8, 6, 4] }, random], onSeek }));
    const latest = endpoints(render()).at(-1)!;
    pinWithKeyboard(render(), 2);
    const tree = render();
    expect(cells(rows(renderToStaticMarkup(tree))[0])).toEqual(["6.000", "2.000"]);
    const line = marks(tree, "line", "comparison-inspect-line")[0];
    const inspected = marks(tree, "circle", "comparison-inspect-point").at(-1)!;
    expect(inspected.cx).toBe(line.x1);
    expect(inspected.cx).toBeLessThan(latest.cx as number);
    expect(inspected.cy).toBeLessThan(latest.cy as number);
    expect(endpoints(tree).at(-1)).toMatchObject({ cx: latest.cx, cy: latest.cy });

    (marks(tree, "button", "comparison-rewind")[0].onClick as () => void)();
    expect(onSeek).toHaveBeenCalledExactlyOnceWith(2);
    expect(renderToStaticMarkup(render())).not.toContain("comparison-inspect-line");

    const preventDefault = vi.fn();
    const escape = () => scrub(render()).onKeyDown?.({ key: "Escape", preventDefault } as unknown as KeyboardEvent<HTMLInputElement>);
    escape();
    expect(preventDefault).not.toHaveBeenCalled();
    pinWithKeyboard(render(), 1);
    expect(renderToStaticMarkup(render())).toContain("comparison-inspect-line");
    escape();
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(renderToStaticMarkup(render())).not.toContain("comparison-inspect-line");
  });

  it("unpins when the pinned trial or its clear button is clicked", () => {
    const render = stateful(() => ({ series: [tpe, random] }));
    const pinned = () => marks(render(), "div", "is-pinned").length === 1;
    pinTrial2WithPointer(render());
    expect(pinned()).toBe(true);
    pinTrial2WithPointer(render());
    expect(pinned()).toBe(false);
    pinTrial2WithPointer(render());
    (marks(render(), "button", "comparison-unpin")[0].onClick as () => void)();
    expect(pinned()).toBe(false);
  });
});
