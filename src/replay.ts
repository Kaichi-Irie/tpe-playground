import { getObjective, objectivePresets, type ObjectivePreset } from "./objectives";
import { domain, type Trial } from "./oneParamProblem";
import { compareOptionsForPage, samplersForPage, supportsConstraints, type CompareSamplerId, type SamplerId, type SamplerPage } from "./samplers";
import { twoParamConstraintPresets, type TwoParamConstraintPreset } from "./twoParamConstraints";
import { createTwoParamTrialEvaluator, twoParamObjectivePresets, type TwoParamObjectivePreset, type TwoParamTrial } from "./twoParamProblem";

export type ReplayRun = { id: CompareSamplerId; trials: readonly (Trial | TwoParamTrial)[] };
/** A read-only recording of committed trial coordinates. The first run is the active sampler. */
export type Replay = { page: SamplerPage; preset: string; constraint: TwoParamConstraintPreset; runs: readonly ReplayRun[] };

/**
 * Replay param format (version 1): `1.` followed by unpadded base64url bytes:
 * [run count: u8][trials per run: u8][sampler code: u8 per run]
 * then, run by run and trial by trial, each coordinate as a little-endian Float64
 * (x on play-2d; x1, x2 on play-3d). Objective values are recomputed locally.
 */
const replayParam = "replay";
const formatVersion = "1";
export const replayRunLimit = 4;
export const replayTrialLimit = 200;
const samplerCodes = ["tpe", "cmaes", "gp", "random"] as const satisfies readonly CompareSamplerId[];
const playHashes = { "#play-2d": "play-2d", "#play-3d": "play-3d" } as const satisfies Record<string, SamplerPage>;
const [low, high] = domain;

const dimensions = (page: SamplerPage) => page === "play-2d" ? 1 : 2;
const headerBytes = (runs: number) => 2 + runs;
const payloadBytes = (page: SamplerPage, runs: number, trials: number) => headerBytes(runs) + runs * trials * dimensions(page) * 8;
const maxEncodedLength = Math.ceil(payloadBytes("play-3d", replayRunLimit, replayTrialLimit) * 4 / 3);
const inDomain = (value: number) => Number.isFinite(value) && value >= low && value <= high;

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array | null {
  if (text.length === 0 || text.length > maxEncodedLength || text.length % 4 === 1 || !/^[A-Za-z0-9_-]+$/.test(text)) return null;
  let binary: string;
  try {
    binary = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - text.length % 4) % 4));
  } catch {
    return null;
  }
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  // Reject non-canonical spellings so each replay has exactly one encoding.
  return toBase64Url(bytes) === text ? bytes : null;
}

function coordinates(page: SamplerPage, trial: Trial | TwoParamTrial): number[] | null {
  if (page === "play-2d") return "x" in trial && typeof trial.x === "number" ? [trial.x] : null;
  return "x1" in trial && typeof trial.x1 === "number" && typeof trial.x2 === "number" ? [trial.x1, trial.x2] : null;
}

function encodeRuns(page: SamplerPage, runs: readonly ReplayRun[]): string | null {
  const trialCount = runs[0]?.trials.length ?? 0;
  if (runs.length < 1 || runs.length > replayRunLimit || trialCount < 1 || trialCount > replayTrialLimit) return null;
  if (new Set(runs.map(({ id }) => id)).size !== runs.length) return null;
  const bytes = new Uint8Array(payloadBytes(page, runs.length, trialCount));
  const view = new DataView(bytes.buffer);
  bytes[0] = runs.length;
  bytes[1] = trialCount;
  let offset = headerBytes(runs.length);
  for (const [index, run] of runs.entries()) {
    const code = samplerCodes.indexOf(run.id);
    if (code === -1 || run.trials.length !== trialCount) return null;
    bytes[2 + index] = code;
    for (const trial of run.trials) {
      const point = coordinates(page, trial);
      if (!point || !point.every(inDomain)) return null;
      for (const value of point) {
        view.setFloat64(offset, value, true);
        offset += 8;
      }
    }
  }
  return `${formatVersion}.${toBase64Url(bytes)}`;
}

type DecodedRun = { id: CompareSamplerId; points: number[][] };

