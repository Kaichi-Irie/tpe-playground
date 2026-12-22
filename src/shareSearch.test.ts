import { applyOptunaGpPreset, gpDefaults } from "./gpSettings";
import { describe, expect, it } from "vitest";
import { createShareUrl, labHashForStage, readRoute, readSharedSearch, readPlay2DSharedSearch, readPlay3DSharedSearch, type SharedSearch } from "./shareSearch";
import { applyOptunaPreset, bandwidthRange, candidateCounts, gammaRange, priorWeights, startupTrialCounts, weightOptions, type ModelSettings } from "./searchSettings";
import { objectivePresets, type ObjectivePreset } from "./objectives";
import { defaults, prior, runSearch, searchDefaults, trialLimit } from "./oneParamTpe";
import { movePlayback, emptyPlayback } from "./playback";
import { twoParamDefaultModelSettings, emptyTwoParamPlayback, moveTwoParamPlayback, twoParamObjectivePresets, twoParamSettings, type TwoParamObjectivePreset } from "./twoParamTpe";
import { optunaCmaEsPreset, twoParamCmaEsDefaults } from "./twoParamCmaEs";

const pageUrl = "https://kaichi-irie.github.io/tpe-playground/?tracking=123#about";
const legacyPlay2DUrl = "https://kaichi-irie.github.io/tpe-playground/#play-2d?seed=7&preset=boundary&gamma=0.15&bandwidth=0.73&bandwidthRule=scott&weights=ei&priorWeight=2&startupTrials=5&candidates=8";
const legacyPlay3DUrl = "https://kaichi-irie.github.io/tpe-playground/#play-3d?seed=99&preset=rosenbrock&gamma=0.35&bandwidth=0.82&bandwidthRule=optuna&weights=ei&priorWeight=0.5&startupTrials=20&candidates=64&mode=univariate";
const legacyConstrainedPlay3DUrl = "https://kaichi-irie.github.io/tpe-playground/#play-3d?seed=17&preset=quadratic&gamma=0.30&bandwidth=0.55&bandwidthRule=constant&weights=recency&priorWeight=0&startupTrials=2&candidates=4&mode=multivariate&constraint=band&infeasibleFilling=false";
const play2DDefaults: SharedSearch<ObjectivePreset> = {
  seed: 0, preset: "multimodal", settings: { ...defaults, ...searchDefaults, priorWeight: prior.weight },
};
const play3DDefaults: SharedSearch<TwoParamObjectivePreset> = {
  seed: twoParamSettings.seed, preset: "multimodal", settings: { ...twoParamDefaultModelSettings, bandwidthRule: "constant" },
};
const legacySamplerDefaults = { sampler: "tpe", cmaEsSettings: twoParamCmaEsDefaults, gpSettings: gpDefaults, compare: ["random"] };

function roundTripPlay2D(search: SharedSearch<ObjectivePreset>) {
  const url = createShareUrl(pageUrl, { page: "play-2d", preset: search.preset, settings: search.settings }, search.seed);
  return readSharedSearch(readRoute(new URL(url).hash).share, play2DDefaults, objectivePresets, trialLimit, 10);
}

function decodePlay3D(params: URLSearchParams | null) {
  return readPlay3DSharedSearch(params, play3DDefaults, twoParamObjectivePresets, twoParamSettings.count, 10);
}

