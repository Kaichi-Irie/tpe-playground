import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import LabCandidateLayer from "./LabCandidateLayer";
import { labLayout } from "./labLayout";
import { buildExplanation, evaluateExplanation, explanationDefaults, fixedExample } from "./explanation";

const data = buildExplanation(fixedExample, explanationDefaults);
const nextTrial = evaluateExplanation(fixedExample, data);
const layout = labLayout(900, 470);
const base = {
  data, settings: explanationDefaults, nextTrial, layout, stage: 6, p: 6, intro: false,
  goodBase: 260, ui: 1, densityScale: 50,
  sx: (x: number) => layout.left + (x + 5) / 10 * (layout.right - layout.left),
  sy: (y: number) => layout.bottom - y / 8 * (layout.bottom - 35),
  visibleDrawn: 0, inspected: null, acquisitionRevealed: false, animating: false,
  revealNewBest: false, onActivate: () => {}, onInspect: () => {},
};
const indices = (html: string) => Array.from(html.matchAll(/data-candidate="(\d+)"/g), (match) => Number(match[1]));

it.each([0, 1, 3, 8])("renders the first %i sampled candidates with stable indices", (drawn) => {
  const html = renderToStaticMarkup(<svg><LabCandidateLayer {...base} visibleDrawn={drawn} /></svg>);
  expect(indices(html)).toEqual(Array.from({ length: drawn }, (_, i) => i));
  expect(html.match(/role="button"/g) ?? []).toHaveLength(drawn);
  expect(html).not.toMatch(/data-ratio-curve|journey-winner-halo|, selected|, acquisition/);
});

it("keeps Choose candidates in draw order and hides the answer until revealed", () => {
  const html = renderToStaticMarkup(<svg><LabCandidateLayer {...base} stage={7} p={7} visibleDrawn={8} inspected={2} /></svg>);
  expect(indices(html)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  expect(html).toContain('class="journey-candidate-label"');
  expect(html).not.toMatch(/data-ratio-curve|journey-winner-halo|journey-next-input|, selected|, acquisition/);
});

it("draws the revealed winner last while retaining candidate indices and accessible scores", () => {
  const html = renderToStaticMarkup(<svg><LabCandidateLayer {...base} stage={7} p={7} visibleDrawn={8} acquisitionRevealed /></svg>);
  expect(indices(html)).toEqual([...Array.from({ length: 8 }, (_, i) => i).filter((i) => i !== data.selectedIndex), data.selectedIndex]);
  expect(html).toContain('data-ratio-curve="true"');
  expect(html).toContain('class="journey-winner-halo"');
  expect(html).toContain(`Candidate z${data.selectedIndex + 1} at x ${data.candidates[data.selectedIndex].params.x.toFixed(1)}, acquisition`);
  expect(html).toContain(", selected");
  expect(html).toContain('class="journey-next-input"');
});

it("keeps candidates out of the tab order during animation and evaluation", () => {
  const render = (stage: number, p: number) => renderToStaticMarkup(
    <svg><LabCandidateLayer {...base} stage={stage} p={p} animating={p !== stage}
      visibleDrawn={data.candidates.length} acquisitionRevealed /></svg>,
  );
  expect(render(7, 6.5)).not.toContain('tabindex="0"');
  expect(render(7, 7).match(/tabindex="0"/g)).toHaveLength(data.candidates.length);
  const evaluated = render(8, 8);
  expect(evaluated).not.toContain('tabindex="0"');
  expect(indices(evaluated).at(-1)).toBe(data.selectedIndex);
  expect(evaluated).toContain("journey-y-next-label");
});
