import { describe, expect, it } from "vitest";
import { getObjective } from "./objectives";
import { randomOneParamTrials, randomTwoParamTrials } from "./randomBaseline";
import { createReplayUrl, readReplay, replayTrialLimit, type ReplayRun } from "./replay";
import { createShareUrl, readRoute } from "./shareSearch";
import { applyOptunaPreset } from "./searchSettings";
import { defaults, prior, searchDefaults } from "./oneParamTpe";
import { createTwoParamTrialEvaluator, type TwoParamTrial } from "./twoParamProblem";
import { twoParamDefaultModelSettings } from "./twoParamTpe";
import type { Trial } from "./oneParamProblem";
import type { SamplerPage } from "./samplers";

const pageUrl = "https://kaichi-irie.github.io/tpe-playground/?tracking=123#about";
const base = "https://kaichi-irie.github.io/tpe-playground/";
const oneParamSettings = { ...defaults, ...searchDefaults, priorWeight: prior.weight };

function read(url: string) {
  const route = readRoute(new URL(url).hash);
  if (route.page !== "play-2d" && route.page !== "play-3d") throw new Error("Not a Play route.");
  return route.share ? readReplay(route.page, route.share) : null;
}

function replayValue(url: string) {
  return readRoute(new URL(url).hash).share?.get("replay") ?? "";
}

function withReplay(url: string, value: string) {
  const parsed = new URL(url);
  const separator = parsed.hash.indexOf("?");
  const params = new URLSearchParams(parsed.hash.slice(separator + 1));
  params.set("replay", value);
  parsed.hash = `${parsed.hash.slice(0, separator)}?${params}`;
  return parsed.href;
}

function decodeBytes(value: string) {
  const body = value.slice(2).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(body + "=".repeat((4 - body.length % 4) % 4)), (char) => char.charCodeAt(0));
}