describe("share links", () => {
  it("round-trips the CMA-ES Optuna preset", () => {
    const experiment = { page: "play-3d", sampler: "cmaes", preset: "quadratic", constraint: "none", cmaEsSettings: optunaCmaEsPreset } as const;
    const hash = new URL(createShareUrl(pageUrl, experiment, 7)).hash;
    expect(hash).toBe("#play-3d?sampler=cmaes&seed=7&preset=quadratic&cmaes=optuna");
    expect(decodePlay3D(readRoute(hash).share)).toEqual({
      ...play3DDefaults, seed: 7, preset: "quadratic", mode: "multivariate", constraint: "none", sampler: "cmaes", cmaEsSettings: optunaCmaEsPreset, gpSettings: gpDefaults, compare: ["random"],
    });
  });

  it("round-trips custom CMA-ES settings and a constraint without TPE parameters", () => {
    const cmaEsSettings = { sigma0: 2.31, populationSize: 24, x0: { x1: -4.5, x2: 5 } };
    const experiment = { page: "play-3d", sampler: "cmaes", preset: "rosenbrock", constraint: "disk", cmaEsSettings } as const;
    const hash = new URL(createShareUrl(pageUrl, experiment, 25)).hash;
    expect(hash).toBe("#play-3d?sampler=cmaes&seed=25&preset=rosenbrock&sigma0=2.31&popsize=24&x0x1=-4.5&x0x2=5&constraint=disk");
    expect(decodePlay3D(readRoute(hash).share)).toMatchObject({ seed: 25, preset: "rosenbrock", constraint: "disk", sampler: "cmaes", cmaEsSettings });
    expect(decodePlay3D(new URLSearchParams("sampler=cmaes&constraint=circle")).constraint).toBe("disk");
  });

  it.each([
    "sigma0=0&popsize=25&x0x1=-5.5&x0x2=5.5",
    "sigma0=1.001&popsize=5.5&x0x1=-0.1&x0x2=0.01",
    "sigma0=1e0&popsize=0x08&x0x1=Infinity&x0x2=%204",
  ])("rejects invalid CMA-ES settings in %s", (query) => {
    expect(decodePlay3D(new URLSearchParams(`sampler=cmaes&${query}`)).cmaEsSettings).toEqual(twoParamCmaEsDefaults);
  });

  it("keeps valid CMA-ES fields when another is invalid and ignores CMA-ES parameters on TPE links", () => {
    const settings = "sigma0=0.1&popsize=bad&x0x1=-5&x0x2=0.5";
    expect(decodePlay3D(new URLSearchParams(`sampler=cmaes&${settings}`)).cmaEsSettings)
      .toEqual({ sigma0: 0.1, populationSize: 6, x0: { x1: -5, x2: 0.5 } });
    expect(decodePlay3D(new URLSearchParams(`sampler=unknown&${settings}`))).toMatchObject(legacySamplerDefaults);
  });

  it.each([legacyPlay2DUrl, legacyPlay3DUrl, legacyConstrainedPlay3DUrl])("recreates the exact v1.0.0 URL %s", (url) => {
    const route = readRoute(new URL(url).hash);
    if (route.page === "play-2d") {
      const { seed, preset, settings } = readSharedSearch(route.share, play2DDefaults, objectivePresets, trialLimit, 10);
      expect(createShareUrl(pageUrl, { page: "play-2d", preset, sampler: "tpe", settings }, seed)).toBe(url);
    } else {
      const { seed, preset, mode, constraint, settings } = decodePlay3D(route.share);
      expect(createShareUrl(pageUrl, { page: "play-3d", preset, mode, constraint, settings }, seed)).toBe(url);
    }
  });

  it("shares default CMA-ES settings when omitted", () => {
    const experiment = { page: "play-3d", sampler: "cmaes", preset: "quadratic", constraint: "none" } as const;
    const url = createShareUrl(pageUrl, experiment, 42);
    expect(url).toBe(createShareUrl(pageUrl, { ...experiment, cmaEsSettings: twoParamCmaEsDefaults }, 42));
    expect(decodePlay3D(readRoute(new URL(url).hash).share).cmaEsSettings).toEqual(twoParamCmaEsDefaults);
  });

  it("reads existing Play 2D links with every linked setting", () => {
    const route = readRoute(new URL(legacyPlay2DUrl).hash);
    expect(route.page).toBe("play-2d");
    expect(readSharedSearch(route.share, play2DDefaults, objectivePresets, trialLimit, 10)).toStrictEqual({
      seed: 7, preset: "boundary",
      settings: {
        gamma: 0.15, bandwidth: 0.73, bandwidthRule: "scott", weights: "ei",
        priorWeight: 2, startupTrials: 5, candidates: 8,
      },
    });
  });

  it("reads existing unconstrained Play 3D links with every linked setting", () => {
    const route = readRoute(new URL(legacyPlay3DUrl).hash);
    expect(route.page).toBe("play-3d");
    expect(decodePlay3D(route.share)).toStrictEqual({
      ...legacySamplerDefaults, seed: 99, preset: "rosenbrock", mode: "univariate", constraint: "none",
      settings: {
        gamma: 0.35, bandwidth: 0.82, bandwidthRule: "optuna", weights: "ei",
        priorWeight: 0.5, startupTrials: 20, candidates: 64,
      },
    });
  });

  it("reads existing constrained Play 3D links with every linked setting", () => {
    const route = readRoute(new URL(legacyConstrainedPlay3DUrl).hash);
    expect(route.page).toBe("play-3d");
    expect(decodePlay3D(route.share)).toStrictEqual({
      ...legacySamplerDefaults, seed: 17, preset: "quadratic", mode: "multivariate", constraint: "band",
      settings: {
        gamma: 0.3, bandwidth: 0.55, bandwidthRule: "constant", weights: "recency",
        priorWeight: 0, startupTrials: 2, candidates: 4, infeasibleFilling: false,
      },
    });
  });

  it.each([
    ["", "play-3d"], ["#play", "play-2d"], ["#play-2d", "play-2d"], ["#play-3d", "play-3d"], ["#lab", "lab"], ["#about", "about"],
    ["#lab?seed=3", "lab"], ["#lab?stage=invalid", "lab"], ["#lab?stage=model-inputs", "lab"],
    ["#about?seed=3", "about"], ["#invalid?seed=3", "play-2d"], ["#play?seed=3", "play-2d"],
  ])("opens %s as %s without a settings payload", (hash, page) => {
    expect(readRoute(hash)).toEqual({ page, share: null });
  });

  it.each([["#lab?stage=density", 5], ["#lab?stage=CHOOSE", 7]])("opens %s at stage %i without shared settings", (hash, labStage) => {
    expect(readRoute(hash)).toEqual({ page: "lab", share: null, labStage });
  });

  it.each([
    [0, "#lab"], [1, "#lab?stage=observe"], [2, "#lab?stage=split"], [4, "#lab?stage=kernels"],
    [5, "#lab?stage=density"], [6, "#lab?stage=sample"], [7, "#lab?stage=choose"], [8, "#lab?stage=evaluate"],
  ])("writes stage %i as %s", (stage, hash) => {
    expect(labHashForStage(stage)).toBe(hash);
  });

  it.each([
    ["#play-2d", "play-2d"], ["#play-3d", "play-3d"],
  ])("opens shared settings from %s in %s regardless of the version parameter", (hash, page) => {
    for (const version of [undefined, "1", "2", "unknown"]) {
      const params = new URLSearchParams();
      if (version !== undefined) params.set("v", version);
      params.set("seed", "3");
      const route = readRoute(`${hash}?${params}`);
      expect(route.page).toBe(page);
      expect(route.share?.get("seed")).toBe("3");
    }
  });

  it("writes the Play 2D hash for new Play 2D share links", () => {
    const url = new URL(createShareUrl(pageUrl, { page: "play-2d", preset: play2DDefaults.preset, settings: play2DDefaults.settings }, play2DDefaults.seed));
    expect(url.hash).toMatch(/^#play-2d\?seed=/);
    expect(readRoute(url.hash).share?.has("v")).toBe(false);
  });

  it("copies current settings when the address still contains an earlier experiment", () => {
    const originalUrl = "https://kaichi-irie.github.io/tpe-playground/#play-2d?seed=3&preset=quadratic&gamma=0.15";
    const settings = { ...play2DDefaults.settings, gamma: 0.35 };
    const newUrl = createShareUrl(originalUrl, { page: "play-2d", preset: "boundary", settings }, 7);
    const originalShare = readRoute(new URL(originalUrl).hash).share;
    const newShare = readRoute(new URL(newUrl).hash).share;

    expect(readSharedSearch(originalShare, play2DDefaults, objectivePresets, trialLimit, 10)).toEqual({
      seed: 3, preset: "quadratic", settings: { ...play2DDefaults.settings, gamma: 0.15 },
    });
    expect(readSharedSearch(newShare, play2DDefaults, objectivePresets, trialLimit, 10)).toEqual({
      seed: 7, preset: "boundary", settings,
    });
  });

  it("preserves the base path and writes the Play 3D hash and density mode without tracking parameters", () => {
    const url = new URL(createShareUrl(pageUrl, { page: "play-3d", preset: "rosenbrock", mode: "univariate", constraint: "none", settings: play3DDefaults.settings }, 99));
    const route = readRoute(url.hash);
    expect(url.pathname).toBe("/tpe-playground/");
    expect(url.search).toBe("");
    expect(url.hash).toMatch(/^#play-3d\?seed=/);
    expect(route.share?.has("v")).toBe(false);
    expect(route.page).toBe("play-3d");
    expect(route.share?.has("sampler")).toBe(false);
    expect(decodePlay3D(route.share).mode).toBe("univariate");
    expect(route.share?.get("seed")).toBe("99");
    expect(route.share?.get("preset")).toBe("rosenbrock");
  });

  it("writes the constraint and infeasible filling only for constrained Play 3D links", () => {
    const experiment = { page: "play-3d", preset: "rosenbrock", mode: "univariate", constraint: "none" } as const;
    const shareUrl = (infeasibleFilling: boolean | undefined) =>
      createShareUrl(pageUrl, { ...experiment, constraint: "disk", settings: { ...play3DDefaults.settings, infeasibleFilling } }, 99);
    const unconstrained = createShareUrl(pageUrl, { ...experiment, settings: { ...play3DDefaults.settings, infeasibleFilling: false } }, 99);

    expect(unconstrained).not.toMatch(/constraint=|infeasibleFilling=/);
    expect(shareUrl(undefined)).toBe(`${unconstrained}&constraint=disk&infeasibleFilling=true`);
    expect(shareUrl(true)).toBe(`${unconstrained}&constraint=disk&infeasibleFilling=true`);
    expect(shareUrl(false)).toBe(`${unconstrained}&constraint=disk&infeasibleFilling=false`);
    const play2D = createShareUrl(pageUrl, { page: "play-2d", preset: play2DDefaults.preset, settings: { ...play2DDefaults.settings, infeasibleFilling: false } }, 99);
    expect(play2D).not.toMatch(/constraint=|infeasibleFilling=/);
  });

  it("decodes Play 3D defaults and falls back to an unconstrained search", () => {
    const unconstrained = { ...play3DDefaults, ...legacySamplerDefaults, mode: "multivariate", constraint: "none" };
    expect(decodePlay3D(null)).toStrictEqual(unconstrained);
    for (const query of ["infeasibleFilling=false", "constraint=none", "constraint=unknown", "constraint=__proto__"]) {
      expect(decodePlay3D(new URLSearchParams(query))).toStrictEqual(unconstrained);
    }
    expect(decodePlay3D(new URLSearchParams("mode=unknown&weights=ei"))).toStrictEqual({
      ...unconstrained, settings: { ...play3DDefaults.settings, weights: "ei" },
    });
  });

  it("decodes the constraint and infeasible filling for a constrained Play 3D search", () => {
    for (const query of ["constraint=disk", "constraint=disk&infeasibleFilling=true", "constraint=disk&infeasibleFilling=invalid"]) {
      expect(decodePlay3D(new URLSearchParams(query))).toEqual({
        ...play3DDefaults, ...legacySamplerDefaults, mode: "multivariate", constraint: "disk", settings: { ...play3DDefaults.settings, infeasibleFilling: true },
      });
    }
    expect(decodePlay3D(new URLSearchParams("constraint=disk&infeasibleFilling=false&weights=ei"))).toEqual({
      ...play3DDefaults, ...legacySamplerDefaults, mode: "multivariate", constraint: "disk", settings: { ...play3DDefaults.settings, weights: "uniform", infeasibleFilling: false },
    });
  });

  it("round-trips explorer defaults, preset IDs, and every model control value", () => {
    expect(roundTripPlay2D(play2DDefaults)).toEqual(play2DDefaults);
    const url = new URL(createShareUrl(pageUrl, { page: "play-3d", preset: play3DDefaults.preset, mode: "multivariate", constraint: "none", settings: play3DDefaults.settings }, play3DDefaults.seed));
    expect(decodePlay3D(readRoute(url.hash).share)).toEqual({ ...play3DDefaults, ...legacySamplerDefaults, mode: "multivariate", constraint: "none" });
    for (const preset of ["multimodal", "quadratic", "narrow", "boundary"] as const) {
      expect(roundTripPlay2D({ ...play2DDefaults, preset }).preset).toBe(preset);
    }
    for (const preset of ["multimodal", "quadratic", "rosenbrock"] as const) {
      expect(decodePlay3D(readRoute(`#play-3d?preset=${preset}`).share).preset).toBe(preset);
    }
    function checkSetting<Key extends keyof typeof play2DDefaults.settings>(key: Key, values: readonly (typeof play2DDefaults.settings)[Key][]) {
      for (const value of values) {
        const settings = { ...play2DDefaults.settings, [key]: value };
        expect(roundTripPlay2D({ ...play2DDefaults, settings }).settings[key]).toBe(value);
      }
    }
    const hundredths = (min: number, max: number, step: number) =>
      Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => Math.round((min + i * step) * 100) / 100);
    checkSetting("gamma", hundredths(gammaRange.min, gammaRange.max, gammaRange.step));
    checkSetting("bandwidth", hundredths(bandwidthRange.min, 10, bandwidthRange.step));
    checkSetting("bandwidthRule", ["constant", "scott", "optuna"]);
    checkSetting("weights", weightOptions.map(({ value }) => value));
    checkSetting("priorWeight", priorWeights);
    checkSetting("startupTrials", startupTrialCounts(trialLimit));
    checkSetting("candidates", candidateCounts);
  });

  it("uses dimension defaults for invalid fields while preserving valid fields including zero", () => {
    const { share } = readRoute("#play-2d?seed=0&preset=__proto__&gamma=0.14&bandwidth=0xff&bandwidthRule=adaptive&weights=bad&priorWeight=0&startupTrials=500&candidates=1e2");
    expect(readSharedSearch(share, play2DDefaults, objectivePresets, trialLimit, 10)).toEqual({
      ...play2DDefaults, seed: 0, settings: { ...play2DDefaults.settings, priorWeight: 0 },
    });
    const params = readRoute("#play-3d?seed=100&preset=boundary&gamma=Infinity&bandwidth=0&priorWeight=2&startupTrials=2").share;
    expect(decodePlay3D(params)).toEqual({
      ...play3DDefaults, ...legacySamplerDefaults, mode: "multivariate", constraint: "none", settings: { ...play3DDefaults.settings, priorWeight: 2, startupTrials: 2 },
    });
  });

  it("reproduces both trial sequences from a non-default configuration", () => {
    const seed = 0;
    const settings = {
      gamma: 0.15, bandwidth: 0.73, bandwidthRule: "constant", weights: "ei",
      priorWeight: 2, startupTrials: 2, candidates: 8,
    } as const;
    const one = roundTripPlay2D({ seed, preset: "boundary", settings });
    expect(runSearch(one.seed, 12, one.settings.priorWeight, { ...one.settings, objectivePreset: one.preset }))
      .toEqual(runSearch(seed, 12, settings.priorWeight, { ...settings, objectivePreset: "boundary" }));

    const fragment = new URL(createShareUrl(pageUrl, { page: "play-3d", preset: "rosenbrock", mode: "univariate", constraint: "none", settings }, seed)).hash;
    const two = decodePlay3D(readRoute(fragment).share);
    expect(moveTwoParamPlayback(emptyTwoParamPlayback(), 12, two.seed, two.mode, { ...two.settings, objectivePreset: two.preset }))
      .toEqual(moveTwoParamPlayback(emptyTwoParamPlayback(), 12, seed, "univariate", { ...settings, objectivePreset: "rosenbrock" }));
  });

  it("round-trips a constrained Play 3D search and reproduces its trial sequence", () => {
    const seed = 17;
    const mode = "univariate";
    const objectivePreset = "quadratic";
    const constraintPreset = "band";
    const settings = { ...play3DDefaults.settings, startupTrials: 2, infeasibleFilling: false };
    const url = createShareUrl(pageUrl, { page: "play-3d", preset: objectivePreset, mode, constraint: constraintPreset, settings }, seed);
    const route = readRoute(new URL(url).hash);
    const shared = decodePlay3D(route.share);

    expect(route.page).toBe("play-3d");
    expect(shared).toEqual({ ...legacySamplerDefaults, seed, preset: objectivePreset, settings, mode, constraint: constraintPreset });
    expect(moveTwoParamPlayback(emptyTwoParamPlayback(), 12, shared.seed, shared.mode, {
      ...shared.settings, objectivePreset: shared.preset, constraintPreset: shared.constraint,
    })).toEqual(moveTwoParamPlayback(emptyTwoParamPlayback(), 12, seed, mode, { ...settings, objectivePreset, constraintPreset }));
  });
});

describe("Optuna share alias", () => {
  it("overrides model parameters with the preset over each page's defaults", () => {
    const params = new URLSearchParams("seed=17&preset=quadratic&tpe=optuna&mode=univariate&constraint=band&infeasibleFilling=false&gamma=0.3&bandwidth=0.73&bandwidthRule=constant&weights=ei&priorWeight=0&startupTrials=2&candidates=4");
    const preset = {
      gamma: 0.1, bandwidthRule: "optuna", weights: "optuna", priorWeight: 1,
      startupTrials: 10, candidates: 24, infeasibleFilling: true,
    };
    expect(decodePlay3D(params)).toEqual({
      ...legacySamplerDefaults, seed: 17, preset: "quadratic", mode: "univariate", constraint: "band",
      settings: { ...preset, bandwidth: play3DDefaults.settings.bandwidth },
    });
    expect(readSharedSearch(params, play2DDefaults, objectivePresets, trialLimit, 10)).toEqual({
      seed: 17, preset: "quadratic", settings: { ...preset, bandwidth: play2DDefaults.settings.bandwidth },
    });
  });

  it("ignores unknown aliases and accepts the standalone Optuna bandwidth rule and weights", () => {
    const params = new URLSearchParams("mode=univariate&tpe=unknown&gamma=0.35&bandwidthRule=optuna&weights=optuna");
    expect(decodePlay3D(params)).toEqual({
      ...play3DDefaults, ...legacySamplerDefaults, mode: "univariate", constraint: "none",
      settings: { ...play3DDefaults.settings, gamma: 0.35, bandwidthRule: "optuna", weights: "optuna" },
    });
  });

  it("writes only the alias when all preset values match, ignoring the Constant width", () => {
    const settings = { ...applyOptunaPreset(play3DDefaults.settings), bandwidth: 0.73 };
    const experiment = { page: "play-3d", preset: "rosenbrock", mode: "univariate", constraint: "disk" } as const;
    const url = createShareUrl(pageUrl, { ...experiment, settings }, 17);
    expect(new URL(url).hash).toBe("#play-3d?seed=17&preset=rosenbrock&tpe=optuna&mode=univariate&constraint=disk");
    expect(createShareUrl(pageUrl, { page: "play-2d", preset: "boundary", settings }, 17))
      .toContain("#play-2d?seed=17&preset=boundary&tpe=optuna");
    for (const change of [
      { gamma: 0.2 }, { bandwidthRule: "constant" }, { weights: "uniform" }, { priorWeight: 0 },
      { startupTrials: 2 }, { candidates: 8 }, { infeasibleFilling: false },
    ] as const) {
      const individual = createShareUrl(pageUrl, { ...experiment, settings: { ...settings, ...change } }, 17);
      expect(individual).not.toContain("tpe=");
      expect(individual).toContain("bandwidth=0.73");
    }
  });
});


describe("Play 2D GP links", () => {
  const decode = (params: URLSearchParams | null) => readPlay2DSharedSearch(params, play2DDefaults, objectivePresets, trialLimit, 10);

  it("round-trips the Optuna preset and preserves inactive settings", () => {
    const gpSettings = applyOptunaGpPreset(gpDefaults);
    const experiment = { page: "play-2d", preset: "boundary", sampler: "gp", gpSettings } as const;
    const hash = new URL(createShareUrl(pageUrl, experiment, 25)).hash;
    expect(hash).toBe("#play-2d?sampler=gp&seed=25&preset=boundary&gp=optuna");
    expect(decode(readRoute(hash).share)).toEqual({ ...play2DDefaults, seed: 25, preset: "boundary", sampler: "gp", gpSettings, compare: ["random"] });
    const edited = { ...gpSettings, beta: 3.1, lengthScale: 4.25 };
    const editedHash = new URL(createShareUrl(pageUrl, { ...experiment, gpSettings: edited }, 25)).hash;
    expect(decode(readRoute(editedHash).share).gpSettings).toEqual(edited);
  });

  it("round-trips all custom values independently of inactive TPE settings", () => {
    const gpSettings = { kernel: "rbf", acquisition: "ei", lengthScaleRule: "manual", lengthScale: 0.25, beta: 0, xi: 0.23, noise: 0.001, startupTrials: 5 } as const;
    const hash = new URL(createShareUrl(pageUrl, { page: "play-2d", preset: "quadratic", sampler: "gp", gpSettings }, 7)).hash;
    expect(hash).toBe("#play-2d?sampler=gp&seed=7&preset=quadratic&kernel=rbf&acq=ei&lsRule=manual&ls=0.25&beta=0&xi=0.23&noise=0.001&startupTrials=5");
    expect(decode(readRoute(hash).share)).toEqual({ ...play2DDefaults, seed: 7, preset: "quadratic", sampler: "gp", gpSettings, compare: ["random"] });
  });

  it("validates individual GP values and preserves v1.0.0 TPE links", () => {
    const invalid = new URLSearchParams("sampler=gp&kernel=invalid&acq=invalid&lsRule=invalid&ls=0.24&beta=5&xi=0.005&noise=0.003&startupTrials=11");
    expect(decode(invalid).gpSettings).toEqual(gpDefaults);
    const legacy = readRoute(new URL(legacyPlay2DUrl).hash).share;
    expect(decode(legacy)).toEqual({ ...readSharedSearch(legacy, play2DDefaults, objectivePresets, trialLimit, 10), sampler: "tpe", gpSettings: gpDefaults, compare: ["random"] });
  });
});

it("round-trips custom Play 3D GP links with a constraint and keeps TPE defaults", () => {
  const gpSettings = { ...gpDefaults, kernel: "rbf", lengthScaleRule: "manual", lengthScale: 2.45, noise: 0.001, startupTrials: 200 } as const;
  const experiment = { page: "play-3d", sampler: "gp", preset: "quadratic", constraint: "disk", gpSettings } as const;
  const hash = new URL(createShareUrl(pageUrl, experiment, 17)).hash;
  expect(hash).toBe("#play-3d?sampler=gp&seed=17&preset=quadratic&kernel=rbf&acq=ucb&lsRule=manual&ls=2.45&beta=2&xi=0.01&noise=0.001&startupTrials=200&constraint=disk");
  expect(decodePlay3D(readRoute(hash).share)).toMatchObject({
    sampler: "gp", seed: 17, preset: "quadratic", constraint: "disk", gpSettings, settings: { startupTrials: play3DDefaults.settings.startupTrials },
  });
  expect(decodePlay3D(new URLSearchParams("sampler=gp&constraint=circle")).constraint).toBe("disk");
});

it("round-trips the Play 3D Optuna GP preset and defaults invalid GP settings", () => {
  const gpSettings = applyOptunaGpPreset({ ...gpDefaults, lengthScale: 3, beta: 1.5 });
  const hash = new URL(createShareUrl(pageUrl, { page: "play-3d", sampler: "gp", preset: "rosenbrock", constraint: "none", gpSettings }, 21)).hash;
  expect(hash).toBe("#play-3d?sampler=gp&seed=21&preset=rosenbrock&gp=optuna&ls=3&beta=1.5");
  expect(decodePlay3D(readRoute(hash).share).gpSettings).toEqual(gpSettings);
  expect(decodePlay3D(new URLSearchParams("sampler=gp&kernel=invalid&ls=42&startupTrials=201")).gpSettings).toEqual(gpDefaults);
  expect(decodePlay3D(new URLSearchParams("sampler=unknown&acq=ei")).sampler).toBe("tpe");
});

describe("ignored replay parameters", () => {
  const decode2D = (params: URLSearchParams | null) => readPlay2DSharedSearch(params, play2DDefaults, objectivePresets, trialLimit, 10);
  const replays = ["replay=1.AAAAQUJDRA_-AAAAQUJDRA_-", "replay=1.incomplete", "replay=", "replay=1.a&replay=1.b"];

  it.each(replays)("opens Play 2D settings and ignores %s", (replay) => {
    const route = readRoute(`#play-2d?sampler=gp&seed=25&preset=boundary&gp=optuna&compare=tpe&${replay}`);
    expect(route.page).toBe("play-2d");
    expect(decode2D(route.share)).toEqual({
      ...play2DDefaults, seed: 25, preset: "boundary", sampler: "gp", gpSettings: applyOptunaGpPreset(gpDefaults), compare: ["tpe"],
    });
    const legacy = readRoute(`${new URL(legacyPlay2DUrl).hash}&${replay}`).share;
    expect(decode2D(legacy)).toEqual(decode2D(readRoute(new URL(legacyPlay2DUrl).hash).share));
  });

  it.each(replays)("opens Play 3D settings and ignores %s", (replay) => {
    const route = readRoute(`${new URL(legacyConstrainedPlay3DUrl).hash}&compare=none&${replay}`);
    expect(route.page).toBe("play-3d");
    expect(decodePlay3D(route.share)).toStrictEqual({
      ...legacySamplerDefaults, seed: 17, preset: "quadratic", mode: "multivariate", constraint: "band", compare: [],
      settings: {
        gamma: 0.3, bandwidth: 0.55, bandwidthRule: "constant", weights: "recency",
        priorWeight: 0, startupTrials: 2, candidates: 4, infeasibleFilling: false,
      },
    });
    const unconstrained = readRoute(`${new URL(legacyPlay3DUrl).hash}&compare=cmaes,gp,random&${replay}`).share;
    expect(decodePlay3D(unconstrained)).toMatchObject({ seed: 99, preset: "rosenbrock", mode: "univariate", constraint: "none", compare: ["cmaes", "gp", "random"] });
    const cmaEs = readRoute(`#play-3d?sampler=cmaes&seed=7&preset=quadratic&cmaes=optuna&${replay}`).share;
    expect(decodePlay3D(cmaEs)).toMatchObject({ seed: 7, preset: "quadratic", sampler: "cmaes", cmaEsSettings: optunaCmaEsPreset });
  });

  it.each([["#play-2d", "play-2d"], ["#play-3d", "play-3d"]] as const)("falls back to default settings for %s with only a replay", (hash, page) => {
    const route = readRoute(`${hash}?replay=1.abc`);
    expect(route.page).toBe(page);
    expect(route.share).not.toBeNull();
    if (page === "play-2d") {
      expect(decode2D(route.share)).toEqual({ ...play2DDefaults, sampler: "tpe", gpSettings: gpDefaults, compare: ["random"] });
    } else {
      expect(decodePlay3D(route.share)).toStrictEqual({ ...play3DDefaults, ...legacySamplerDefaults, mode: "multivariate", constraint: "none" });
    }
  });

  it("creates a settings-only link from an old replay URL", () => {
    const replayUrl = `https://example.org/tpe-playground/?extra=1#play-3d?preset=quadratic&gamma=0.1&replay=1.${"A".repeat(20000)}`;
    const shared = decodePlay3D(readRoute(new URL(replayUrl).hash).share);
    const url = createShareUrl(replayUrl, { page: "play-3d", preset: shared.preset, mode: shared.mode, constraint: shared.constraint, settings: shared.settings, compare: shared.compare }, shared.seed);
    expect(url).toBe(`https://example.org/tpe-playground/#play-3d?seed=${shared.seed}&preset=quadratic&gamma=0.10&bandwidth=0.65&bandwidthRule=constant&weights=uniform&priorWeight=1&startupTrials=10&candidates=24&mode=multivariate`);
    expect(url).not.toMatch(/replay=|extra=/);
  });
});

describe("share links after a mid-run setting change", () => {
  const settings2D = { ...play2DDefaults.settings, gamma: 0.25, startupTrials: 5 };
  const settings3D = { ...play3DDefaults.settings, gamma: 0.25, startupTrials: 5, infeasibleFilling: true };

  it("shares the latest Play 2D γ independently of trial history and restarts at trial zero", () => {
    const seed = 11;
    const preset = "boundary" as const;
    const latest = { ...settings2D, gamma: 0.1 };
    const config = (settings: typeof play2DDefaults.settings) => ({ ...settings, objectivePreset: preset });
    const atTwenty = movePlayback(emptyPlayback(), 20, seed, settings2D.priorWeight, config(settings2D));
    const atFifty = movePlayback(atTwenty, 50, seed, latest.priorWeight, config(latest));
    expect(atFifty.trials).toHaveLength(50);
    expect(atFifty.proposals[19].trace.config.gamma).toBe(0.25);
    expect(atFifty.proposals[20].trace.config.gamma).toBe(0.1);

    const experiment = { page: "play-2d", preset, settings: latest, compare: ["gp", "random"] } as const;
    const histories = [emptyPlayback(), atTwenty, atFifty];
    expect(histories.map(({ trials }) => trials.length)).toEqual([0, 20, 50]);
    const urls = histories.map(() => createShareUrl(pageUrl, experiment, seed));
    expect(new Set(urls).size).toBe(1);
    expect(urls[0]).not.toContain("replay=");

    const route = readRoute(new URL(urls[0]).hash);
    expect(route.page).toBe("play-2d");
    const shared = readPlay2DSharedSearch(route.share, play2DDefaults, objectivePresets, trialLimit, 10);
    expect(shared).toEqual({ seed, preset, settings: latest, sampler: "tpe", gpSettings: gpDefaults, compare: ["gp", "random"] });
    const fresh = emptyPlayback();
    expect(fresh.trials).toHaveLength(0);
    const replayed = movePlayback(fresh, 50, shared.seed, shared.settings.priorWeight, config(shared.settings));
    const tpe = replayed.proposals.filter((proposal) => proposal.method === "tpe");
    expect(replayed.proposals[latest.startupTrials].method).toBe("tpe");
    expect(tpe.every((proposal) => proposal.trace.config.gamma === 0.1)).toBe(true);
    expect(replayed).toEqual(movePlayback(emptyPlayback(), 50, seed, latest.priorWeight, config(latest)));
  });

  it("shares the latest Play 3D γ independently of trial history and restarts at trial zero", () => {
    const seed = 17;
    const preset = "quadratic" as const;
    const mode = "univariate" as const;
    const constraint = "disk" as const;
    const latest = { ...settings3D, gamma: 0.1 };
    const config = (settings: ModelSettings) => ({ ...settings, objectivePreset: preset, constraintPreset: constraint });
    const atTwenty = moveTwoParamPlayback(emptyTwoParamPlayback(), 20, seed, mode, config(settings3D));
    const atFifty = moveTwoParamPlayback(atTwenty, 50, seed, mode, config(latest));
    expect(atFifty.trials).toHaveLength(50);
    expect(atFifty.proposals[19].trace.config.gamma).toBe(0.25);
    expect(atFifty.proposals[20].trace.config.gamma).toBe(0.1);

    const experiment = { page: "play-3d", preset, mode, constraint, settings: latest, compare: [] } as const;
    const histories = [emptyTwoParamPlayback(), atTwenty, atFifty];
    expect(histories.map(({ trials }) => trials.length)).toEqual([0, 20, 50]);
    const urls = histories.map(() => createShareUrl(pageUrl, experiment, seed));
    expect(new Set(urls).size).toBe(1);
    expect(urls[0]).not.toContain("replay=");

    const route = readRoute(new URL(urls[0]).hash);
    expect(route.page).toBe("play-3d");
    const shared = decodePlay3D(route.share);
    expect(shared).toMatchObject({ seed, preset, mode, constraint, settings: latest, sampler: "tpe", compare: [] });
    const fresh = emptyTwoParamPlayback();
    expect(fresh.trials).toHaveLength(0);
    const replayed = moveTwoParamPlayback(fresh, 50, shared.seed, shared.mode, config(shared.settings));
    const tpe = replayed.proposals.filter((proposal) => proposal.method === "tpe");
    expect(tpe.length).toBeGreaterThan(0);
    expect(tpe.every((proposal) => proposal.trace.config.gamma === 0.1)).toBe(true);
    expect(replayed).toEqual(moveTwoParamPlayback(emptyTwoParamPlayback(), 50, seed, mode, config(latest)));
  });
});

it("round-trips every Play 3D preset with each sampler and supported constraints", () => {
  for (const preset of Object.keys(twoParamObjectivePresets) as TwoParamObjectivePreset[]) {
    for (const sampler of ["tpe", "gp", "cmaes", "random"] as const) for (const constraint of sampler === "tpe" || sampler === "random" ? ["none", "disk", "band", "halfplane"] as const : ["none"] as const) {
      const url = createShareUrl(pageUrl, sampler === "tpe" ? { page: "play-3d", preset, sampler, constraint, mode: "multivariate", settings: play3DDefaults.settings } : sampler === "gp" ? { page: "play-3d", preset, sampler, constraint, gpSettings: gpDefaults } : { page: "play-3d", preset, sampler, constraint }, 7);
      expect(decodePlay3D(readRoute(new URL(url).hash).share)).toMatchObject({ preset, sampler, constraint, seed: 7 });
    }
  }
});

it("round-trips random sampler links and comparison choices", () => {
  const decode2 = (params: URLSearchParams | null) => readPlay2DSharedSearch(params, play2DDefaults, objectivePresets, trialLimit, 10);
  for (const page of ["play-2d", "play-3d"] as const) {
    const experiment = page === "play-2d" ? { page, sampler: "random", preset: "quadratic" } as const : { page, sampler: "random", preset: "quadratic", constraint: "disk" } as const;
    const decode = page === "play-2d" ? decode2 : decodePlay3D;
    for (const [compare, expected] of [[ ["tpe"], ["tpe"] ], [ [], [] ], [ ["gp"], page === "play-3d" ? [] : ["gp"] ], [ ["random"], [] ]] as const) {
      const url = new URL(createShareUrl(pageUrl, { ...experiment, compare }, 7));
      const params = readRoute(url.hash).share;
      expect(decode(params)).toMatchObject({ sampler: "random", seed: 7, preset: "quadratic", compare: expected });
      if (compare[0] === "tpe") expect(params?.has("compare")).toBe(false);
      if (compare.length === 0) expect(params?.get("compare")).toBe("none");
      if (page === "play-3d") expect(params?.get("constraint")).toBe("disk");
    }
  }
  expect(decodePlay3D(new URLSearchParams("sampler=random&constraint=circle")).constraint).toBe("disk");
  expect(decodePlay3D(new URLSearchParams("sampler=random&compare=gp")).compare).toEqual(["gp"]);
  expect(decode2(null).compare).toEqual(["random"]);
  expect(decodePlay3D(null).compare).toEqual(["random"]);
});
