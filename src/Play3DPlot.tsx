import { usePlay3DScene, type Play3DSceneInput } from "./usePlay3DScene";
import { Play3DCanvas } from "./Play3DCanvas";
import { fitPlay3DViewBox, hitTestPlay3DScene } from "./play3dScene";
import { clampTopPan, createTopViewLayout, formatTopGpInspection, formatTopInspection, initialTopView, topTicks, type Play3DViewMode, type TopViewState } from "./play3dTopView";
import { usePlotSize } from "./usePlotSize";
import type { ObjectiveHeightScale } from "./twoParamObjectiveView";
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent } from "react";

const initialView = { yaw: -0.65, pitch: 0.5, zoom: 1 };
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const emptyFloor = [] as const;

type Camera = typeof initialView;

/** Committed camera state; in-flight drags and unflushed rotation frames are not included. */
export interface Play3DCamera {
  view: Camera;
  topView: TopViewState;
  heightScale: ObjectiveHeightScale;
}

function createProjection(view: Camera) {
  const cosYaw = Math.cos(view.yaw), sinYaw = Math.sin(view.yaw);
  const cosPitch = Math.cos(view.pitch), sinPitch = Math.sin(view.pitch);
  return (x: number, y: number, height: number) => {
    const u = x * cosYaw - y * sinYaw;
    const v = x * sinYaw + y * cosYaw;
    const z = height * 4;
    return { x: 500 + u * 48 * view.zoom, y: 350 + (v * sinPitch - z * cosPitch) * 48 * view.zoom, depth: v * cosPitch + z * sinPitch };
  };
}

function fitPerspective(view: Camera, project3D: ReturnType<typeof createProjection>, sceneWidth: number, sceneHeight: number, topClearance: number) {
  // Fit the projected unit-height volume; user zoom remains independent of fitting.
  const bounds = [-5, 5].flatMap((x) => [-5, 5].flatMap((y) => [0, 1].map((z) => {
    const p = project3D(x, y, z);
    return { x: 500 + (p.x - 500) / view.zoom, y: 350 + (p.y - 350) / view.zoom };
  })));
  const minX = Math.min(...bounds.map((p) => p.x)), maxX = Math.max(...bounds.map((p) => p.x));
  const minY = Math.min(...bounds.map((p) => p.y)), maxY = Math.max(...bounds.map((p) => p.y));
  // Fit below the mobile corner controls, then add their space back to the viewBox.
  const aspect = sceneWidth / Math.max(1, sceneHeight - topClearance);
  const fitWidth = Math.max(maxX - minX + 64, (maxY - minY + 96) * aspect);
  const fitHeight = fitWidth * sceneHeight / sceneWidth;
  return {
    x: (minX + maxX - fitWidth) / 2,
    y: (minY + maxY - fitHeight - topClearance * fitWidth / sceneWidth) / 2,
    width: fitWidth,
    height: fitHeight,
  };
}

export interface Play3DPlotProps extends Play3DSceneInput {
  setViewMode: (mode: Play3DViewMode) => void;
  onRotate: () => void;
  rotateGuideId?: string;
  /** Read once on mount to restore a previous visit. */
  initialCamera?: Play3DCamera;
  /** Must be stable; receives each committed camera so the parent need not re-render. */
  onCameraChange?: (camera: Play3DCamera) => void;
}

function useCameraFrame() {
  const cameraFrame = useRef<number | null>(null);
  useEffect(() => () => {
    if (cameraFrame.current !== null) cancelAnimationFrame(cameraFrame.current);
  }, []);
  return cameraFrame;
}

