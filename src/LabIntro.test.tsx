import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import LabIntro from "./LabIntro";
import { fixedExample } from "./explanation";

it("renders Explore and the labeled experiment before the first animation tick", () => {
  const html = renderToStaticMarkup(<LabIntro
    trials={fixedExample.trials}
    nextX={1.23}
    objectivePreset={fixedExample.objectivePreset}
    onExplore={() => {}}
  />);

  expect(html).toMatch(/<button class="journey-action journey-primary">Explore →<\/button>/);
  expect(html).toContain('role="group" aria-label="Simulated Python terminal"');
  expect(html).toContain('role="group" aria-label="Command: python tpe.py"');
  expect(html).toContain('role="group" aria-label="0 completed observations"');
  expect(html).toMatch(/<svg[^>]*role="group" aria-label="Trial plot: 0 observations"/);
  expect(html).not.toContain("Why here?");
  expect(html).not.toContain("TPE suggests:");
});
