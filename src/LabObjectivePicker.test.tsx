import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import LabObjectivePicker from "./LabObjectivePicker";
import { getObjective } from "./objectives";

it("lists all objective landscapes and describes the selected objective", () => {
  const html = renderToStaticMarkup(<LabObjectivePicker value="narrow" onChange={() => {}} />);
  expect(html).toContain('aria-label="Objective function"');
  expect(html).toContain(`title="${getObjective("narrow").description}"`);
  expect(html.match(/<option[^>]*>[^<]+<\/option>/g)).toEqual([
    '<option value="multimodal">Multimodal</option>',
    '<option value="quadratic">Single minimum</option>',
    '<option value="narrow" selected="">Narrow global minimum</option>',
    '<option value="boundary">Boundary minimum</option>',
  ]);
});
