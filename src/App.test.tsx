import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import App from "./App";
import { TopBar } from "./TopBar";
import { defaults, trialLimit } from "./oneParamTpe";
import { gpDefaults } from "./gpSettings";
import * as gp from "./oneParamGp";
import * as playback from "./playback";
import * as plotSize from "./usePlotSize";
import * as playOverlays from "./usePlayOverlays";

it("opens a direct 3D link without suspending or initializing the hidden 2D workspace", () => {
  const html = renderToStaticMarkup(<App initialRoute={{ page: "play-3d", share: new URLSearchParams("sampler=gp") }} />);
  expect(html).toContain('class="scene-canvas-play-3d"');
  expect(html).toContain("Interactive 3D objective and GP view");
  expect(html).not.toContain("visual-workspace play-2d");
  expect(html).not.toContain("Suspense");
});

it.each([
  ["play-3d", "Play 3D", "#play-3d"],
  ["play-2d", "Play 2D", "#play-2d"],
  ["lab", "Lab", "#lab"],
  ["about", "About", "#about"],
] as const)("renders short navigation names without input counts on %s", (page, label, href) => {
  const html = renderToStaticMarkup(<TopBar page={page} dark={false} onThemeChange={() => {}} actionSlot={null} />);
  const tabs = html.match(/<nav class="app-tabs" aria-label="Pages">(.*?)<\/nav>/)?.[1] ?? "";
  const menu = html.match(/id="page-picker-menu"[^>]*><nav aria-label="Pages">(.*?)<\/nav>/)?.[1] ?? "";

  expect(html).not.toContain("page-inputs");
  expect(html).not.toContain("1 input");
  expect(html).not.toContain("2 inputs");
  expect(html).toContain(`<button class="page-picker" popoverTarget="page-picker-menu" aria-label="Pages: ${label}"><span>${label}</span><span aria-hidden="true">⌄</span></button>`);
  for (const nav of [tabs, menu]) {
    expect(nav.match(/aria-current="page"/g)).toHaveLength(1);
    expect(nav).toContain(`href="${href}" aria-current="page">${label}<span class="page-check" aria-hidden="true">✓</span></a>`);
    expect(Array.from(nav.matchAll(/<a href="([^"]+)"[^>]*>([^<]+)<span class="page-check"/g), ([, target, text]) => [target, text])).toEqual([
      ["#play-3d", "Play 3D"],
      ["#play-2d", "Play 2D"],
      ["#lab", "Lab"],
      ["#about", "About"],
    ]);
  }
});

it.each(["play-2d", "play-3d", "lab"] as const)("includes the source link in the %s page picker", (page) => {
  const html = renderToStaticMarkup(<TopBar page={page} dark={false} onThemeChange={() => {}} actionSlot={null} />);
  expect(html).toMatch(/id="page-picker-menu"[^>]*><nav[^>]*>.*<\/nav><a class="source-link" href="https:\/\/github\.com\/Kaichi-Irie\/tpe-playground"/);
});

it("suppresses the Play 2D coachmark while an overlay is open", () => {
  const useOverlays = playOverlays.usePlayOverlays;
  const spy = vi.spyOn(playOverlays, "usePlayOverlays").mockImplementation(() => ({
    ...useOverlays(), suppressGuide: true,
  }));
  try {
    const html = renderToStaticMarkup(<App initialRoute={{ page: "play-2d", share: null }} />);
    expect(html).not.toContain("play-guide-text-play-2d");
    expect(html).not.toContain("data-guide-target");
  } finally {
    spy.mockRestore();
  }
});

it("keeps a single Play overlay open even when native details reports its close late", () => {
  const { nextPlayOverlay } = playOverlays;
  let active = nextPlayOverlay(null, "tune", true);
  expect(active).toBe("tune");
  active = nextPlayOverlay(active, "performance", true);
  expect(active).toBe("performance");
  active = nextPlayOverlay(active, "tune", true);
  expect(active).toBe("tune");
  active = nextPlayOverlay(active, "performance", false);
  expect(active).toBe("tune");
});

