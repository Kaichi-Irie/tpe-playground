import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ModelSettingsPanel } from "./ModelSettingsPanel";
import { applyOptunaPreset } from "./searchSettings";
import { twoParamDefaultModelSettings, twoParamSettings } from "./twoParamTpe";

function renderPanel(status?: string, props: Partial<React.ComponentProps<typeof ModelSettingsPanel>> = {}, settings = twoParamDefaultModelSettings) {
  return renderToStaticMarkup(
    <ModelSettingsPanel
      experiment={{ page: "play-3d", preset: "quadratic", mode: "multivariate", constraint: "none", settings }}
      defaultSettings={twoParamDefaultModelSettings}
      onChange={() => {}}
      seed={42}
      onNewSeed={() => {}}
      trialLimit={twoParamSettings.count}
      widths={[]}
      domainWidth={10}
      status={status}
      {...props}
    />,
  );
}

it("uses the supplied filling default independently of EI availability", () => {
  const settings = { ...twoParamDefaultModelSettings, infeasibleFilling: false };
  const disabledReset = /<button[^>]*disabled=""[^>]*aria-label="Reset model defaults"/;
  expect(renderPanel(undefined, { disableEi: true }, settings)).toMatch(disabledReset);
  const defaultSettings = { ...twoParamDefaultModelSettings, infeasibleFilling: true };
  expect(renderPanel(undefined, { defaultSettings }, settings)).not.toMatch(disabledReset);
  expect(renderPanel(undefined, { defaultSettings })).toMatch(disabledReset);
});

it("renders playback status between Settings and the live controls when provided", () => {
  const html = renderPanel("Random start");
  const settingsButton = html.indexOf(">Settings</button>");
  const status = html.indexOf('class="model-status"');
  const liveControls = html.indexOf('class="config live-model-controls');

  expect(settingsButton).toBeGreaterThanOrEqual(0);
  expect(status).toBeGreaterThan(settingsButton);
  expect(liveControls).toBeGreaterThan(status);
  expect(html.slice(status, liveControls)).toContain("Random start");
  expect(renderPanel()).not.toContain('class="model-status"');
});

it("shows live TPE values and moves the guide target to the closed Tune button", () => {
  const settings = { ...twoParamDefaultModelSettings, gamma: 0.25, bandwidth: 0.65 };
  const guided = { guideTuneTarget: true, guideTuneDescribedBy: "gamma-guide" };
  const closed = renderPanel(undefined, guided, settings);
  const drawerId = closed.match(/class="tune-toggle" aria-expanded="false" aria-controls="([^"]+)"/)?.[1];
  expect(drawerId).toBeTruthy();
  expect(closed).toContain('data-guide-target="true" aria-describedby="gamma-guide"');
  expect(closed).toContain('class="tune-summary">γ 25% · h 0.65</span>');
  expect(closed).toContain(`id="${drawerId}" class="tune-drawer">`);

  const open = renderPanel(undefined, { ...guided, tuneOpen: true }, { ...settings, bandwidthRule: "scott" });
  expect(open).toContain('class="tune-toggle" aria-expanded="true"');
  expect(open).toContain('class="tune-drawer" data-open="true"');
  expect(open).toContain('class="tune-summary">γ 25% · Scott</span>');
  expect(open).not.toContain('aria-describedby="gamma-guide"');
});

