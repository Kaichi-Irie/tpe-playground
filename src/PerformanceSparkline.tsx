import type { Trial } from "./oneParamProblem";
import type { TwoParamTrial } from "./twoParamProblem";
import { getSampler, type SamplerId } from "./samplers";

type AnyTrial = Trial | TwoParamTrial;
interface Props {
  sampler: SamplerId;
  trials: readonly AnyTrial[];
  comparedTrials: readonly { id: SamplerId; trials: readonly AnyTrial[] }[];
  randomTrials?: readonly AnyTrial[];
}

export function PerformanceSummary({ bestValue, compare, ...runs }: Props & {
  bestValue: string;
  compare: readonly SamplerId[];
}) {
  const focus = getSampler(runs.sampler).label;
  const others = compare.map((id) => getSampler(id).label).join(", ");
  const title = others ? `Viewing ${focus} · Comparing with ${others}` : `Viewing ${focus}`;
  return <summary title={title}>
    <span className="performance-caption">Best f(x) <strong title={bestValue}>{bestValue}</strong></span>
    {runs.trials.length > 0 && <PerformanceSparkline {...runs} />}
    <span>Performance <span className="performance-chevron" aria-hidden="true">⌄</span><span className="sr-only"> — {title}</span></span>
  </summary>;
}

export function PerformanceSparkline({ sampler, trials, comparedTrials, randomTrials = [] }: Props) {
  const history = (run: readonly AnyTrial[]) => {
    let best: number | undefined;
    return run.slice(0, trials.length).map((trial) => {
      const value = "y" in trial ? trial.y : trial.value;
      if (("y" in trial || trial.violation === 0) && Number.isFinite(value)) {
        best = best === undefined ? value : Math.min(best, value);
      }
      return best;
    });
  };
  const runs: { id: SamplerId; values: (number | undefined)[] }[] = [
    ...comparedTrials.map((run) => ({ id: run.id, values: history(run.trials) })),
    ...(randomTrials.length > 0 && sampler !== "random" && !comparedTrials.some(({ id }) => id === "random")
      ? [{ id: "random" as const, values: history(randomTrials) }] : []),
    { id: sampler, values: history(trials) },
  ];
  const values = runs.flatMap((run) => run.values.filter((value): value is number => value !== undefined));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const x = (index: number) => trials.length <= 1 ? 38 : 2 + index * 72 / (trials.length - 1);
  const y = (value: number) => max === min ? 13 : 24 - (value - min) / (max - min) * 22;
  return <svg className="performance-sparkline" width="76" height="26" viewBox="0 0 76 26" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    {runs.map((run, runIndex) => {
      let path = "";
      let previous: number | undefined;
      run.values.forEach((value, index) => {
        if (value === undefined) return;
        path += previous === undefined ? `M ${x(index)} ${y(value)}` : ` H ${x(index)} V ${y(value)}`;
        previous = value;
      });
      if (!path) return null;
      if (!path.includes(" H ")) path += " h 0.01";
      return <path key={`${run.id}-${runIndex}`} d={path} fill="none" stroke={`var(${getSampler(run.id).colorToken})`} strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeDasharray={getSampler(run.id).dashed && run.id !== sampler ? "3 2" : undefined} strokeLinecap="round" strokeLinejoin="round" />;
    })}
  </svg>;
}
