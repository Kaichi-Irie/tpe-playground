export const labStageNames = ["Unknown objective", "Observe", "Split", "Model inputs", "Kernels", "Density", "Sample", "Choose", "Evaluate"] as const;
export const journeyStops = [0, 1, 2, 4, 5, 6, 7, 8] as const;
export const stepperStops = [1, 2, 4, 5, 6, 7, 8] as const;

const stageSlugs = ["intro", "observe", "split", null, "kernels", "density", "sample", "choose", "evaluate"] as const;
export type LabStageSlug = NonNullable<(typeof stageSlugs)[number]>;

export function stageSlug(stage: number): LabStageSlug | null {
  return stageSlugs[stage] ?? null;
}

export function stageFromSlug(slug: string | null | undefined): number | null {
  const normalized = slug?.trim().toLowerCase();
  const stage = stageSlugs.findIndex((entry) => entry === normalized);
  return stage === -1 ? null : stage;
}

export function prerequisitesFor(stage: number) {
  return {
    completeInitial: stage >= 2,
    revealAllKernels: stage >= 5,
    revealAllCandidates: stage >= 7,
    confirmSplit: stage >= 2,
  };
}