it("renders the density explorer with playback controls and an empty initial history", () => {
  const html = renderToStaticMarkup(<App initialRoute={{ page: "play-2d", share: null }} />);
  expect(html).toContain("About TPE Playground");
  expect(html).toContain('href="#lab"');
  expect(html).toContain('href="#play-2d" aria-current="page">Play 2D<span class="page-check" aria-hidden="true">✓</span></a>');
  expect(html).toContain(`href="#play-3d" aria-label="TPE Playground"`);
  expect(html).toContain('href="#play-3d">Play 3D<span class="page-check" aria-hidden="true"></span></a>');
  expect(html).toMatch(/<header\b[^>]*>.*<a class="source-link" href="https:\/\/github\.com\/Kaichi-Irie\/tpe-playground" target="_blank" rel="noopener" aria-label="View source code on GitHub \(opens in a new tab\)"[^>]*><svg\b[^>]*aria-hidden="true"[^>]*><path\b[^>]*><\/path><\/svg><\/a>/);
  expect(html).not.toContain('href="#explain"');
  expect(html).toContain("Minimize f(x)");
  expect(html).not.toContain("TPE density explorer");
  expect(html).not.toContain("Changes restart the search");
  expect(html).toContain("About Multimodal preset");
  expect(html).toContain("Probability density");
  expect(html).toContain("Acquisition");
  expect(html).toContain('class="layer acquisition" aria-pressed="false"');
  expect(html).not.toContain('aria-label="Plot view"');
  expect(html).toContain("Horizontal gray dashes: good/bad split");
  expect(html).toContain("Vertical gray dashes: next evaluation");
  expect(html).not.toContain('class="point ');
  expect(html).toContain("KDEs appear after 2 observations.");
  expect(html).not.toContain("Hover, tap, or focus a point to inspect a trial.");
  expect(html).toContain('<div class="plot-inspection" data-selected="false" aria-live="polite"></div>');
  expect(html).toContain("Next trial");
  expect(html).not.toContain("Run to end");
  expect(html).toContain('aria-label="Trial progress"');
  expect(html).toMatch(/<button type="button" class="playback-speed" aria-label="Playback speed: 1x"[^>]*><span class="speed-gauge" aria-hidden="true">››<\/span><span aria-hidden="true">1×<\/span><\/button>/);
  expect(html).toContain("/ 200");
  expect(html).toContain("Previous trial");
  expect(html).toMatch(/<button class="play" aria-label="Play"[^>]*data-guide-target="true"[^>]*aria-describedby="play-guide-text-play-2d"/);
  expect(html).toContain('<p id="play-guide-text-play-2d">Press Play, or step forward with →, to evaluate trials one at a time.</p>');
  expect(html).toContain("Switch to light theme");
  expect(html).toContain("Uniform");
  expect(html).toContain("Recency");
  expect(html).toContain("EI weights");
  expect(html).toContain('id="weights"');
  expect(html).toContain('id="bandwidth-rule"');
  expect(html).toContain("Scott");
  expect(html).not.toContain("Silverman");
  expect(html).toContain("Dragging switches to the Constant rule.");
  expect(html).toContain("Gaussian prior");
  expect(html).toContain("About Gaussian prior");
  expect(html).toContain("↻ New seed");
  expect(html).toContain("<h3>Random start · 1 / 10</h3>");
  expect(html).toMatch(/role="tooltip"[^>]*>Initial random exploration · 1 \/ 10\. Uniform random draw/);
  expect(html).toMatch(/class="model-controls">.*class="model-status" aria-live="polite">.*class="stats"><span class="good-text"><strong>0<\/strong> good<\/span><span class="bad-text"><strong>0<\/strong> bad/);
  expect(html).not.toContain('class="canvas-status"');
  expect(html).toContain("Next x =");
  expect(html).toContain("Uniform random draw until TPE starts at trial 11.");
  expect(html).toContain('<a href="https://github.com/Kaichi-Irie/tpe-playground">View the playground’s source code on GitHub</a>');
});

it("defers the comparison chart until Performance opens", () => {
  const html = renderToStaticMarkup(<App initialRoute={{ page: "play-2d", share: null }} />);
  expect(html).toContain("Performance");
  expect(html).not.toContain("comparison-scoreboard");
  expect(html).not.toContain("Comparison metric");
  expect(html).toContain("settings-dialog");
  expect(html).toContain("How to read this plot");
});