function decodeRuns(page: SamplerPage, value: string): DecodedRun[] | null {
  const separator = value.indexOf(".");
  if (separator === -1 || value.slice(0, separator) !== formatVersion) return null;
  const bytes = fromBase64Url(value.slice(separator + 1));
  if (!bytes || bytes.length < 2) return null;
  const runCount = bytes[0];
  const trialCount = bytes[1];
  if (runCount < 1 || runCount > replayRunLimit || trialCount < 1 || trialCount > replayTrialLimit) return null;
  if (bytes.length !== payloadBytes(page, runCount, trialCount)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dims = dimensions(page);
  let offset = headerBytes(runCount);
  const runs: DecodedRun[] = [];
  for (let run = 0; run < runCount; run++) {
    const id = samplerCodes[bytes[2 + run]];
    if (id === undefined) return null;
    const points: number[][] = [];
    for (let trial = 0; trial < trialCount; trial++) {
      const point: number[] = [];
      for (let dim = 0; dim < dims; dim++) {
        const coordinate = view.getFloat64(offset, true);
        offset += 8;
        if (!inDomain(coordinate)) return null;
        point.push(coordinate);
      }
      points.push(point);
    }
    runs.push({ id, points });
  }
  return runs;
}

function single(params: URLSearchParams, key: string): string | null | undefined {
  const values = params.getAll(key);
  // undefined marks a duplicated key, which is never a valid settings link.
  return values.length > 1 ? undefined : values[0] ?? null;
}

function readActiveSampler(page: SamplerPage, params: URLSearchParams): SamplerId | null {
  const value = single(params, "sampler");
  if (value === undefined) return null;
  if (value === null) return "tpe";
  return samplersForPage(page).find(({ id }) => id === value)?.id ?? null;
}

function readConstraint(page: SamplerPage, params: URLSearchParams): TwoParamConstraintPreset | null {
  const value = single(params, "constraint");
  if (value === undefined) return null;
  if (value === null) return "none";
  return page === "play-3d" && Object.hasOwn(twoParamConstraintPresets, value) ? value as TwoParamConstraintPreset : null;
}

function readCompareStrict(page: SamplerPage, params: URLSearchParams, active: SamplerId, constrained: boolean): CompareSamplerId[] | null {
  const value = single(params, "compare");
  if (value === undefined) return null;
  if (value === null) return ["random"];
  if (value.length > 32) return null;
  const raw = value.trim();
  if (raw === "" || raw === "none") return [];
  const options = compareOptionsForPage(page, active).filter((option) => !constrained || option.supportsConstraints);
  const ids = raw.split(",").map((id) => options.find((option) => option.id === id)?.id);
  if (ids.some((id) => id === undefined)) return null;
  const compare = ids as CompareSamplerId[];
  return new Set(compare).size === compare.length ? compare : null;
}

export function readReplay(page: SamplerPage, params: URLSearchParams): Replay | null {
  const value = single(params, replayParam);
  const preset = single(params, "preset");
  if (!value || !preset) return null;
  const presets = page === "play-2d" ? objectivePresets : twoParamObjectivePresets;
  if (!Object.hasOwn(presets, preset)) return null;
  const active = readActiveSampler(page, params);
  const constraint = readConstraint(page, params);
  if (active === null || constraint === null) return null;
  const constrained = constraint !== "none";
  if (constrained && !supportsConstraints(active)) return null;
  const compare = readCompareStrict(page, params, active, constrained);
  if (compare === null) return null;

  const decoded = decodeRuns(page, value);
  if (!decoded || decoded[0].id !== active || decoded.length !== compare.length + 1) return null;
  const series = decoded.slice(1).map(({ id }) => id);
  if (new Set(series).size !== series.length || !series.every((id) => compare.includes(id))) return null;

  if (page === "play-2d") {
    const { evaluate } = getObjective(preset as ObjectivePreset);
    return {
      page, preset, constraint,
      runs: decoded.map(({ id, points }) => ({ id, trials: points.map(([x], i): Trial => ({ id: i + 1, x, y: evaluate(x) })) })),
    };
  }
  const evaluate = createTwoParamTrialEvaluator(preset as TwoParamObjectivePreset, constraint);
  return {
    page, preset, constraint,
    runs: decoded.map(({ id, points }) => ({ id, trials: points.map(([x1, x2], i) => evaluate({ x1, x2 }, i + 1)) })),
  };
}

/**
 * Appends a replay of `runs` (active sampler first, then the URL's compare set,
 * all truncated to the same length) to an existing Play settings link.
 */
export function createReplayUrl(settingsUrl: string, runs: readonly ReplayRun[]): string | null {
  let url: URL;
  try {
    url = new URL(settingsUrl);
  } catch {
    return null;
  }
  const separator = url.hash.indexOf("?");
  if (separator === -1) return null;
  const path = url.hash.slice(0, separator);
  if (!Object.hasOwn(playHashes, path)) return null;
  const page = playHashes[path as keyof typeof playHashes];
  const params = new URLSearchParams(url.hash.slice(separator + 1));
  const value = encodeRuns(page, runs);
  if (value === null) return null;
  params.delete(replayParam);
  params.set(replayParam, value);
  if (!readReplay(page, params)) return null;
  url.hash = `${path}?${params}`;
  return url.href;
}
