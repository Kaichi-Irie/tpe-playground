import type { TwoParamConstraintPreset } from "./twoParamConstraints";
import type { buildTwoParamGpView } from "./twoParamGp";
import type { buildTwoParamCmaEsView, TwoParamSampler } from "./twoParamCmaEs";
import type { TwoParamTrial } from "./twoParamProblem";
import type { TwoParamProjectedPoint } from "./projectTwoParamSurface";
import { prepareTwoParamSurface, projectTwoParamSurface } from "./projectTwoParamSurface";
import { measurePlay3D } from "./play3dProfiling";
import type { Play3DSceneItem, Play3DSurfaceLayer } from "./play3dScene";
import { mergeDepthSorted, twoParamSurfaceMesh, type TwoParamSurfaceVertex } from "./twoParamSurfaceMesh";
import { createTopFieldItems, createTopGpFieldItems, createTopObjectiveTint, type createTopViewLayout, topTicks, type Play3DViewMode } from "./play3dTopView";
import { createTwoParamObjectiveView, type ObjectiveHeightScale } from "./twoParamObjectiveView";
import { useMemo } from "react";
import { getTwoParamObjective, type buildTwoParamView, type TwoParamObjectivePreset, type TwoParamProposal } from "./twoParamTpe";
import { buildCmaEsBell, buildCmaEsScene } from "./play3dCmaEsScene";
import { buildPlay3DCandidateScene } from "./play3dTpeScene";
import { createPotentialNormalizer, tpePotential } from "./tpePotential";

const noTrials = [] as const;
const densityLayers = ["good", "bad", "acquisition"] as const;

export interface Play3DSceneInput {
  viewMode: Play3DViewMode;
  setInspection: (text: string) => void;
  objectivePreset: TwoParamObjectivePreset;
  constraintPreset: TwoParamConstraintPreset;
  sampler: TwoParamSampler;
  model: ReturnType<typeof buildTwoParamView> | null;
  gpModel: ReturnType<typeof buildTwoParamGpView> | null;
  cmaEsModel: ReturnType<typeof buildTwoParamCmaEsView> | null;
  gpAcquisitionName: string;
  proposal: TwoParamProposal | null;
  nextPoint: { readonly x1: number; readonly x2: number } | null;
  visible: Record<"objective" | "observations" | "candidates" | "good" | "bad" | "acquisition", boolean>;
  gpVisible: Record<"objective" | "observations" | "mean" | "uncertainty" | "acquisition", boolean>;
  cmaEsVisible: Record<"objective" | "observations" | "ellipse" | "generation" | "meanPath", boolean>;
  randomTrials?: readonly TwoParamTrial[];
  randomVisible: Record<"objective" | "observations", boolean>;
}

type Layout = {
  compact: boolean;
  heightScale: ObjectiveHeightScale;
  topLayout: ReturnType<typeof createTopViewLayout>;
  project3D: (x1: number, x2: number, height: number) => TwoParamProjectedPoint;
};

// Objective inspection outlives individual models. Capture only the field it evaluates.
function prepareSurface(setInspection: (text: string) => void, mesh: TwoParamSurfaceVertex[][], key: Play3DSurfaceLayer,
  label: string, evaluate: (x1: number, x2: number) => number, feasible?: (x1: number, x2: number) => boolean) {
  return prepareTwoParamSurface(mesh, key, (x1, x2) => {
    setInspection(`${label} · x₁ = ${x1.toFixed(2)}, x₂ = ${x2.toFixed(2)} · value = ${evaluate(x1, x2).toPrecision(4)}`);
  }, feasible);
}

