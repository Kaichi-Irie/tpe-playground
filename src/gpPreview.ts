import type { GpSettings } from "./gpSettings";
import type { GpProposalTrace } from "./model/gp/types";

export interface GpPreview<T, P> {
  trials: readonly T[];
  objectivePreset?: string;
  proposal: P;
}

// Play replaces the trial array on every new history, including reset and
// rewind. A deferred scene can have the right length but a different prefix.
export function matchingGpProposal<T, P extends { trace: GpProposalTrace }>(
  preview: GpPreview<T, P> | undefined, trials: readonly T[], next: number,
  seed: number, settings: GpSettings, objectivePreset?: string,
): P | undefined {
  if (!preview || next !== trials.length + 1 || preview.trials !== trials
    || preview.objectivePreset !== objectivePreset) return;
  const { trace } = preview.proposal;
  if (trace.seed !== seed || (Object.keys(trace.config) as (keyof GpSettings)[])
    .some((key) => settings[key] !== trace.config[key])) return;
  return preview.proposal;
}