it("renders the About guide with four headings, algorithm rows, and reading links", () => {
  const html = renderToStaticMarkup(<App initialRoute={{ page: "about", share: null }} />);
  const article = html.match(/<article\b[^>]*class="about-page"[^>]*>[\s\S]*?<\/article>/)?.[0] ?? "";

  expect(article).toMatch(/^<article\b[^>]* aria-label="About"><figure class="tpe-mascot">/);
  expect(article).toContain('<a href="#lab">Lab</a>');
  expect(article).toContain('<a href="#play-2d">Play 2D</a>');
  expect(article).toContain('<a href="#play-3d">Play 3D</a>');
  expect(article).toContain("Run TPE, GP, or Random on one-dimensional objectives.");
  expect(article).toContain("Run TPE, GP, CMA-ES, or Random on two-dimensional surfaces.");
  expect(article).toContain("<strong>joint</strong>");
  expect(article).toContain("<strong>Settings → Share link</strong>");
  expect(article).toContain('aria-labelledby="algorithms-heading"');
  expect(Array.from(article.matchAll(/<th scope="row">([^<]+)/g), ([, method]) => method)).toEqual([
    "TPE", "GP (Gaussian process)", "CMA-ES", "Random search",
  ]);
  expect(article).not.toContain("Copy replay");
  expect(article).not.toContain("Copy settings");
  expect(article).toContain('<a href="https://github.com/Kaichi-Irie/tpe-playground">View the playground’s source code on GitHub</a>');
  const references = article.match(/id="references-heading">References<\/h2><ol>(.*?)<\/ol>/)?.[1] ?? "";
  expect(Array.from(references.matchAll(/<a href="([^"]+)"/g), ([, href]) => href)).toEqual([
    "https://proceedings.neurips.cc/paper/2011/hash/86e8f7ab32cfd12577bc2619bc635690-Abstract.html",
    "https://arxiv.org/abs/1907.10902",
    "https://arxiv.org/abs/2304.11127",
    "https://ijcai.org/proceedings/2023/486",
    "https://arxiv.org/abs/2606.09889",
    "https://gaussianprocess.org/gpml/",
    "https://arxiv.org/abs/1604.00772",
  ]);
  expect(article).not.toMatch(/<h3\b/);
  expect(Array.from(article.matchAll(/<h2\b[^>]*>(.*?)<\/h2>/g), ([, heading]) => heading)).toEqual([
    "About TPE Playground",
    "Algorithms",
    "Explore the playground",
    "References",
  ]);
});

it("starts a shared Play 2D search at trial zero with the linked settings", () => {
  const initialRoute = { page: "play-2d", share: new URLSearchParams("preset=quadratic&seed=0&startupTrials=2&gamma=0.15&constraint=disk") } as const;
  const html = renderToStaticMarkup(<App initialRoute={initialRoute} />);
  expect(html).toContain("Trial 0 / 200");
  expect(html).toContain("<h3>Random start · 1 / 2</h3>");
  expect(html).toMatch(/role="tooltip"[^>]*>Initial random exploration · 1 \/ 2\./);
  expect(html).toContain('value="quadratic" selected=""');
  expect(html).toContain('aria-label="Search seed">0</output>');
  expect(html).toContain('aria-valuetext="15 percent"');
  expect(html).toContain('Share<span class="share-search-link-word"> link</span>');
  expect(html).not.toContain("Copy replay");
  expect(html.replace(/<article\b[^>]*class="about-page"[\s\S]*?<\/article>/, "")).not.toContain("Infeasible filling");
});

it("describes Replay at the end of a search", () => {
  const completed = playback.movePlayback(playback.emptyPlayback(), trialLimit, 0, 1, { ...defaults, startupTrials: trialLimit });
  const initialPlayback = vi.spyOn(playback, "emptyPlayback").mockReturnValueOnce(completed);
  try {
    const html = renderToStaticMarkup(<App initialRoute={{ page: "play-2d", share: null }} />);
    expect(html).toContain("Replay reruns the search from trial 0 with the current settings.");
  } finally {
    initialPlayback.mockRestore();
  }
});

it.each([380, 800])("mentions candidate ticks only when shown at plot width %i", (width) => {
  const started = playback.movePlayback(playback.emptyPlayback(), 2, 0, 1, { ...defaults, startupTrials: 2 });
  const initialPlayback = vi.spyOn(playback, "emptyPlayback").mockReturnValueOnce(started);
  const size = vi.spyOn(plotSize, "usePlotSize").mockReturnValueOnce({ ref: { current: null }, width, height: 300, typeScale: 1, measured: true });
  try {
    const html = renderToStaticMarkup(<App initialRoute={{ page: "play-2d", share: new URLSearchParams("startupTrials=2") }} />);
    const hasTicks = width >= 600;
    expect(html.includes('class="candidate-tick"')).toBe(hasTicks);
    expect(html.includes("Gray ticks: sampled candidates")).toBe(hasTicks);
    expect(html.includes("Gray ticks show candidates.")).toBe(hasTicks);
    expect(html).toContain("The dashed line marks the pick.");
  } finally {
    size.mockRestore();
    initialPlayback.mockRestore();
  }
});

it("renders GP settings at trial zero when opening a GP link", () => {
  const html = renderToStaticMarkup(<App initialRoute={{ page: "play-2d", share: new URLSearchParams("sampler=gp&gp=optuna") }} />);
  expect(html).toContain('aria-pressed="true">GP</button>');
  expect(html).toContain("Explore ξ");
  expect(html).toContain("Random start · 1 / 10");
  expect(html).not.toContain('class="gp-mean-line"');
});