function encodeBytes(bytes: Uint8Array, version = "1") {
  return `${version}.${btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

const xTrials = (xs: readonly number[]): Trial[] => xs.map((x, i) => ({ id: i + 1, x, y: 0 }));
const pointTrials = (points: readonly (readonly [number, number])[]): TwoParamTrial[] =>
  points.map(([x1, x2], i) => ({ id: i + 1, x1, x2, value: 0, constraints: [], violation: 0 }));

describe("replay links", () => {
  const play2DUrl = createShareUrl(pageUrl, { page: "play-2d", preset: "narrow", settings: oneParamSettings }, 7);

  it("round-trips 200 one-parameter trials and recomputes values locally", () => {
    const tpe = randomOneParamTrials(3, "narrow");
    const random = randomOneParamTrials(11, "narrow");
    expect(tpe).toHaveLength(replayTrialLimit);
    const url = createReplayUrl(play2DUrl, [{ id: "tpe", trials: tpe }, { id: "random", trials: random }]);
    expect(url).not.toBeNull();
    expect(url!.startsWith(`${base}#play-2d?`)).toBe(true);
    expect(new URL(url!).search).toBe("");
    // The settings link is unchanged apart from the single appended replay param.
    expect(url!.startsWith(`${play2DUrl}&replay=1.`)).toBe(true);
    expect(createReplayUrl(play2DUrl, [{ id: "tpe", trials: tpe }, { id: "random", trials: random }])).toBe(url);

    const replay = read(url!);
    expect(replay).toEqual({ page: "play-2d", preset: "narrow", constraint: "none", runs: [{ id: "tpe", trials: tpe }, { id: "random", trials: random }] });
  });

  it("ignores recorded values and ids, storing coordinates only", () => {
    const trials: Trial[] = [{ id: 9, x: -5, y: 123 }, { id: 4, x: 5, y: -1 }, { id: 2, x: 0.1 + 0.2, y: Number.NaN }];
    const url = createReplayUrl(createShareUrl(pageUrl, { page: "play-2d", preset: "boundary", settings: oneParamSettings, compare: [] }, 0), [{ id: "tpe", trials }]);
    const { evaluate } = getObjective("boundary");
    expect(read(url!)?.runs).toEqual([{ id: "tpe", trials: [-5, 5, 0.1 + 0.2].map((x, i) => ({ id: i + 1, x, y: evaluate(x) })) }]);
  });

  it("round-trips constrained two-parameter runs with exact Float64 coordinates", () => {
    const settingsUrl = createShareUrl(pageUrl, {
      page: "play-3d", preset: "rosenbrock", mode: "multivariate", constraint: "band", settings: applyOptunaPreset(twoParamDefaultModelSettings),
    }, 42);
    const tpe = randomTwoParamTrials(5, "rosenbrock", "band");
    const random = randomTwoParamTrials(6, "rosenbrock", "band");
    const url = createReplayUrl(settingsUrl, [{ id: "tpe", trials: tpe }, { id: "random", trials: random }]);
    const replay = read(url!);
    expect(replay?.constraint).toBe("band");
    expect(replay?.runs).toEqual([{ id: "tpe", trials: tpe }, { id: "random", trials: random }]);
  });

  it("supports four play-3d runs with a non-default active sampler", () => {
    const settingsUrl = `${base}#play-3d?sampler=gp&seed=1&preset=quadratic&gp=optuna&compare=tpe,cmaes,random`;
    const points = [[-5, -5], [5, 5], [Number.MIN_VALUE, -0]] as const;
    const runs: ReplayRun[] = (["gp", "random", "cmaes", "tpe"] as const).map((id) => ({ id, trials: pointTrials(points) }));
    const replay = read(createReplayUrl(settingsUrl, runs)!);
    const evaluate = createTwoParamTrialEvaluator("quadratic", "none");
    expect(replay?.runs.map(({ id }) => id)).toEqual(["gp", "random", "cmaes", "tpe"]);
    expect(replay?.runs[0].trials).toEqual(points.map(([x1, x2], i) => evaluate({ x1, x2 }, i + 1)));
    expect(Object.is((replay?.runs[0].trials[2] as TwoParamTrial).x2, -0)).toBe(true);
  });

  it("replaces an existing replay param instead of duplicating it", () => {
    const first = createReplayUrl(play2DUrl, [{ id: "tpe", trials: xTrials([1]) }, { id: "random", trials: xTrials([2]) }])!;
    const second = createReplayUrl(first, [{ id: "tpe", trials: xTrials([3]) }, { id: "random", trials: xTrials([4]) }])!;
    expect(readRoute(new URL(second).hash).share?.getAll("replay")).toHaveLength(1);
    expect(read(second)?.runs.map(({ trials }) => (trials[0] as Trial).x)).toEqual([3, 4]);
  });

  it("rejects runs that cannot be replayed", () => {
    const tpe = xTrials([0, 1]);
    const random = xTrials([2, 3]);
    const cases: ReplayRun[][] = [
      [],
      [{ id: "tpe", trials: [] }, { id: "random", trials: [] }],
      [{ id: "tpe", trials: xTrials(Array.from({ length: replayTrialLimit + 1 }, () => 0)) }, { id: "random", trials: xTrials(Array.from({ length: replayTrialLimit + 1 }, () => 0)) }],
      [{ id: "tpe", trials: tpe }, { id: "random", trials: xTrials([2]) }],
      [{ id: "tpe", trials: tpe }],
      [{ id: "random", trials: random }, { id: "tpe", trials: tpe }],
      [{ id: "tpe", trials: tpe }, { id: "random", trials: random }, { id: "random", trials: random }],
      [{ id: "tpe", trials: tpe }, { id: "gp", trials: random }],
      [{ id: "tpe", trials: xTrials([0, 5.000000000000001]) }, { id: "random", trials: random }],
      [{ id: "tpe", trials: xTrials([0, Number.NaN]) }, { id: "random", trials: random }],
      [{ id: "tpe", trials: xTrials([0, Infinity]) }, { id: "random", trials: random }],
      [{ id: "tpe", trials: pointTrials([[0, 0], [1, 1]]) }, { id: "random", trials: random }],
    ];
    for (const runs of cases) expect(createReplayUrl(play2DUrl, runs)).toBeNull();
    const runs = [{ id: "tpe", trials: tpe }, { id: "random", trials: random }] satisfies ReplayRun[];
    expect(createReplayUrl("not a url", runs)).toBeNull();
    expect(createReplayUrl(`${base}#about?seed=1&preset=narrow`, runs)).toBeNull();
    expect(createReplayUrl(`${base}#play-2d`, runs)).toBeNull();
    expect(createReplayUrl(`${base}#play-2d?seed=1&preset=rosenbrock`, runs)).toBeNull();
  });

  it("rejects five runs even when the URL lists them", () => {
    const settingsUrl = `${base}#play-3d?sampler=gp&seed=1&preset=quadratic&compare=tpe,cmaes,random,gp`;
    const runs: ReplayRun[] = (["gp", "tpe", "cmaes", "random", "gp"] as const).map((id) => ({ id, trials: pointTrials([[0, 0]]) }));
    expect(createReplayUrl(settingsUrl, runs)).toBeNull();
  });
});

