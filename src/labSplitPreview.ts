import { splitAtThreshold } from "./explanation";
import { splitTrials, type Trial } from "./oneParamTpe";

export type SplitPreview = { threshold: number; gamma: number; goodCount: number; badCount: number };

export function computeSplitPreview(trials: readonly Trial[], yValue: number): SplitPreview | null {
  if (trials.length < 2 || !Number.isFinite(yValue) || trials.some((trial) => !Number.isFinite(trial.y))) {
    return null;
  }
  const { threshold, gamma } = splitAtThreshold(trials, yValue);
  const { good, bad } = splitTrials(trials, gamma);
  return { threshold, gamma, goodCount: good.length, badCount: bad.length };
}

export function didSplitPreviewChange(previous: SplitPreview | null, next: SplitPreview | null): boolean {
  return next !== null && previous?.goodCount !== next.goodCount;
}
