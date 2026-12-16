import type { GpSettings } from "./gpSettings";
import { freezeData } from "./model/provenance";
import type { ObjectivePreset } from "./objectives";
import { moveOneParamGpPlayback, type OneParamGpPlayback } from "./oneParamGp";
import type { TwoParamObjectivePreset } from "./twoParamProblem";
import { moveTwoParamGpPlayback, type TwoParamGpPlayback } from "./twoParamGp";

// Structured-clone-safe GP catch-up requests. The worker runs the same history
// movement as the UI thread, so cancelling only discards work, never changes it.
export interface OneParamGpSeekRequest {
  kind: "one-param";
  state: OneParamGpPlayback;
  target: number;
  seed: number;
  settings: GpSettings;
  objectivePreset: ObjectivePreset;
}

export interface TwoParamGpSeekRequest {
  kind: "two-param";
  state: TwoParamGpPlayback;
  target: number;
  seed: number;
  settings: GpSettings;
  objectivePreset: TwoParamObjectivePreset;
}

export type GpSeekRequest = OneParamGpSeekRequest | TwoParamGpSeekRequest;
export type GpSeekResponse =
  | { ok: true; state: OneParamGpPlayback | TwoParamGpPlayback }
  | { ok: false; message: string };

export function computeGpSeek(request: OneParamGpSeekRequest): OneParamGpPlayback;
export function computeGpSeek(request: TwoParamGpSeekRequest): TwoParamGpPlayback;
export function computeGpSeek(request: GpSeekRequest): OneParamGpPlayback | TwoParamGpPlayback;
export function computeGpSeek(request: GpSeekRequest): OneParamGpPlayback | TwoParamGpPlayback {
  const { target, seed, settings } = request;
  return request.kind === "one-param"
    ? moveOneParamGpPlayback(request.state, target, seed, settings, request.objectivePreset)
    : moveTwoParamGpPlayback(request.state, target, seed, settings, request.objectivePreset);
}

export function respondToGpSeek(request: GpSeekRequest): GpSeekResponse {
  try {
    return { ok: true, state: computeGpSeek(request) };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "GP seek failed." };
  }
}

// The subset of Worker used here, so tests can supply a controlled fake.
export interface GpSeekWorker {
  postMessage(message: GpSeekRequest): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<GpSeekResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
}

export type CreateGpSeekWorker = () => GpSeekWorker;

export const createGpSeekWorker: CreateGpSeekWorker = () =>
  new Worker(new URL("./gpSeek.worker.ts", import.meta.url), { type: "module", name: "gp-seek" });

// Resolve with the completed history, `null` once aborted, or reject on worker failure.
// The worker is terminated on every outcome, and replies after an abort are ignored.
function runGpSeek(request: OneParamGpSeekRequest, signal: AbortSignal, createWorker: CreateGpSeekWorker): Promise<OneParamGpPlayback | null>;
function runGpSeek(request: TwoParamGpSeekRequest, signal: AbortSignal, createWorker: CreateGpSeekWorker): Promise<TwoParamGpPlayback | null>;
function runGpSeek(request: GpSeekRequest, signal: AbortSignal, createWorker: CreateGpSeekWorker) {
  if (signal.aborted) return Promise.resolve(null);
  return new Promise<OneParamGpPlayback | TwoParamGpPlayback | null>((resolve, reject) => {
    let worker: GpSeekWorker | null = null;
    const finish = (settle: () => void) => {
      signal.removeEventListener("abort", onAbort);
      if (worker) {
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        worker.terminate();
        worker = null;
      }
      settle();
    };
    const onAbort = () => finish(() => resolve(null));
    try {
      worker = createWorker();
    } catch (error) {
      reject(error);
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
    worker.onmessage = ({ data }) => finish(() => {
      if (signal.aborted) resolve(null);
      else if (!data.ok) reject(new Error(data.message));
      else {
        // Structured cloning drops the engine's freeze on historical traces.
        for (const proposal of data.state.proposals) freezeData(proposal.trace);
        resolve(data.state);
      }
    });
    worker.onerror = (event) => {
      event.preventDefault?.();
      finish(() => reject(new Error(event.message || "GP seek worker failed.")));
    };
    worker.onmessageerror = () => finish(() => reject(new Error("GP seek worker sent an unreadable reply.")));
    try {
      worker.postMessage(request);
    } catch (error) {
      finish(() => reject(error));
    }
  });
}

export function seekOneParamGp(request: Omit<OneParamGpSeekRequest, "kind">, signal: AbortSignal,
  createWorker: CreateGpSeekWorker = createGpSeekWorker): Promise<OneParamGpPlayback | null> {
  return runGpSeek({ kind: "one-param", ...request }, signal, createWorker);
}

export function seekTwoParamGp(request: Omit<TwoParamGpSeekRequest, "kind">, signal: AbortSignal,
  createWorker: CreateGpSeekWorker = createGpSeekWorker): Promise<TwoParamGpPlayback | null> {
  return runGpSeek({ kind: "two-param", ...request }, signal, createWorker);
}
