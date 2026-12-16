import { describe, expect, it, vi } from "vitest";
import { runStagedSeek, seekPlayback, stageLater, stageNow, type StagedSeekOptions } from "./seekPlayback";

type History = readonly number[];

const getStep = (state: History) => state.length;
const moveTo = (state: History, step: number): History => {
  const kept = state.slice(0, step);
  while (kept.length < step) kept.push(kept.length + 1);
  return kept;
};

it("yields before starting and after every eight forward steps", async () => {
  const events: (number | string)[] = [];
  const result = await seekPlayback<History>([], getStep, 18, 20, (state, step) => {
    events.push(step);
    return moveTo(state, step);
  }, new AbortController().signal, async () => { events.push("yield"); }, () => 0);
  expect(events).toEqual(["yield", 1, 2, 3, 4, 5, 6, 7, 8, "yield", 9, 10, 11, 12, 13, 14, 15, 16, "yield", 17, 18]);
  expect(result).toEqual(moveTo([], 18));
});

it("yields when a chunk reaches eight milliseconds", async () => {
  let time = 0;
  let step = 0;
  const yieldSteps: number[] = [];
  await seekPlayback<History>([], getStep, 5, 20, (state, target) => {
    time += 4;
    step = target;
    return moveTo(state, target);
  }, new AbortController().signal, async () => { yieldSteps.push(step); }, () => time);
  expect(yieldSteps).toEqual([0, 2, 4]);
});

it.each([[-3, 0], [1, 1], [3, 3]])("moves from step three to %i after one yield", async (next, expected) => {
  const state = [1, 2, 3];
  const events: (number | string)[] = [];
  const result = await seekPlayback<History>(state, getStep, next, 5, (history, step) => {
    events.push(step);
    return moveTo(history, step);
  }, new AbortController().signal, async () => { events.push("yield"); });
  expect(events).toEqual(["yield", expected]);
  expect(result).toEqual(state.slice(0, expected));
  expect(state).toEqual([1, 2, 3]);
});

it("clamps forward movement to the limit", async () => {
  const result = await seekPlayback<History>([], getStep, 10, 3, moveTo, new AbortController().signal, async () => {});
  expect(result).toEqual([1, 2, 3]);
});

it("rejects non-integer steps before yielding", async () => {
  let yields = 0;
  const seek = seekPlayback<History>([], getStep, 1.5, 5, moveTo, new AbortController().signal, async () => { yields++; });
  await expect(seek).rejects.toThrow("Trial step must be an integer.");
  expect(yields).toBe(0);
});

it.each([[1, 0], [2, 8]])("abandons a seek cancelled at yield %i", async (cancelAt, expectedMoves) => {
  const controller = new AbortController();
  const state: History = [];
  let yields = 0;
  let moves = 0;
  const result = await seekPlayback<History>(state, getStep, 20, 20, (history, step) => {
    moves++;
    return moveTo(history, step);
  }, controller.signal, async () => {
    if (++yields === cancelAt) controller.abort();
  }, () => 0);
  expect(result).toBeNull();
  expect(moves).toBe(expectedMoves);
  expect(state).toEqual([]);
});

it("abandons every seek sharing a cancelled signal so no history publishes alone", async () => {
  const controller = new AbortController();
  let yields = 0;
  const yieldTask = async () => {
    if (++yields === 3) controller.abort();
    await Promise.resolve();
  };
  const results = await Promise.all([
    seekPlayback<History>([], getStep, 20, 20, moveTo, controller.signal, yieldTask, () => 0),
    seekPlayback<History>([1], getStep, 20, 20, moveTo, controller.signal, yieldTask, () => 0),
  ]);
  expect(results).toEqual([null, null]);
});

it("retargets from the published state after superseding a seek", async () => {
  const state: History = [1, 2];
  const first = new AbortController();
  const superseded = seekPlayback<History>(state, getStep, 20, 20, moveTo, first.signal, async () => {}, () => 0);
  first.abort();
  const latest = await seekPlayback<History>(state, getStep, 11, 20, moveTo, new AbortController().signal, async () => {}, () => 0);
  expect(await superseded).toBeNull();
  expect(latest).toEqual(moveTo([], 11));
  expect(state).toEqual([1, 2]);
});