describe("readReplay validation", () => {
  const one = (page: SamplerPage, query: string, runs: ReplayRun[]) => {
    const url = createReplayUrl(`${base}#${page}?${query}`, runs);
    expect(url).not.toBeNull();
    return url!;
  };
  const valid = one("play-2d", "seed=1&preset=multimodal", [{ id: "tpe", trials: xTrials([0, 1]) }, { id: "random", trials: xTrials([-1, 4]) }]);
  const params = () => readRoute(new URL(valid).hash).share!;

  it("accepts the reference link", () => {
    expect(readReplay("play-2d", params())?.runs).toHaveLength(2);
  });

  it("rejects mismatched URL settings", () => {
    const edits: ((p: URLSearchParams) => void)[] = [
      (p) => p.delete("replay"),
      (p) => p.append("replay", p.get("replay")!),
      (p) => p.delete("preset"),
      (p) => p.set("preset", "unknown"),
      (p) => p.set("preset", "rosenbrock"),
      (p) => p.append("preset", "multimodal"),
      (p) => p.set("sampler", "gp"),
      (p) => p.set("sampler", "cmaes"),
      (p) => p.set("sampler", "random"),
      (p) => p.set("compare", "none"),
      (p) => p.set("compare", "gp"),
      (p) => p.set("compare", "random,gp"),
      (p) => p.set("compare", "random,random"),
      (p) => p.set("compare", "random,bogus"),
      (p) => p.set("compare", "tpe"),
      (p) => p.set("constraint", "band"),
    ];
    for (const edit of edits) {
      const p = params();
      edit(p);
      expect(readReplay("play-2d", p)).toBeNull();
    }
    expect(readReplay("play-3d", params())).toBeNull();
    const explicit = params();
    explicit.set("sampler", "tpe");
    explicit.set("compare", "random");
    expect(readReplay("play-2d", explicit)).not.toBeNull();
  });

  it("enforces constrained sampler and compare IDs", () => {
    const point = pointTrials([[3, 3]]);
    const constrained = one("play-3d", "seed=1&preset=multimodal&constraint=disk&compare=random", [{ id: "tpe", trials: point }, { id: "random", trials: point }]);
    expect(read(constrained)?.runs[0].trials[0]).toMatchObject({ violation: 0 });
    const gpUrl = `${base}#play-3d?seed=1&preset=multimodal&compare=gp`;
    const gpRuns: ReplayRun[] = [{ id: "tpe", trials: point }, { id: "gp", trials: point }];
    expect(createReplayUrl(gpUrl, gpRuns)).not.toBeNull();
    expect(createReplayUrl(`${gpUrl}&constraint=disk`, gpRuns)).toBeNull();
    expect(createReplayUrl(`${base}#play-3d?sampler=cmaes&seed=1&preset=multimodal&constraint=disk&compare=random`, [{ id: "cmaes", trials: point }, { id: "random", trials: point }])).toBeNull();
    expect(createReplayUrl(`${base}#play-3d?seed=1&preset=multimodal&constraint=circle`, [{ id: "tpe", trials: point }, { id: "random", trials: point }])).toBeNull();
  });

  it("rejects malformed, unknown-version, truncated, and out-of-domain payloads", () => {
    const value = replayValue(valid);
    const bytes = decodeBytes(value);
    expect(encodeBytes(bytes)).toBe(value);
    const mutate = (edit: (copy: Uint8Array) => Uint8Array) => encodeBytes(edit(bytes.slice()));
    const setCoordinate = (index: number, coordinate: number) => mutate((copy) => {
      new DataView(copy.buffer).setFloat64(4 + index * 8, coordinate, true);
      return copy;
    });
    const invalid = [
      "",
      "1.",
      "1",
      "2" + value.slice(1),
      "01" + value.slice(1),
      encodeBytes(bytes, "v1"),
      value.slice(0, -1),
      value.slice(0, -2),
      value + "A",
      value + "AAAA",
      value.replace(/.$/, "*"),
      `1.${"A".repeat(20_000)}`,
      mutate((copy) => copy.subarray(0, copy.length - 8)),
      mutate((copy) => { const longer = new Uint8Array(copy.length + 8); longer.set(copy); return longer; }),
      mutate((copy) => { copy[0] = 0; return copy; }),
      mutate((copy) => { copy[0] = 5; return copy; }),
      mutate((copy) => { copy[1] = 0; return copy; }),
      mutate((copy) => { copy[1] = 201; return copy; }),
      mutate((copy) => { copy[1] = 3; return copy; }),
      mutate((copy) => { copy[2] = 4; return copy; }),
      mutate((copy) => { copy[3] = 0; return copy; }),
      mutate((copy) => { copy[3] = 2; return copy; }),
      setCoordinate(1, Number.NaN),
      setCoordinate(2, Infinity),
      setCoordinate(3, -Infinity),
      setCoordinate(0, 5.000000000000001),
      setCoordinate(0, -6),
    ];
    for (const candidate of invalid) expect(read(withReplay(valid, candidate)), candidate.slice(0, 40)).toBeNull();
    // Non-canonical base64url spellings of the same bytes are rejected.
    const lastIndex = value.length - 1;
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const remainderBits = (bytes.length % 3) * 8 % 6;
    if (remainderBits !== 0) {
      const sibling = alphabet[alphabet.indexOf(value[lastIndex]) ^ 1];
      expect(read(withReplay(valid, value.slice(0, lastIndex) + sibling))).toBeNull();
    }
    expect(read(withReplay(valid, setCoordinate(0, 5)))?.runs[0].trials[0]).toMatchObject({ x: 5 });
    expect(read(withReplay(valid, setCoordinate(0, -5)))?.runs[0].trials[0]).toMatchObject({ x: -5 });
  });

  it("accepts the 4 x 200 play-3d maximum payload", () => {
    const runs: ReplayRun[] = (["tpe", "gp", "cmaes", "random"] as const).map((id, index) => ({ id, trials: randomTwoParamTrials(index, "multimodal", "none") }));
    const url = createReplayUrl(`${base}#play-3d?seed=1&preset=multimodal&compare=gp,cmaes,random`, runs)!;
    expect(replayValue(url).length).toBe(2 + Math.ceil((2 + 4 + 4 * 200 * 2 * 8) * 4 / 3));
    expect(read(url)?.runs).toEqual(runs);
  });
});