it("keeps dialog actions in the footer and the seed in Experiment", () => {
  const html = renderPanel();

  expect(html).toContain('data-sampler="tpe" class="model-controls"');
  const heading = html.match(/class="settings-dialog-heading">([\s\S]*?)<\/div>/)?.[1];
  expect(heading).toMatch(/^<h2[^>]*>Settings<\/h2><button[^>]*aria-label="Close settings"[^>]*>×<\/button>$/);

  const footer = html.match(/class="settings-dialog-footer">([\s\S]*?)<\/div>/)?.[1];
  expect(footer).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Reset model defaults"/);
  expect(footer).toContain('Share<span class="share-search-link-word"> link</span></button>');
  for (const text of ["Copy replay", "Copy settings", "View recorded trials"]) expect(footer).not.toContain(text);
  expect(html).toContain("Changing the problem or seed starts over. Rewinding discards later trials.");
  expect(html).toContain("Tuning this sampler affects future trials.");

  const experiment = html.match(/<legend>Experiment<\/legend>([\s\S]*?)<\/fieldset>/)?.[1];
  expect(experiment).toContain('<output aria-label="Search seed">42</output>');
  expect(experiment).toContain("New seed");

  const model = html.match(/<legend>Model<\/legend>([\s\S]*?)<\/fieldset>/)?.[1];
  expect(model).toContain('aria-label="About bandwidth rule"');
  expect(model).toContain("<strong>Scott</strong> scales with the group’s spread.");
  expect(model).toContain("gives full weight to the newest 25");
  expect(footer).toContain("Optuna 5.1’s TPESampler");

  const bandwidth = html.match(/aria-label="About bandwidth"[^>]*>ⓘ<\/button><span[^>]*role="tooltip"[^>]*>([\s\S]*?)<\/span><\/span>/)?.[1];
  expect(bandwidth).toContain("Dragging switches to the Constant rule.");

  const search = html.match(/<legend>Search<\/legend>([\s\S]*?)<\/fieldset>/)?.[1];
  expect(search).toContain("Startup trials");
  expect(search).toContain("Candidates");
  expect(search).not.toContain("Search seed");
});

it("marks only the guided slider as the coachmark target", () => {
  const html = renderToStaticMarkup(
    <ModelSettingsPanel
      experiment={{ page: "play-3d", preset: "quadratic", mode: "multivariate", constraint: "none", settings: twoParamDefaultModelSettings }}
      defaultSettings={twoParamDefaultModelSettings}
      onChange={() => {}}
      seed={42}
      onNewSeed={() => {}}
      trialLimit={twoParamSettings.count}
      widths={[]}
      domainWidth={10}
      guide={{ id: "gamma", describedBy: "play-guide-text-play-3d" }}
    />,
  );

  expect(html).toMatch(/<input id="gamma"[^>]*data-guide-target="true"[^>]*aria-describedby="play-guide-text-play-3d"/);
  const bandwidth = html.match(/<input id="bandwidth"[^>]*>/)?.[0];
  expect(bandwidth).toBeDefined();
  expect(bandwidth).not.toMatch(/data-guide-target|aria-describedby/);
});

it("explains candidate sampling and Good for constrained univariate searches", () => {
  const html = renderPanel(undefined, {
    experiment: { page: "play-3d", preset: "quadratic", mode: "univariate", constraint: "disk", settings: twoParamDefaultModelSettings },
    disableEi: true,
  });
  expect(html).toContain("For each coordinate, draw this many candidates from ℓ(x)");
  expect(html).toContain("When Good is empty, the prior acts as its only kernel.");
  expect(html).toContain("Infeasible filling adding the least-violating trials to open slots when enabled");
  expect(html).toContain("EI weights need an objective threshold");
  const unconstrained = renderPanel();
  expect(unconstrained).toContain("For each trial, draw this many candidates from ℓ(x)");
  expect(unconstrained).toContain("rounding up and keeping at least one trial in Bad.");
});

it("disables the Optuna preset when it matches and shows each coordinate's observation width range", () => {
  const settings = applyOptunaPreset({ bandwidth: 0.73 });
  const widths = [
    { label: "x₁", values: [4, 2, 3, 2] },
    { label: "x₂", values: [1, 3, 1, 2] },
  ];
  const html = renderPanel(undefined, { widths }, settings);
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Optuna preset<\/button>/);
  expect(html).toContain("x₁ 2.00–4.00 · x₂ 1.00–3.00");
  expect(html).toMatch(/<input id="bandwidth"[^>]*value="2.5"/);
  expect(renderPanel(undefined, {}, { ...settings, gamma: 0.2 }))
    .toMatch(/<button type="button">Optuna preset<\/button>/);
});

it("labels the Optuna bandwidth rule on one short line", () => {
  const html = renderPanel(undefined, { widths: [{ label: "x₁", values: [0.5, 1] }] }, applyOptunaPreset(twoParamDefaultModelSettings));
  expect(html).toContain('<option value="optuna" selected="">Optuna</option>');
  expect(html).toContain('<span class="bandwidth-mode">Optuna rule · Good KDE</span>');
  expect(html).not.toContain("Neighbor");
});
