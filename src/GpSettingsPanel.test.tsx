import { renderToStaticMarkup } from "react-dom/server";
import type { ChangeEvent, ReactElement } from "react";
import { expect, it, vi } from "vitest";
import { applyOptunaGpPreset, gpDefaults, type GpSettings } from "./gpSettings";
import { GpSettingsPanel } from "./GpSettingsPanel";
import type { SamplerSettingsShell } from "./SamplerSettingsShell";

function renderPanel(settings: GpSettings = gpDefaults, onChange = vi.fn()) {
  let shell!: ReactElement<React.ComponentProps<typeof SamplerSettingsShell>>;
  function Capture() {
    shell = GpSettingsPanel({
      experiment: { page: "play-2d", preset: "multimodal", sampler: "gp", gpSettings: settings },
      resolvedLengthScale: 2.75, onChange, seed: 42, onNewSeed: () => {}, trialLimit: 200,
    });
    return shell;
  }
  const html = renderToStaticMarkup(<Capture />);
  return { html, shell: shell.props, onChange };
}

it("renders the shared settings dialog with GP model and search controls", () => {
  const { html } = renderPanel();
  for (const text of ["GP model", "Kernel", "Matérn 5/2", "RBF", "Acquisition", "UCB (LCB)", "EI (Expected Improvement)", "Length scale rule", "Auto (MLE)", "Observation noise σₙ", "Startup trials", "Search seed", "Optuna preset", "Share", "LogEI"]) {
    expect(html).toContain(text);
  }
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Reset model defaults"/);
  expect(html).toContain("Auto · 2.75");
  expect(html).toContain("Auto rule · MLE");
  expect(html).toContain("Explore β");
});

it("renders GP help for the dialog fields and both exploration modes", () => {
  const { html } = renderPanel();
  for (const label of ["kernel", "acquisition", "length scale rule", "observation noise", "startup trials", "length scale", "Explore β"]) {
    expect(html).toMatch(new RegExp(`aria-label="About ${label}"[^>]*>ⓘ</button><span[^>]*role="tooltip"`));
  }
  expect(html).toContain("<strong>RBF</strong> assumes an infinitely smooth function.");
  expect(html).toContain("maximizing the log marginal likelihood");
  expect(html).toContain("Dragging switches to Manual.");
  expect(html).toContain("β = 0 favors the lowest predicted mean.");
  const ei = renderPanel({ ...gpDefaults, acquisition: "ei" }).html;
  expect(ei).toMatch(/aria-label="About Explore ξ"[^>]*>ⓘ<\/button><span[^>]*role="tooltip"[^>]*>ξ is the margin/);
});

it("summarizes the resolved GP length scale and current exploration setting in Tune", () => {
  const ucb = renderPanel({ ...gpDefaults, acquisition: "ucb", beta: 3 }).html;
  expect(ucb).toContain('class="tune-toggle" aria-expanded="false"');
  expect(ucb).toContain('class="tune-summary">ℓ 2.75 · β 3.0</span>');
  const ei = renderPanel({ ...gpDefaults, acquisition: "ei", xi: 0.12, lengthScaleRule: "manual", lengthScale: 1.5 }).html;
  expect(ei).toContain('class="tune-summary">ℓ 1.50 · ξ 0.12</span>');
});

it("applies and resets the Optuna preset while preserving the dormant manual scale and beta", () => {
  const settings = { ...gpDefaults, lengthScaleRule: "manual", lengthScale: 1.5, beta: 3 } as const;
  const { shell, onChange } = renderPanel(settings);
  shell.onOptunaPreset!();
  expect(onChange).toHaveBeenLastCalledWith(applyOptunaGpPreset(settings));
  const applied = renderPanel(onChange.mock.lastCall![0], onChange);
  expect(applied.shell.isOptunaPreset).toBe(true);
  expect(applied.html).toContain("Explore ξ");
  expect(applied.html).not.toContain("Explore β");
  applied.shell.onReset!();
  expect(onChange).toHaveBeenLastCalledWith(gpDefaults);
});

it("switches Auto to Manual when the length scale slider changes", () => {
  const { shell, onChange } = renderPanel();
  const live = shell.liveControls as ReactElement<{ children: ReactElement<{ children: ReactElement<{ onChange: (event: ChangeEvent<HTMLInputElement>) => void }>[] }>[] }>;
  const lengthInput = live.props.children[0].props.children[1];
  lengthInput.props.onChange({ target: { value: "3.25" } } as ChangeEvent<HTMLInputElement>);
  const next = { ...gpDefaults, lengthScaleRule: "manual", lengthScale: 3.25 } as const;
  expect(onChange).toHaveBeenCalledWith(next);
  expect(renderPanel(next).html).toContain("Manual rule");
});