it("shows the GP posterior after stepping and uses live exploration for the next point", () => {
  const settings = { ...gpDefaults, startupTrials: 2 };
  const observed = gp.moveOneParamGpPlayback(gp.emptyOneParamGpPlayback(), 2, 42, settings, "multimodal");
  const initialPlayback = vi.spyOn(gp, "emptyOneParamGpPlayback").mockReturnValue(observed);
  try {
    const render = (beta: number) => renderToStaticMarkup(<App initialRoute={{
      page: "play-2d", share: new URLSearchParams(`sampler=gp&startupTrials=2&beta=${beta}`),
    }} />);
    const exploring = render(2);
    const exploiting = render(0);
    for (const layer of ["gp-band-outer", "gp-band-inner", "gp-mean-line", "gp-acq-line"]) {
      expect(exploring).toContain(`class="${layer}"`);
    }
    expect(exploring.match(/class="gp-sample-line"/g)).toHaveLength(4);
    expect(exploring.match(/class="point gp-point"/g)).toHaveLength(2);
    expect(exploring).toContain("Explore β");
    expect(exploring).toContain("UCB ↑");
    expect(exploring.match(/Next x = [-.\d]+/)?.[0]).not.toBe(exploiting.match(/Next x = [-.\d]+/)?.[0]);
  } finally {
    initialPlayback.mockRestore();
  }
});

it("opens the two-input playground paused after ten evaluated startup trials", () => {
  const html = renderToStaticMarkup(<App />);
  expect(html).toContain('href="#play-3d" aria-current="page">Play 3D<span class="page-check" aria-hidden="true">✓</span></a>');
  expect(html).toContain('aria-label="Pages: Play 3D"');
  expect(html).toContain('aria-label="Trial 10 / 200"');
  expect(html).toMatch(/<button class="play" aria-label="Play"/);
  expect(html.match(/class="observation-target-play-3d"/g)).toHaveLength(10);
  expect(html).toContain("TPE proposal · trial 11. Drew 24 candidates from ℓ(x) and picked the highest ℓ(x)/g(x).");
  expect(html).toContain("<span>TPE · trial 11</span>");
  expect(html).not.toContain("Try 10 trials");
  expect(html).not.toContain("startup-shortcut");
  expect(html).not.toContain("visual-workspace play-2d");
});

it.each(["", "seed=42"])("starts explicit Play 3D settings (%s) at trial zero with the startup shortcut", (query) => {
  const html = renderToStaticMarkup(<App initialRoute={{ page: "play-3d", share: new URLSearchParams(query) }} />);
  expect(html).toContain('aria-label="Trial 0 / 200"');
  expect(html).toContain("Try 10 trials");
  expect(html).not.toContain('class="observation-target-play-3d"');
});

it("opens shared Play 2D with Random", () => {
  const html = renderToStaticMarkup(<App initialRoute={{ page: "play-2d", share: new URLSearchParams("sampler=random") }} />);
  expect(html).toMatch(/aria-pressed="true"[^>]*>Random<\/button>/);
  expect(html).toContain("Random · trial 1");
  const legend = html.match(/<div class="legend random-legend"[^>]*>(.*?)<\/div>/)?.[1] ?? "";
  expect(legend.match(/<button /g)).toHaveLength(2);
  expect(legend).toContain("Objective f(x)");
  expect(legend).toContain("Observations");
  for (const text of ["Good KDE", "Probability density", "Reset model defaults", "Optuna preset"]) expect(html).not.toContain(text);
  expect(html).toContain('Share<span class="share-search-link-word"> link</span>');
});

it("keeps the default Play 2D visit at trial zero", () => {
  const html = renderToStaticMarkup(<App initialRoute={{ page: "play-2d", share: null }} />);
  expect(html).toContain("Trial 0 / 200");
  expect(html).not.toContain("Trial 10 / 200");
});

it.each(["sampler=random", "sampler=cmaes", "sampler=gp&constraint=disk", "startupTrials=200"])("omits the shortcut for %s", (params) => {
  const html = renderToStaticMarkup(<App initialRoute={{ page: "play-3d", share: new URLSearchParams(params) }} />);
  expect(html).not.toContain("startup-shortcut");
});

it.each(["play-2d", "play-3d"] as const)("opens old %s replay links as live searches", (page) => {
  const baseline = renderToStaticMarkup(<App initialRoute={{ page, share: new URLSearchParams("preset=quadratic&seed=7&gamma=0.15") }} />);
  for (const replay of ["replay=1.AAAA", "replay=1.incomplete", "replay=", "replay=1.a&replay=1.b"]) {
    const share = new URLSearchParams(`preset=quadratic&seed=7&gamma=0.15&${replay}`);
    const html = renderToStaticMarkup(<App initialRoute={{ page, share }} />);
    expect(html).toBe(baseline);
    expect(html).toContain("Trial 0 / 200");
    expect(html).toContain('value="quadratic" selected=""');
    expect(html).toContain('aria-valuetext="15 percent"');
    expect(html).toContain(">7</output>");
    expect(html).not.toContain("Unable to open replay");
    expect(html).not.toContain("View recorded trials");
  }
});