export const Play3DPlot = memo(function Play3DPlot(props: Play3DPlotProps) {
  const { viewMode, setViewMode, onRotate, rotateGuideId, initialCamera, onCameraChange, setInspection, constraintPreset,
    sampler, model, gpModel, cmaEsModel, gpAcquisitionName, proposal, nextPoint, visible, gpVisible, cmaEsVisible } = props;
  const isGp = sampler === "gp", isCmaEs = sampler === "cmaes", isRandom = sampler === "random";
  const constrained = constraintPreset !== "none";
  const showRotateGuide = !!rotateGuideId;
  const { ref: sceneRef, width: sceneWidth, height: sceneHeight, typeScale, measured } = usePlotSize();
  const compact = sceneWidth < 640;
  const [heightScale, setHeightScale] = useState<ObjectiveHeightScale>(initialCamera?.heightScale ?? "log");
  const [view, setView] = useState(initialCamera?.view ?? initialView);
  const [topView, setTopView] = useState(initialCamera?.topView ?? initialTopView);
  useEffect(() => { onCameraChange?.({ view, topView, heightScale }); }, [onCameraChange, view, topView, heightScale]);
  const isTop = viewMode === "top";
  const pannable = isTop && topView.zoom > 1;
  const topClipId = useId();
  const topLayout = useMemo(() => createTopViewLayout(sceneWidth, sceneHeight, topView), [sceneWidth, sceneHeight, topView]);
  const { x: plotX, y: plotY, size: plotSize } = topLayout.plotRect;
  const topClip = useMemo(() => ({ x: plotX, y: plotY, width: plotSize, height: plotSize }), [plotX, plotY, plotSize]);
  const topDrag = useRef<{ x: number; y: number; id: number } | null>(null);
  const topDidPan = useRef(false);
  const [focusedCandidate, setFocusedCandidate] = useState<number | null>(null);
  useEffect(() => setFocusedCandidate(null), [sampler]);
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  const cameraFrame = useCameraFrame();
  const pendingRotation = useRef({ yaw: 0, pitch: 0 });
  function flushRotation() {
    if (cameraFrame.current !== null) cancelAnimationFrame(cameraFrame.current);
    cameraFrame.current = null;
    const { yaw, pitch } = pendingRotation.current;
    pendingRotation.current = { yaw: 0, pitch: 0 };
    if (yaw || pitch) rotate(yaw, pitch);
  }
  function endDrag(event: PointerEvent<SVGSVGElement>) {
    if (topDrag.current?.id === event.pointerId) topDrag.current = null;
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    flushRotation();
  }
  const project3D = useMemo(() => createProjection(view), [view]);
  const topClearance = sceneWidth <= 700 && typeof window !== "undefined" && window.matchMedia?.("(max-width: 700px)").matches ? 34 : 0;
  const perspectiveBox = useMemo(() => fitPerspective(view, project3D, sceneWidth, sceneHeight, topClearance),
    [view, project3D, sceneWidth, sceneHeight, topClearance]);
  const { x: viewX, width: fitWidth } = perspectiveBox;
  const chartZoom = isTop ? 1 : fitWidth / sceneWidth;
  const labelScale = chartZoom * typeScale;
  const heightLabel = isGp ? "Height · 1" : isRandom || (isCmaEs && (!cmaEsModel || !cmaEsVisible.ellipse)) ? "Objective · 1" : "Objective / Density · 1";
  const heightLabelRef = useRef<SVGTextElement>(null);
  const [heightLabelWidth, setHeightLabelWidth] = useState(0);
  useLayoutEffect(() => {
    const label = heightLabelRef.current;
    if (label) setHeightLabelWidth(label.getComputedTextLength());
  }, [chartZoom, typeScale, isTop, heightLabel]);
  const viewBox = isTop ? topLayout.viewBox : perspectiveBox;
  const sceneBox = `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`;
  const {
    scene, candidateScene, sceneTrials, projectFloor, projectTrial, objectiveVisible, observationsVisible,
    highlightedGenIds, cmaEsSnapshot, objectiveDefinition, objectiveView,
  } = usePlay3DScene(props, { compact, heightScale, topLayout, project3D });

  function inspectAt(event: Pick<PointerEvent<SVGSVGElement>, "currentTarget" | "target" | "clientX" | "clientY">) {
    if (drag.current || topDrag.current || event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const fit = fitPlay3DViewBox(viewBox, rect.width, rect.height);
    const x = (event.clientX - rect.left - fit.x) / fit.scale;
    const y = (event.clientY - rect.top - fit.y) / fit.scale;
    if (isTop) {
      if (topLayout.contains(x, y)) {
        const candidateHit = hitTestPlay3DScene([], x, y, 3 / fit.scale, candidateScene.hitTargets, fit.scale);
        if (candidateHit?.kind === "candidate" || candidateHit?.kind === "axis-candidate") {
          candidateHit.inspect();
          return;
        }
      }
      const point = topLayout.unproject(x, y);
      if (!point) setInspection("");
      else if (gpModel) setInspection(formatTopGpInspection(point, gpModel, gpVisible, gpAcquisitionName, objectiveView.feasible));
      else if (model) setInspection(formatTopInspection(point, model, visible, objectiveView.feasible));
      else {
        const { x1, x2 } = point;
        const values = cmaEsModel && cmaEsVisible.ellipse ? cmaEsModel.evaluate(x1, x2) : null;
        const objective = values?.objective ?? objectiveDefinition.evaluate(x1, x2);
        const feasibility = objectiveView.feasible?.(x1, x2) === false ? " · Infeasible" : "";
        const density = values ? ` · CMA-ES log p(x) = ${values.logDensity.toPrecision(4)}` : "";
        setInspection(`x₁ = ${x1.toFixed(3)}, x₂ = ${x2.toFixed(3)} · f(x) = ${objective.toPrecision(4)}${feasibility}${density}`);
      }
      return;
    }
    // Surfaces and candidates are pixels now; find the topmost painted item.
    const hit = hitTestPlay3DScene(scene, x, y, 3 / fit.scale, candidateScene.hitTargets, fit.scale);
    if (hit?.kind === "triangle") hit.inspect(hit.x1, hit.x2);
    else if (hit?.kind === "segment" && hit.level !== undefined) setInspection(`Objective contour · f(x) = ${hit.level.toPrecision(4)}`);
    else if (hit?.kind === "candidate" || hit?.kind === "axis-candidate") hit.inspect();
  }
  function markerEvents(label: string) {
    return {
      onFocus: () => setInspection(label),
      onPointerEnter: (event: PointerEvent<SVGElement>) => {
        if (!drag.current && !topDrag.current && (!isTop || event.pointerType !== "touch")) setInspection(label);
      },
      onClick: () => { if (isTop && !topDidPan.current) setInspection(label); },
    };
  }

  // Painted markers live in the canvas; these invisible SVG twins keep trials
  // focusable, labelled and hoverable without adding per-frame paint work.
  const markerTargets = observationsVisible ? sceneTrials.map((trial) => {
    const p = projectTrial(trial.x1, trial.x2, trial.value);
    if (isTop && !topLayout.contains(p.x, p.y)) return null;
    const group = cmaEsModel ? (highlightedGenIds?.has(trial.id) ? " · Highlighted generation" : "")
      : isGp || isRandom ? "" : !model?.hasPartition ? " · Unclassified" : model.goodIds.has(trial.id) ? " · Good" : " · Bad";
    const feasibility = (!model && !isRandom) || constraintPreset === "none" ? "" : trial.violation === 0 ? " · Feasible" : ` · Infeasible · violation ${trial.violation.toPrecision(3)}`;
    const label = `Trial ${trial.id}${group}${feasibility} · x₁ = ${trial.x1.toFixed(2)}, x₂ = ${trial.x2.toFixed(2)} · f(x) = ${trial.value.toFixed(3)}`;
    return <circle key={`trial-${trial.id}`} cx={p.x} cy={p.y} r={4.5} className="observation-target-play-3d" tabIndex={0} aria-label={label} {...markerEvents(label)}><title>{label}</title></circle>;
  }) : null;
  const proposalLabel = nextPoint ? `Next evaluation · x₁ = ${nextPoint.x1.toFixed(3)}, x₂ = ${nextPoint.x2.toFixed(3)}` : null;
  const candidatesLabel = !visible.candidates || !proposal ? null
    : proposal.candidates.length > 0 ? `TPE candidates · ${proposal.candidates.length} joint sample${proposal.candidates.length === 1 ? "" : "s"} · arrow keys inspect candidates`
      : proposal.axisCandidates ? `TPE candidates · ${proposal.axisCandidates.x1.length} x₁ and ${proposal.axisCandidates.x2.length} x₂ axis sample${proposal.axisCandidates.x1.length === 1 ? "" : "s"} · arrow keys inspect candidates`
        : null;
  const activeCandidateIndex = focusedCandidate !== null && focusedCandidate < candidateScene.inspectorEntries.length
    ? focusedCandidate
    : candidateScene.defaultInspectorIndex;
  const activeCandidateEntry = candidateScene.inspectorEntries[activeCandidateIndex] ?? null;
  const optimumMarker = (() => {
    if (!objectiveVisible) return null;
    const optimum = objectiveView.optimum;
    const value = optimum.value.toPrecision(4);
    if (optimum.kind === "region" && optimum.region) {
      const outline = optimum.region.map(([x1, x2]) => projectTrial(x1, x2, optimum.value));
      const xs = outline.map((p) => p.x), ys = outline.map((p) => p.y);
      if (isTop && (Math.max(...xs) < plotX || Math.min(...xs) > plotX + plotSize
        || Math.max(...ys) < plotY || Math.min(...ys) > plotY + plotSize)) return null;
      const center = projectTrial(optimum.x1, optimum.x2, optimum.value);
      const small = Math.max(...xs) - Math.min(...xs) < 48 * labelScale || Math.max(...ys) - Math.min(...ys) < 24 * labelScale;
      const flip = isTop && center.x > plotX + plotSize * 0.65;
      const label = `${constrained ? "Constrained optimal plateau" : "Optimal plateau"} · f(x) = ${value}`;
      return <g className="optimum-play-3d optimum-plateau-play-3d" role="img" tabIndex={0} aria-label={label} {...markerEvents(label)}>
        <title>{label}</title><polygon points={outline.map((p) => `${p.x},${p.y}`).join(" ")} />
        {(!isTop || topLayout.contains(center.x, center.y)) && (small
          ? <text x={center.x + (flip ? -12 : 12) * labelScale} y={Math.min(...ys) - 10 * labelScale} textAnchor={flip ? "end" : undefined}>{constrained ? "Constrained plateau" : "Optimal plateau"}</text>
          : <text x={center.x} y={center.y} textAnchor="middle" dominantBaseline="central">{constrained ? "Constrained plateau" : "Optimal plateau"}</text>)}
      </g>;
    }
    const prefix = constrained ? (optimum.exact ? "Constrained optimum" : "Estimated constrained optimum")
      : (optimum.exact ? "Optimum" : "Estimated optimum");
    const digits = optimum.exact ? 1 : 2;
    const count = optimum.points.length;
    return optimum.points.map(({ x1, x2 }, index) => {
      const p = projectTrial(x1, x2, optimum.value);
      if (isTop && !topLayout.contains(p.x, p.y)) return null;
      const several = optimum.kind === "points";
      const label = `${prefix}${several ? ` ${index + 1} of ${count}` : ""} · x₁ = ${x1.toFixed(3)}, x₂ = ${x2.toFixed(3)} · f(x) = ${value}`;
      const text = several ? `Optimum ${index + 1}/${count}`
        : constrained ? "Constrained optimum" : `Optimum (${x1.toFixed(digits)}, ${x2.toFixed(digits)})`;
      // Top view clips at the plot edge, so labels on the right third extend left.
      const flip = isTop && p.x > plotX + plotSize * 0.65;
      return <g key={index} className="optimum-play-3d" role="img" tabIndex={0} aria-label={label} {...markerEvents(label)}>
        <title>{label}</title><path d={`M${p.x},${p.y - 7} l7,7 l-7,7 l-7,-7 Z`} /><text x={p.x + (flip ? -12 : 12) * labelScale} y={p.y - 12 * labelScale} textAnchor={flip ? "end" : undefined}>{text}</text>
      </g>;
    });
  })();
  const meanMarker = (() => {
    if (!cmaEsSnapshot || !cmaEsVisible.meanPath) return null;
    const { mean, generation, sigma } = cmaEsSnapshot;
    const p = projectFloor(mean.x1, mean.x2);
    if (isTop && !topLayout.contains(p.x, p.y)) return null;
    const label = `CMA-ES mean · Gen ${generation} · m = (${mean.x1.toFixed(2)}, ${mean.x2.toFixed(2)}) · σ = ${sigma.toPrecision(3)}`;
    return <circle cx={p.x} cy={p.y} r={8 * chartZoom} className="observation-target-play-3d" role="img" tabIndex={0} aria-label={label}
      {...markerEvents(label)}><title>{label}</title></circle>;
  })();
  const clipEllipseToFloor = !isTop && !!cmaEsSnapshot && cmaEsVisible.ellipse;
  const floorOutline = useMemo(() => clipEllipseToFloor
    ? [[-5, -5], [5, -5], [5, 5], [-5, 5]].map(([x1, x2]) => project3D(x1, x2, 0)) : undefined,
  [clipEllipseToFloor, project3D]);
  const floor = useMemo(() => topTicks.flatMap((tick) => [[project3D(tick, -5, 0), project3D(tick, 5, 0)], [project3D(-5, tick, 0), project3D(5, tick, 0)]].map(([a, b]) => [a.x, a.y, b.x, b.y] as const)),
  [project3D]);
  const origin = project3D(-5, -5, 0);
  const x1End = project3D(5, -5, 0);
  const heightEnd = project3D(-5, -5, 1);
  const axes = [{ end: x1End, label: "x₁", value: "5" }, { end: project3D(-5, 5, 0), label: "x₂", value: "5" }];
  // Give the origin caption room on narrow plots and place the height caption
  // on the other side of its tick when the projected x₁ label crowds it.
  const originLabelInset = 32 * labelScale;
  const originLabelX = clamp(origin.x, viewX + originLabelInset, viewX + fitWidth - originLabelInset);
  const heightLabelAnchor = heightEnd.x - viewX > heightLabelWidth
    && x1End.x >= heightEnd.x && x1End.x - heightEnd.x < heightLabelWidth
    && Math.abs(x1End.y - heightEnd.y) < 16 * labelScale ? "end" : "start";
  function rotate(yaw: number, pitch: number) {
    onRotate();
    setView((v) => ({ ...v, yaw: v.yaw + yaw, pitch: clamp(v.pitch + pitch, 0.15, 1.4) }));
  }
  function zoom(factor: number) {
    onRotate();
    if (isTop) setTopView((v) => clampTopPan({ ...v, zoom: v.zoom * factor }));
    else setView((v) => ({ ...v, zoom: clamp(v.zoom * factor, 0.55, 1.7) }));
  }
  function changeViewMode(next: Play3DViewMode) {
    if (next === viewMode) return;
    flushRotation();
    drag.current = null;
    topDrag.current = null;
    setInspection("");
    if (next === "top") onRotate();
    setViewMode(next);
  }
  function pan(dx: number, dy: number) {
    setTopView((v) => clampTopPan({ ...v, panX: v.panX + dx, panY: v.panY + dy }));
  }
  function onScenePointerDown(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || drag.current || topDrag.current) return;
    if (isTop) {
      topDidPan.current = false;
      if (pannable) topDrag.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
      return;
    }
    inspectAt(event);
    drag.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onScenePointerMove(event: PointerEvent<SVGSVGElement>) {
    if (isTop) {
      const last = topDrag.current;
      if (!last) {
        if (event.pointerType !== "touch") inspectAt(event);
        return;
      }
      if (last.id !== event.pointerId) return;
      const dx = event.clientX - last.x, dy = event.clientY - last.y;
      if (!topDidPan.current) {
        if (Math.hypot(dx, dy) < 4) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        topDidPan.current = true;
        setInspection("");
      }
      topDrag.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
      const rect = event.currentTarget.getBoundingClientRect();
      const size = plotSize * fitPlay3DViewBox(viewBox, rect.width, rect.height).scale;
      if (size > 0) pan(dx / size, dy / size);
      return;
    }
    const last = drag.current;
    if (!last) { inspectAt(event); return; }
    if (last.id !== event.pointerId) return;
    pendingRotation.current.yaw += (event.clientX - last.x) * 0.008;
    pendingRotation.current.pitch += (event.clientY - last.y) * 0.008;
    drag.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
    if (cameraFrame.current === null) cameraFrame.current = requestAnimationFrame(flushRotation);
  }
  function onSceneKeyDown(event: ReactKeyboardEvent<SVGSVGElement>) {
    if (["+", "=", "-"].includes(event.key)) {
      event.preventDefault();
      zoom(event.key === "-" ? 1 / 1.15 : 1.15);
      return;
    }
    const dx = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    const dy = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if ((!dx && !dy) || (isTop && !pannable)) return;
    event.preventDefault();
    if (isTop) pan(dx * 0.08, dy * 0.08);
    else rotate(dx * 0.12, -dy * 0.1);
  }
  const plotBottom = plotY + plotSize;
  const candidateInspector = candidatesLabel && activeCandidateEntry ? <g className="candidates-play-3d" role="group" tabIndex={0} aria-label={`${candidatesLabel} · ${activeCandidateEntry.label}`}
    onFocus={() => {
      setFocusedCandidate(candidateScene.defaultInspectorIndex);
      const entry = candidateScene.inspectorEntries[candidateScene.defaultInspectorIndex];
      if (entry) setInspection(entry.label);
    }}
    onBlur={() => setFocusedCandidate(null)}
    onKeyDown={(event) => {
      const entries = candidateScene.inspectorEntries;
      if (!entries.length) return;
      let next: number | null = null;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (activeCandidateIndex + 1) % entries.length;
      else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (activeCandidateIndex - 1 + entries.length) % entries.length;
      else if (event.key === "Home") next = candidateScene.defaultInspectorIndex;
      else if (event.key === "End") next = entries.length - 1;
      if (next === null) return;
      event.preventDefault();
      event.stopPropagation();
      setFocusedCandidate(next);
      setInspection(entries[next].label);
    }}>
    <title>{`${candidatesLabel} · ${activeCandidateEntry.label}`}</title>
    <circle cx={activeCandidateEntry.x} cy={activeCandidateEntry.y} r={7} className="candidate-focus-target-play-3d" />
  </g> : null;
  const markers = <>{markerTargets}{candidateInspector}{proposalLabel && <g className="proposal-play-3d" aria-label={proposalLabel}><title>{proposalLabel}</title></g>}{optimumMarker}{meanMarker}</>;
  return <>
    <Play3DCanvas ready={measured} items={scene} floor={isTop ? emptyFloor : floor} viewBox={viewBox} clipRect={isTop ? topClip : undefined} floorOutline={floorOutline} />
    <svg className={`scene-play-3d${isTop ? " is-top" : ""}${pannable ? " is-pannable" : ""}`} ref={sceneRef} viewBox={sceneBox} style={{ "--chart-zoom": chartZoom } as CSSProperties} role="group" aria-label={isCmaEs ? `Interactive ${isTop ? "top-down" : "3D"} objective and CMA-ES view` : isGp ? `Interactive ${isTop ? "top-down" : "3D"} objective and GP view` : isRandom ? `Interactive ${isTop ? "top-down" : "3D"} objective and Random view` : isTop ? "Interactive top-down objective and density contours" : "Interactive 3D landscape and KDE surfaces"} data-guide-target={showRotateGuide || undefined} aria-describedby={showRotateGuide ? `view-help ${rotateGuideId}` : "view-help"} tabIndex={0}
      onPointerDown={onScenePointerDown} onPointerMove={onScenePointerMove}
      onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
      onPointerLeave={(event) => {
        if (!isTop || event.pointerType === "touch" || (topDrag.current && topDidPan.current)) return;
        endDrag(event);
        setInspection("");
      }}
      onClick={(event) => { if (isTop && !topDidPan.current) inspectAt(event); }}
      onKeyDown={onSceneKeyDown}>
      <title>{isCmaEs ? "Objective, CMA-ES Gaussian distribution and mean path" : isGp ? "Objective and GP mean, uncertainty and acquisition" : isRandom ? "Objective and uniform random observations" : isTop ? "Objective and density contours viewed from above" : "Objective landscape, good and bad densities, and optional acquisition potential"}</title>
      {isTop ? <>
        <defs><clipPath id={topClipId}><rect {...topClip} /></clipPath></defs>
        <g clipPath={`url(#${topClipId})`}>{markers}</g>
        <g className="axes-play-3d" pointerEvents="none">
          <line x1={plotX} y1={plotY} x2={plotX} y2={plotBottom} />
          <line x1={plotX} y1={plotBottom} x2={plotX + plotSize} y2={plotBottom} />
          {topTicks.map((tick) => {
            const { x, y } = topLayout.project(tick, tick);
            const label = String(tick).replace("-", "−");
            return <g key={tick}>
              {topLayout.contains(x, plotBottom) && <>
                <line x1={x} y1={plotBottom} x2={x} y2={plotBottom + 4} />
                <text x={x} y={plotBottom + 17 * labelScale} textAnchor="middle">{label}</text>
              </>}
              {topLayout.contains(plotX, y) && <>
                <line x1={plotX - 4} y1={y} x2={plotX} y2={y} />
                <text x={plotX - 8} y={y} dominantBaseline="central" textAnchor="end">{label}</text>
              </>}
            </g>;
          })}
          <text x={plotX + plotSize / 2} y={plotBottom + 34 * labelScale} textAnchor="middle">x₁</text>
          <text x={plotX - 38} y={plotY + plotSize / 2} dominantBaseline="central" textAnchor="middle">x₂</text>
        </g>
      </> : <>
        {markers}
        <g className="axes-play-3d" pointerEvents="none">
          {axes.map(({ end, label, value }) => <g key={label}><line x1={origin.x} y1={origin.y} x2={end.x} y2={end.y} /><text x={end.x} y={end.y - 12 * labelScale} textAnchor="middle">{label} · {value}</text></g>)}
          <line x1={origin.x} y1={origin.y} x2={heightEnd.x} y2={heightEnd.y} />
          <text ref={heightLabelRef} x={heightEnd.x} y={heightEnd.y - 12 * labelScale} textAnchor={heightLabelAnchor}>{heightLabel}</text>
          <text x={originLabelX} y={origin.y + 24 * labelScale} textAnchor="middle">−5, −5 · 0</text>
        </g>
      </>}
    </svg>
      <div className="view-controls">
        {!isTop && <select className="objective-height-control" aria-label="Objective height scale" title="Objective height scale" value={heightScale} onChange={(event) => setHeightScale(event.target.value as ObjectiveHeightScale)}><option value="linear">z: Linear</option><option value="log">z: Log1p</option></select>}
        <span id="view-help" className="sr-only">{isTop ? "Hover or tap to inspect coordinates · + / − zoom · drag or use arrow keys to pan when zoomed" : "Drag to rotate · arrow keys rotate · + / − zoom"}</span>
        <div className="view-actions">
          <div className="view-mode-toggle" role="group" aria-label="View mode">
            <button aria-pressed={!isTop} onClick={() => changeViewMode("3d")}>3D</button>
            <button aria-pressed={isTop} onClick={() => changeViewMode("top")}>Top</button>
          </div>
          <button onClick={() => zoom(1.15)} aria-label="Zoom in">+</button>
          <button onClick={() => zoom(1 / 1.15)} aria-label="Zoom out" disabled={isTop && !pannable}>−</button>
          <button className="view-reset" aria-label="Reset view" title="Reset view" onClick={() => { flushRotation(); if (isTop) setTopView(initialTopView); else setView(initialView); }}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 2.64-6.36L3 8M3 3v5h5" /></svg>
            <span className="view-reset-label">Reset view</span>
          </button>
        </div>
      </div>
  </>;
});