describe("runStagedSeek", () => {
  function controlled<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  }
  function harness() {
    const published: string[] = [];
    const events: string[] = [];
    const controller: StagedSeekOptions["controller"] = { current: null };
    const options = {
      controller,
      onStart: () => events.push("start"),
      onPublish: () => events.push("publish"),
      onError: (error: unknown) => events.push(`error:${(error as Error).message}`),
      onFinish: () => events.push("finish"),
    };
    const set = (name: string) => (value: number) => published.push(`${name}=${value}`);
    return { published, events, controller, options, set };
  }

  it("supersedes a pending seek with synchronous moves", () => {
    const { published, events, controller, options, set } = harness();
    const previous = new AbortController();
    controller.current = previous;
    const result = runStagedSeek({ ...options, moves: [stageNow(() => 1, set("a")), stageNow(() => 2, set("b"))] });
    expect(result).toBeUndefined();
    expect(published).toEqual(["a=1", "b=2"]);
    expect(events).toEqual(["publish"]);
    expect(previous.signal.aborted).toBe(true);
    expect(controller.current).toBeNull();
  });

  it("computes every immediate move before publishing and reports a synchronous failure", () => {
    const { published, events, options, set } = harness();
    const result = runStagedSeek({ ...options, moves: [
      stageNow(() => 1, set("a")),
      stageNow(() => { throw new Error("b failed"); }, set("b")),
    ] });
    expect(result).toBeUndefined();
    expect(published).toEqual([]);
    expect(events).toEqual(["error:b failed"]);
  });

  it("publishes nothing when an immediate move fails after a deferred result is ready, then retries", async () => {
    const { published, events, controller, options, set } = harness();
    const seek = controlled<number>();
    let fail = true;
    const moves = () => [
      stageLater(() => seek.promise, set("deferred")),
      stageNow(() => {
        if (fail) throw new Error("immediate failed");
        return 3;
      }, set("immediate")),
    ];
    const first = runStagedSeek({ ...options, moves: moves() });
    expect(events).toEqual(["start"]);
    const signal = controller.current!.signal;
    seek.resolve(7);
    await first;
    expect(published).toEqual([]);
    expect(events).toEqual(["start", "error:immediate failed", "finish"]);
    expect(signal.aborted).toBe(true);
    expect(controller.current).toBeNull();

    fail = false;
    events.length = 0;
    await runStagedSeek({ ...options, moves: moves() });
    expect(published).toEqual(["deferred=7", "immediate=3"]);
    expect(events).toEqual(["start", "publish", "finish"]);
  });

  it("aborts sibling seeks when one deferred move fails", async () => {
    const { published, events, options, set } = harness();
    const failing = controlled<number>();
    let siblingSignal: AbortSignal | undefined;
    const sibling = controlled<number | null>();
    const run = runStagedSeek({ ...options, moves: [
      stageLater((signal) => {
        siblingSignal = signal;
        return sibling.promise;
      }, set("sibling")),
      stageLater(() => failing.promise, set("failing")),
      stageNow(() => 1, set("immediate")),
    ] });
    failing.reject(new Error("worker crashed"));
    await run;
    expect(siblingSignal?.aborted).toBe(true);
    sibling.resolve(5);
    await Promise.resolve();
    expect(published).toEqual([]);
    expect(events).toEqual(["start", "error:worker crashed", "finish"]);
  });

  it("treats a synchronous throw from a deferred move as a failure", async () => {
    const { published, events, options, set } = harness();
    const seek = vi.fn<(signal: AbortSignal) => Promise<number | null>>();
    let siblingSignal: AbortSignal | undefined;
    seek.mockImplementationOnce((signal) => {
      siblingSignal = signal;
      return new Promise(() => {});
    });
    await runStagedSeek({ ...options, moves: [
      stageLater(seek, set("sibling")),
      stageLater(() => { throw new Error("bad request"); }, set("failing")),
    ] });
    expect(siblingSignal?.aborted).toBe(true);
    expect(published).toEqual([]);
    expect(events).toEqual(["start", "error:bad request", "finish"]);
  });

  it("keeps the latest pending seek when a superseded seek settles late", async () => {
    const { published, events, controller, options, set } = harness();
    const stale = controlled<number>();
    const latest = controlled<number>();
    const first = runStagedSeek({ ...options, moves: [stageLater(() => stale.promise, set("stale"))] });
    const second = runStagedSeek({ ...options, moves: [stageLater(() => latest.promise, set("latest"))] });
    const pending = controller.current;
    stale.resolve(1);
    await first;
    expect(published).toEqual([]);
    expect(controller.current).toBe(pending);
    expect(events).toEqual(["start", "start"]);
    latest.resolve(2);
    await second;
    expect(published).toEqual(["latest=2"]);
    expect(events).toEqual(["start", "start", "publish", "finish"]);
    expect(controller.current).toBeNull();
  });

  it("publishes nothing when a deferred move reports cancellation", async () => {
    const { published, events, options, set } = harness();
    await runStagedSeek({ ...options, moves: [stageLater(async () => null, set("a")), stageNow(() => 1, set("b"))] });
    expect(published).toEqual([]);
    expect(events).toEqual(["start", "finish"]);
  });
});
