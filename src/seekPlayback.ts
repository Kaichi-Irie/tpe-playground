// Publish only the complete result. The caller owns cancellation and can discard
// a superseded seek without changing observations, proposals or the seed stream.
export async function seekPlayback<State>(
  state: State,
  getStep: (state: State) => number,
  next: number,
  limit: number,
  moveTo: (state: State, step: number) => State,
  signal: AbortSignal,
  yieldTask: () => Promise<void> = () => new Promise((resolve) => setTimeout(resolve, 0)),
  now: () => number = () => performance.now(),
): Promise<State | null> {
  if (!Number.isInteger(next)) throw new Error("Trial step must be an integer.");
  const target = Math.max(0, Math.min(limit, next));
  // Yield before starting so the slider and cancellation controls can update.
  await yieldTask();
  if (signal.aborted) return null;
  if (target <= getStep(state)) return moveTo(state, target);
  let result = state;
  while (getStep(result) < target) {
    const start = now();
    let steps = 0;
    do {
      if (signal.aborted) return null;
      result = moveTo(result, getStep(result) + 1);
      steps++;
    } while (getStep(result) < target && steps < 8 && now() - start < 8);
    if (getStep(result) < target) await yieldTask();
  }
  return signal.aborted ? null : result;
}

// A staged move computes its result without side effects and returns a callback that
// publishes it. Immediate moves compute synchronously; deferred moves may yield or use
// a worker and resolve to null when cancelled.
type Publish = () => void;
export type StagedMove =
  | { readonly kind: "immediate"; readonly compute: () => Publish }
  | { readonly kind: "deferred"; readonly compute: (signal: AbortSignal) => Promise<Publish | null> };

export function stageNow<State>(compute: () => State, publish: (result: State) => void): StagedMove {
  return { kind: "immediate", compute: () => {
    const result = compute();
    return () => publish(result);
  } };
}

export function stageLater<State>(seek: (signal: AbortSignal) => Promise<State | null>, publish: (result: State) => void): StagedMove {
  return { kind: "deferred", compute: async (signal) => {
    const result = await seek(signal);
    return result === null ? null : () => publish(result);
  } };
}

export type StagedSeekOptions = {
  // Shared by every seek on a page so a newer seek or a cancel supersedes this one.
  readonly controller: { current: AbortController | null };
  readonly moves: readonly StagedMove[];
  // Runs before deferred work starts. Immediate-only moves skip it.
  readonly onStart?: () => void;
  // Runs after every result has been published.
  readonly onPublish?: () => void;
  readonly onError: (error: unknown) => void;
  // Runs once a deferred seek settles, unless another seek has replaced it.
  readonly onFinish?: () => void;
};

// Compute every requested result before publishing any of them. Immediate-only moves
// complete synchronously; otherwise the returned promise settles after publication,
// cancellation or failure and never rejects.
export function runStagedSeek({ controller: ref, moves, onStart, onPublish, onError, onFinish }: StagedSeekOptions): Promise<void> | undefined {
  ref.current?.abort();
  ref.current = null;
  const immediate = moves.flatMap((move) => move.kind === "immediate" ? [move.compute] : []);
  const deferred = moves.flatMap((move) => move.kind === "deferred" ? [move.compute] : []);
  const commit = (ready: readonly (Publish | null)[]) => {
    const staged = [...ready, ...immediate.map((compute) => compute())];
    staged.forEach((publish) => publish?.());
    onPublish?.();
  };
  if (!deferred.length) {
    try { commit([]); } catch (error) { onError(error); }
    return undefined;
  }

  onStart?.();
  const controller = new AbortController();
  ref.current = controller;
  const { signal } = controller;
  return Promise.all(deferred.map(async (compute) => compute(signal)))
    .then((ready) => {
      if (ref.current !== controller || signal.aborted || ready.includes(null)) return;
      commit(ready);
    }).catch((error: unknown) => {
      if (ref.current !== controller || signal.aborted) return;
      controller.abort();
      onError(error);
    }).finally(() => {
      if (ref.current !== controller) return;
      ref.current = null;
      onFinish?.();
    });
}
