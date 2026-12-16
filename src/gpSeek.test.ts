import { afterEach, describe, expect, it, vi } from "vitest";
import { gpDefaults } from "./gpSettings";
import { computeGpSeek, respondToGpSeek, seekOneParamGp, seekTwoParamGp, type GpSeekRequest, type GpSeekResponse, type GpSeekWorker } from "./gpSeek";
import { emptyOneParamGpPlayback, moveOneParamGpPlayback } from "./oneParamGp";
import { emptyTwoParamGpPlayback, moveTwoParamGpPlayback } from "./twoParamGp";

const settings = { ...gpDefaults, startupTrials: 3 };
const oneParam = { state: emptyOneParamGpPlayback(), target: 8, seed: 42, settings, objectivePreset: "multimodal" as const };
const twoParam = { state: emptyTwoParamGpPlayback(), target: 6, seed: 42, settings, objectivePreset: "multimodal" as const };

// A controlled stand-in for a module worker: replies only when the test says so.
class FakeWorker implements GpSeekWorker {
  onmessage: GpSeekWorker["onmessage"] = null;
  onerror: GpSeekWorker["onerror"] = null;
  onmessageerror: GpSeekWorker["onmessageerror"] = null;
  request: GpSeekRequest | null = null;
  terminated = false;
  postMessage(request: GpSeekRequest) { this.request = structuredClone(request); }
  terminate() { this.terminated = true; }
  reply(response: GpSeekResponse = respondToGpSeek(this.request!)) {
    this.onmessage?.({ data: structuredClone(response) } as MessageEvent<GpSeekResponse>);
  }
  fail(message: string) { this.onerror?.({ message, preventDefault() {} } as ErrorEvent); }
}

function fakeFactory() {
  const workers: FakeWorker[] = [];
  return { workers, create: () => { const worker = new FakeWorker(); workers.push(worker); return worker; } };
}

describe("GP seek computation", () => {
  it("matches single-step playback for fixed-seed trials and proposals", () => {
    let one = emptyOneParamGpPlayback();
    for (let step = 1; step <= oneParam.target; step++) one = moveOneParamGpPlayback(one, step, 42, settings, "multimodal");
    expect(computeGpSeek({ kind: "one-param", ...structuredClone(oneParam) })).toEqual(one);
    expect(one.proposals.some(({ method }) => method === "gp")).toBe(true);

    let two = emptyTwoParamGpPlayback();
    for (let step = 1; step <= twoParam.target; step++) two = moveTwoParamGpPlayback(two, step, 42, settings, "multimodal");
    expect(computeGpSeek({ kind: "two-param", ...structuredClone(twoParam) })).toEqual(two);
    expect(two.proposals.some(({ method }) => method === "gp")).toBe(true);
  });

  it("reports failures as serializable responses", () => {
    expect(respondToGpSeek({ kind: "one-param", ...oneParam, target: 1.5 })).toEqual({ ok: false, message: "Trial step must be an integer." });
  });
});

describe("GP seek worker lifecycle", () => {
  it("resolves the completed history and terminates the worker", async () => {
    const { workers, create } = fakeFactory();
    const result = seekTwoParamGp(twoParam, new AbortController().signal, create);
    expect(workers[0].request).toMatchObject({ kind: "two-param", target: 6 });
    workers[0].reply();
    await expect(result).resolves.toEqual(computeGpSeek({ kind: "two-param", ...twoParam }));
    expect(Object.isFrozen((await result)!.proposals.at(-1)!.trace.selected)).toBe(true);
    expect(workers[0].terminated).toBe(true);
  });

  it("terminates on abort and ignores a late reply", async () => {
    const { workers, create } = fakeFactory();
    const controller = new AbortController();
    const result = seekOneParamGp(oneParam, controller.signal, create);
    const late = workers[0].onmessage!;
    controller.abort();
    expect(workers[0].terminated).toBe(true);
    expect(workers[0].onmessage).toBeNull();
    late({ data: respondToGpSeek(workers[0].request!) } as MessageEvent<GpSeekResponse>);
    await expect(result).resolves.toBeNull();
  });

  it("does not start a worker after an earlier abort", async () => {
    const create = vi.fn(() => new FakeWorker());
    const controller = new AbortController();
    controller.abort();
    await expect(seekOneParamGp(oneParam, controller.signal, create)).resolves.toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects and terminates on worker errors, failed replies and construction failures", async () => {
    const { workers, create } = fakeFactory();
    const errored = seekOneParamGp(oneParam, new AbortController().signal, create);
    workers[0].fail("worker crashed");
    await expect(errored).rejects.toThrow("worker crashed");
    expect(workers[0].terminated).toBe(true);

    const failed = seekTwoParamGp(twoParam, new AbortController().signal, create);
    workers[1].reply({ ok: false, message: "GP failed" });
    await expect(failed).rejects.toThrow("GP failed");
    expect(workers[1].terminated).toBe(true);

    const unreadable = seekTwoParamGp(twoParam, new AbortController().signal, create);
    workers[2].onmessageerror?.({} as MessageEvent);
    await expect(unreadable).rejects.toThrow("unreadable");
    expect(workers[2].terminated).toBe(true);

    await expect(seekOneParamGp(oneParam, new AbortController().signal, () => { throw new Error("no workers"); }))
      .rejects.toThrow("no workers");
  });
});

describe("GP seek worker module", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("answers each request with the computed history", async () => {
    const scope: { onmessage: ((event: { data: GpSeekRequest }) => void) | null; postMessage: ReturnType<typeof vi.fn> } = {
      onmessage: null, postMessage: vi.fn(),
    };
    vi.stubGlobal("self", scope);
    vi.resetModules();
    await import("./gpSeek.worker");
    const request: GpSeekRequest = { kind: "one-param", ...oneParam };
    scope.onmessage!({ data: request });
    expect(scope.postMessage).toHaveBeenCalledWith({ ok: true, state: computeGpSeek(request) });
  });
});
