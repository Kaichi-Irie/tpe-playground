import { useMemo } from "react";
import { type buildExplanation, explanationGrid, kernelContribution, kernelStackBases } from "./explanation";
import type { Trial } from "./oneParamTpe";
import { clamp, ease, mix } from "./labLayout";

type Explanation = ReturnType<typeof buildExplanation>;

function sampleLane(data: Explanation, kind: "good" | "bad") {
  const components = data.group[kind].kernels.map((kernel) => {
    const unit = { ...kernel, mixtureWeight: 1 };
    return {
      kernel,
      values: explanationGrid.map((x) => kernelContribution(kernel, x)),
      unweighted: explanationGrid.map((x) => kernelContribution(unit, x)),
    };
  });
  const values = kind === "good" ? data.goodDensity : data.badDensity;
  const prior = components.find(({ kernel }) => kernel.source.kind === "prior")?.values ?? explanationGrid.map(() => 0);
  const observed = values.map((value, index) => value - prior[index]);
  return { components, prior, observed };
}

interface DensityInputs {
  data: Explanation;
  history: readonly Trial[];
  stage: number;
  p: number;
  kernelPicking: boolean;
  placed: readonly number[];
  allKernels: boolean;
  sx: (x: number) => number;
  height: number;
}

export function useLabDensityPlot({
  data, history, stage, p, kernelPicking, placed, allKernels, sx, height,
}: DensityInputs) {
  const densityVisibility = clamp((p - 3) * 8) * (1 - clamp((p - 7) / 0.4));
  const weighting = clamp((p - 4) / 0.35);
  const stacking = ease(clamp((p - 4.3) / 0.25));
  const sumVisibility = clamp((p - 4.55) / 0.1);
  const priorAddition = ease(clamp((p - 4.65) / 0.35));
  const stackLift = stacking * (1 - sumVisibility);
  const { densityMax, kernelMax } = useMemo(() => {
    const densityMax = Math.max(0.001, ...data.goodDensity, ...data.badDensity);
    const kernelMax = Math.max(...[...data.group.good.kernels, ...data.group.bad.kernels].map((kernel) =>
      kernelContribution({ ...kernel, mixtureWeight: 1 }, kernel.center.x),
    ));
    return { densityMax, kernelMax };
  }, [data]);
  const densityScale = height / mix(kernelMax, densityMax, weighting);

  // Sampling depends on the model. Only the path geometry changes with the playhead.
  const visible = densityVisibility > 0;
  const samples = useMemo(() => visible ? {
    good: sampleLane(data, "good"),
    bad: sampleLane(data, "bad"),
  } : null, [data, visible]);

  const lanes = useMemo(() => {
    if (!samples) return null;

    function kernelProgress(id: number) {
      if (kernelPicking) return Number(allKernels || placed.includes(id));
      if (p >= 4) return 1;
      const index = history.findIndex((trial) => trial.id === id);
      return index < 3 ? clamp((p - 3 - index * 0.22) / 0.22)
        : clamp((p - 3.66 - (index - 3) / Math.max(1, history.length - 3) * 0.22) / 0.12);
    }

    function path(values: readonly number[], scale: number, center = 0, spread = 1) {
      return values.map((v, i) =>
        `${i ? "L" : "M"}${sx(mix(center, explanationGrid[i], spread)).toFixed(2)},${(-v * scale).toFixed(2)}`,
      ).join(" ");
    }

    function drawLane({ components, prior, observed }: ReturnType<typeof sampleLane>) {
      const stackBases = kernelStackBases(components, stackLift);
      const sum = path(observed.map((value, i) => value + prior[i] * priorAddition), densityScale);
      const kernels = components.flatMap(({ kernel, values, unweighted }, i) => {
        if (kernel.source.kind !== "observation") return [];
        const id = kernel.source.trialId;
        const growth = kernelProgress(id);
        if (growth === 0) return [];
        const lower = stackBases?.[i];
        const upper = values.map((value, index) => (lower?.[index] ?? 0) + mix(unweighted[index], value, weighting));
        const curve = path(upper, densityScale * growth, kernel.center.x, growth);
        const lowerCurve = lower
          ? explanationGrid.map((x, index) => `${sx(x).toFixed(2)},${(-lower[index] * densityScale * growth).toFixed(2)}`).reverse().join(" L")
          : `${sx(5).toFixed(2)},0 L${sx(-5).toFixed(2)},0`;
        const peak = kernelContribution({ ...kernel, mixtureWeight: mix(1, kernel.mixtureWeight, weighting) }, kernel.center.x);
        const area = stackLift || stage === 4 || stage === 5 ? `${curve} L${lowerCurve} Z` : undefined;
        return [{ kernel, id, growth, curve, area, peakX: sx(kernel.center.x), peakY: -peak * densityScale * growth }];
      });
      const overlay = stage === 5 ? {
        band: `${sum} L${explanationGrid.map((x, i) => `${sx(x)},${-observed[i] * densityScale}`).reverse().join(" L")} Z`,
        observed: path(observed, densityScale),
        curve: path(prior, densityScale),
      } : null;
      return { kernels, sum, prior: overlay };
    }

    return { good: drawLane(samples.good), bad: drawLane(samples.bad) };
  }, [samples, history, stage, p, kernelPicking, placed, allKernels, sx, densityScale, weighting, stackLift, priorAddition]);

  return { densityScale, densityVisibility, weighting, stacking, sumVisibility, priorAddition, stackLift, lanes };
}
