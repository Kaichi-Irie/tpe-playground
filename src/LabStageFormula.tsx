import { useId, useMemo, type ToggleEvent } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import type { Trial } from "./oneParamTpe";
import { labStageNames } from "./labStages";

const goodMath = String.raw`\htmlClass{journey-good}{\ell}`;
const badMath = String.raw`\htmlClass{journey-bad}{g}`;
const ratioMath = String.raw`\htmlClass{journey-ratio}{r}`;
const h = String.raw`\htmlClass{journey-accent}{h}`;
const acquisitionFormula = String.raw`${ratioMath}(x)=\frac{${goodMath}(x)}{${badMath}(x)}`;
const inlineAcquisition = String.raw`${ratioMath}(x)=${goodMath}(x)/${badMath}(x)`;
const nextFormula = String.raw`x_{\mathrm{next}}=\underset{z_j}{\arg\max}\;${ratioMath}(z_j)`;
const normalKernel = String.raw`k_i(x;${h})=\mathcal N_{[-5,5]}(x\mid x_i,${h}^2)`;
const kernelScale = String.raw`\frac{1}{Z_i${h}\sqrt{2\pi}}`;
export const kernelFormula = String.raw`${normalKernel}=${kernelScale}\exp\!\left(-\frac{(x-x_i)^2}{2${h}^2}\right)`;
export const kernelFormulaCompact = String.raw`\begin{gathered}${normalKernel}\\=${kernelScale}\,e^{-(x-x_i)^2/(2${h}^2)}\end{gathered}`;

// List every option so the learner can compare them without switching.
export const weightMath = String.raw`\begin{array}{ll}\text{Uniform}&w_i\propto 1\\[2pt]\text{Recency}&w_i\propto r_i\\[2pt]\text{Improvement}&w_i\propto\max(0,\,y^*-y_i)\end{array}`;

interface FormulaInputs {
  stage: number;
  p: number;
  querying?: Trial;
  queryProgress: number;
  rounds: number;
  observationCount: number;
  acquisitionRevealed: boolean;
  nextTrial: Trial;
}

function stageFormula({
  stage, p, querying, queryProgress, rounds, observationCount, acquisitionRevealed, nextTrial,
}: FormulaInputs): { tex: string; fullTex?: string } {
  const densityExpansion = (indices: string) => {
    const sum = String.raw`\sum_{${indices}}`;
    if (p < 4.3) return String.raw`${sum}\htmlClass{journey-formula-active}{w_i} k_i(x)`;
    if (p < 4.65) return String.raw`\htmlClass{journey-formula-active}{${sum}w_i k_i(x)}`;
    return String.raw`${sum}w_i k_i(x)+\htmlClass{journey-prior}{w_0p_0(x)}`;
  };
  switch (stage) {
    case 0:
      return {
        tex: String.raw`\min_x y,\quad y=f(x)`,
        fullTex: String.raw`\begin{gathered}\min_x y,\quad y=f(x)\\[4pt]f:\text{ black box}\end{gathered}`,
      };
    case 1:
      return { tex: querying
        ? String.raw`x_{${querying.id}}=${querying.x.toFixed(1)},\qquad y_{${querying.id}}=f(x_{${querying.id}})${queryProgress > 0.65 ? `=${querying.y.toFixed(1)}` : ""}`
        : rounds > 0
          ? String.raw`\mathcal D\leftarrow\mathcal D\cup\{(x_{\mathrm{next}},y_{\mathrm{next}})\}`
          : String.raw`y_i=f(x_i),\quad i=1,\ldots,${observationCount}` };
    case 2:
      return { tex: String.raw`\htmlClass{journey-good}{\mathrm{Good}:\ y_i\leq y^*}\quad\htmlClass{journey-bad}{\mathrm{Bad}:\ y_i>y^*}` };
    case 4: return { tex: normalKernel, fullTex: kernelFormulaCompact };
    case 5:
      return {
        tex: String.raw`${goodMath}(x),\,${badMath}(x)=${densityExpansion(String.raw`i\in\mathrm{group}`)}`,
        fullTex: String.raw`\begin{aligned}p(x\mid\mathcal D_{\mathrm{Bad}})&\approx ${badMath}(x)=${densityExpansion(String.raw`i\in\mathrm{Bad}`)}\\[6pt]p(x\mid\mathcal D_{\mathrm{Good}})&\approx ${goodMath}(x)=${densityExpansion(String.raw`i\in\mathrm{Good}`)}\end{aligned}`,
      };
    case 6: return { tex: String.raw`z_1,\ldots,z_M\sim ${goodMath}(x)` };
    case 7:
      return {
        tex: String.raw`${inlineAcquisition},\quad x_{\mathrm{next}}=\arg\max_{z_j}\,${ratioMath}(z_j)`,
        fullTex: String.raw`\begin{gathered}${acquisitionFormula}\\[6pt]${nextFormula}\end{gathered}`,
      };
    case 8:
      return { tex: p < 7.95 || !acquisitionRevealed
        ? String.raw`y_{\mathrm{next}}=f(x_{\mathrm{next}})`
        : String.raw`(x_{\mathrm{next}},y_{\mathrm{next}})=(${nextTrial.x.toFixed(1)},${nextTrial.y.toFixed(1)})` };
    default: return { tex: "" };
  }
}

export function JourneyMath({ tex, inline = false }: { tex: string; inline?: boolean }) {
  const html = useMemo(() => katex.renderToString(tex, {
    displayMode: !inline, throwOnError: true, strict: false,
    // Only authored class annotations are needed; no links or external resources.
    trust: (context) => context.command === "\\htmlClass",
  }), [tex, inline]);
  return <span className="journey-math" dangerouslySetInnerHTML={{ __html: html }} />;
}

export default function LabStageFormula({ onToggle, ...inputs }: FormulaInputs & {
  onToggle: (event: ToggleEvent<HTMLElement>) => void;
}) {
  const { stage } = inputs;
  const { tex, fullTex } = stageFormula(inputs);
  const popoverId = useId();
  if (!tex) return null;

  return <div className="journey-formula">
    <span className="lab-inline-formula"><JourneyMath tex={tex} inline /></span>
    <button type="button" className="lab-formula-trigger" data-expanded={Boolean(fullTex)}
      aria-label="Show full formula" popoverTarget={popoverId}>ƒx</button>
    <aside className="lab-formula-popover" id={popoverId} popover="auto" aria-label="Stage formula" onToggle={onToggle}>
      <div className="lab-formula-header">
        <strong>{labStageNames[stage]} formula</strong>
        <button type="button" aria-label="Close formula" popoverTarget={popoverId} popoverTargetAction="hide">×</button>
      </div>
      <JourneyMath tex={fullTex ?? tex} />
      {stage === 4 && <p>Zᵢ is the Gaussian mass on [−5, 5].</p>}
    </aside>
  </div>;
}