export function usePlay3DScene(props: Play3DSceneInput, layout: Layout) {
  const { viewMode, setInspection, objectivePreset, constraintPreset, sampler, model, gpModel, cmaEsModel, gpAcquisitionName,
    proposal, nextPoint, visible, gpVisible, cmaEsVisible, randomTrials, randomVisible } = props;
  const { compact, heightScale, topLayout, project3D } = layout;
  const isTop = viewMode === "top", isGp = sampler === "gp", isCmaEs = sampler === "cmaes", isRandom = sampler === "random";
  const objectiveDefinition = getTwoParamObjective(objectivePreset);
  const objectiveView = useMemo(() => createTwoParamObjectiveView(objectivePreset, constraintPreset), [objectivePreset, constraintPreset]);
  const objectiveVisible = isGp ? gpVisible.objective : isCmaEs ? cmaEsVisible.objective : isRandom ? randomVisible.objective : visible.objective;
  const observationsVisible = isGp ? gpVisible.observations : isCmaEs ? cmaEsVisible.observations : isRandom ? randomVisible.observations : visible.observations;
  const objectiveHeight = (value: number) => 0.25 + 0.75 * objectiveView.normalize(value, heightScale);
  const projectFloor = (x1: number, x2: number) => isTop ? topLayout.project(x1, x2) : project3D(x1, x2, 0);
  const cmaEsSnapshot = cmaEsModel?.snapshot;
  const highlightedGenIds = cmaEsVisible.generation && cmaEsModel
    ? (cmaEsModel.snapshot.generationProgress === 0 ? cmaEsModel.lastGenIds : cmaEsModel.currentGenIds) : null;
  const cmaEsBell = useMemo(() => !isTop && cmaEsSnapshot && cmaEsVisible.ellipse
    ? buildCmaEsBell(cmaEsSnapshot.ellipse) : [], [isTop, cmaEsSnapshot, cmaEsVisible.ellipse]);
  // Keep compact-screen detail stable while dragging: reuse the resting mesh
  // instead of flattening peaks and rebuilding topology at each drag boundary.
  const stride = compact ? 2 : 1;
  // Skipping samples of a stepped grid would split breakpoint pairs and slope its cliffs.
  const objectiveMesh = useMemo(() => isTop || !objectiveVisible ? [] : twoParamSurfaceMesh(objectiveView.grid, objectiveView.stepped ? 1 : stride,
    (point) => objectiveHeight(point.objective)), [isTop, objectiveVisible, objectiveView, stride, heightScale]);
  const densityMeshes = useMemo(() => measurePlay3D("density-grid-mesh", () => {
    const mesh = (key: "good" | "bad") => {
      if (isTop || !visible[key] || !model?.hasDensities) return [];
      const [low, high] = model.scales[key];
      return twoParamSurfaceMesh(model.grid, stride, (point) => (point[key] - low) / (high - low));
    };
    const acquisition = () => {
      if (isTop || !visible.acquisition || !model?.hasDensities) return [];
      const [low, high] = model.scales.acquisition;
      const signed = createPotentialNormalizer(low, high);
      return twoParamSurfaceMesh(model.grid, stride, (point) => 0.5 + 0.5 * signed(point.acquisition), (point) => signed(point.acquisition));
    };
    return { good: mesh("good"), bad: mesh("bad"), acquisition: acquisition() };
  }), [isTop, model, stride, visible.good, visible.bad, visible.acquisition]);
  const preparedObjective = useMemo(() => measurePlay3D("objective-surface-prepare", () =>
    prepareSurface(setInspection, objectiveMesh, "objective", "Objective contours", objectiveDefinition.evaluate, objectiveView.feasible)),
  [objectiveMesh, objectiveDefinition, objectiveView.feasible, setInspection]);
  const preparedDensities = useMemo(() => measurePlay3D("density-surface-prepare", () => ({
    good: prepareSurface(setInspection, densityMeshes.good, "good", "Good KDE ℓ(x)", (x1, x2) => model?.evaluate(x1, x2).good ?? 0),
    bad: prepareSurface(setInspection, densityMeshes.bad, "bad", "Bad KDE g(x)", (x1, x2) => model?.evaluate(x1, x2).bad ?? 0),
    acquisition: prepareSurface(setInspection, densityMeshes.acquisition, "acquisition", "Potential (−log ℓ/g)", (x1, x2) => tpePotential(model?.evaluate(x1, x2).acquisition ?? 0)),
  })), [densityMeshes, model, setInspection]);
  const preparedGp = useMemo(() => {
    if (isTop || !gpModel?.hasModel) return [];
    const fields = [
      { key: "mean", value: "mean", layer: "gp-mean", label: "Mean μ(x)" },
      { key: "uncertainty", value: "std", layer: "gp-uncertainty", label: "Uncertainty σ(x)" },
      { key: "acquisition", value: "acquisition", layer: "gp-acquisition", label: gpAcquisitionName },
    ] as const;
    return fields.filter(({ key }) => gpVisible[key]).map(({ key, value, layer, label }) => {
      const [low, high] = gpModel.scales[key];
      const mesh = twoParamSurfaceMesh(gpModel.grid, 1, (point) => key === "mean"
        ? objectiveHeight(point.mean) : (point[value] - low) / (high - low));
      return prepareSurface(setInspection, mesh, layer, label, (x1, x2) => gpModel.evaluate(x1, x2)[value]);
    });
  }, [isTop, gpModel, gpVisible.mean, gpVisible.uncertainty, gpVisible.acquisition, gpAcquisitionName, objectiveView, heightScale, setInspection]);
  // Objective geometry does not depend on the trial history.
  // Reuse the sorted surface and thousands of contour segments on each search step.
  const objectiveScene = useMemo(() => measurePlay3D("objective-project", () => {
    if (isTop || !objectiveVisible) return [];
    const items = projectTwoParamSurface(preparedObjective, project3D);
    objectiveView.contours.forEach(({ level, a, b, muted }, index) => {
      const height = objectiveHeight(level);
      const start = project3D(a.x1, a.x2, height);
      const end = project3D(b.x1, b.x2, height);
      items.push({ id: `contour-${index}`, kind: "segment", muted, depth: (start.depth + end.depth) / 2 + 0.01, points: [start.x, start.y, end.x, end.y], level });
    });
    for (const [lineIndex, line] of objectiveView.boundaries.entries()) {
      for (const onSurface of [false, true]) {
        const points = line.map(({ x1, x2, objective }) => project3D(x1, x2, onSurface ? objectiveHeight(objective) : 0));
        for (let index = 1; index < points.length; index++) {
          const a = points[index - 1], b = points[index];
          items.push({ id: `boundary-${lineIndex}-${onSurface}-${index}`, kind: "boundary", depth: (a.depth + b.depth) / 2 + 0.015, points: [a.x, a.y, b.x, b.y] });
        }
      }
    }
    return measurePlay3D("objective-sort", () => items.sort((a, b) => a.depth - b.depth));
  }), [isTop, preparedObjective, objectiveView, objectiveDefinition, heightScale, project3D, objectiveVisible]);
  const topTint = useMemo(() => isTop && objectiveVisible ? createTopObjectiveTint(objectiveDefinition.evaluate, objectiveView) : [],
    [isTop, objectiveVisible, objectiveDefinition, objectiveView]);
  const topFields = useMemo(() => {
    if (!isTop) return [];
    if (gpModel) return createTopGpFieldItems(gpModel, gpVisible);
    return model ? createTopFieldItems(model, visible) : [];
  }, [isTop, model, visible, gpModel, gpVisible]);
  const projectTrial = (x1: number, x2: number, value: number) => isTop
    ? topLayout.project(x1, x2) : project3D(x1, x2, objectiveHeight(value));
  const candidateScene = useMemo(() => buildPlay3DCandidateScene(
    proposal,
    visible.candidates,
    isTop ? (x1, x2) => topLayout.project(x1, x2) : project3D,
    setInspection,
    isTop ? { tickDirection: 1, includeFloorAnchor: false } : { tickDirection: -1, includeFloorAnchor: true },
  ), [proposal, visible.candidates, isTop, topLayout, project3D, setInspection]);
  const sceneTrials = cmaEsModel?.trials ?? gpModel?.trials ?? model?.trials ?? randomTrials ?? noTrials;
  const scene = useMemo(() => measurePlay3D("dynamic-project", () => {
    const items: Play3DSceneItem[] = [];
    if (isTop) {
      const line = (x1: number, x2: number, x3: number, x4: number) => {
        const a = topLayout.project(x1, x2), b = topLayout.project(x3, x4);
        return [a.x, a.y, b.x, b.y];
      };
      for (const item of topTint) {
        const [x1, x2, x3, x4] = item.points;
        items.push({ ...item, points: line(x1, x2, x3, x4) });
      }
      for (const tick of topTicks) {
        items.push(
          { id: `grid-x1-${tick}`, kind: "grid", depth: 0, points: line(tick, -5, tick, 5) },
          { id: `grid-x2-${tick}`, kind: "grid", depth: 0, points: line(-5, tick, 5, tick) },
        );
      }
      for (const item of topFields) {
        const [x1, x2, x3, x4] = item.points;
        items.push({ ...item, points: line(x1, x2, x3, x4) });
      }
      if (objectiveVisible) {
        objectiveView.contours.forEach(({ a, b, muted }, index) => {
          items.push({ id: `contour-${index}`, kind: "segment", muted, depth: 0, points: line(a.x1, a.x2, b.x1, b.x2) });
        });
        for (const [lineIndex, boundary] of objectiveView.boundaries.entries()) {
          for (let index = 1; index < boundary.length; index++) {
            const a = boundary[index - 1], b = boundary[index];
            items.push({ id: `boundary-${lineIndex}-${index}`, kind: "boundary", depth: 0, points: line(a.x1, a.x2, b.x1, b.x2) });
          }
        }
      }
      items.push(...candidateScene.items);
    } else {
      items.push(...candidateScene.items);
      for (const prepared of preparedGp) items.push(...projectTwoParamSurface(prepared, project3D));
      for (const key of densityLayers) {
        if (!visible[key] || !model?.hasDensities) continue;
        items.push(...projectTwoParamSurface(preparedDensities[key], project3D));
      }
    }
    if (cmaEsSnapshot) items.push(...buildCmaEsScene(
      cmaEsSnapshot, cmaEsBell, isTop ? projectFloor : project3D, isTop, cmaEsVisible.ellipse, cmaEsVisible.meanPath, setInspection,
    ));
    if (observationsVisible) for (const trial of sceneTrials) {
      const p = projectTrial(trial.x1, trial.x2, trial.value);
      const group = cmaEsModel ? (highlightedGenIds?.has(trial.id) ? "cmaes-current" : "cmaes-past")
        : isGp ? "gp" : isRandom ? "random" : !model?.hasPartition ? "unclassified" : model.goodIds.has(trial.id) ? "good" : "bad";
      const feasible = model ? model.feasibleIds.has(trial.id) : isRandom && constraintPreset !== "none" ? trial.violation === 0 : undefined;
      items.push({ id: `trial-${trial.id}`, kind: "trial", depth: p.depth + 0.02, x: p.x, y: p.y, group, feasible });
    }
    if (nextPoint) {
      const p = projectTrial(nextPoint.x1, nextPoint.x2, objectiveDefinition.evaluate(nextPoint.x1, nextPoint.x2));
      const floor = projectFloor(nextPoint.x1, nextPoint.x2);
      items.push({ id: "next-trial", kind: "proposal", depth: p.depth + 0.03, x: p.x, y: p.y, floorX: floor.x, floorY: floor.y });
    }
    return isTop ? items
      : measurePlay3D("merge-sort", () => mergeDepthSorted(objectiveScene, items.sort((a, b) => a.depth - b.depth)));
  // Projection and scaling depend exclusively on these immutable inputs.
  }), [model, isGp, isRandom, constraintPreset, sceneTrials, preparedGp, project3D, visible, cmaEsModel, cmaEsSnapshot, cmaEsBell, cmaEsVisible,
    objectiveVisible, observationsVisible, highlightedGenIds, nextPoint, objectiveView, heightScale, objectiveScene,
    preparedDensities, candidateScene, isTop, topLayout, topTint, topFields, setInspection]);
  return {
    scene, candidateScene, sceneTrials, projectFloor, projectTrial, objectiveVisible, observationsVisible,
    highlightedGenIds, cmaEsSnapshot, objectiveDefinition, objectiveView,
  };
}
