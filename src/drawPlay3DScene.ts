import { axisTickWidth, axisWinnerRadius, candidateDotRadius, candidateStrokeWidth, fitPlay3DViewBox, type Play3DSceneItem, type Play3DSurfaceLayer, type Play3DViewBox } from "./play3dScene";

const surfaceStyles: Record<Play3DSurfaceLayer, { color: string; fill: number; stroke: number }> = {
  objective: { color: "--objective", fill: 0.075, stroke: 0 },
  good: { color: "--good", fill: 0.45, stroke: 0.3 },
  bad: { color: "--bad", fill: 0.35, stroke: 0.3 },
  acquisition: { color: "--acquisition", fill: 0.3, stroke: 0.4 },
  cmaes: { color: "--cmaes", fill: 0.36, stroke: 0.28 },
  "gp-mean": { color: "--gp", fill: 0.42, stroke: 0.3 },
  "gp-uncertainty": { color: "--gp-soft", fill: 0.34, stroke: 0.25 },
  "gp-acquisition": { color: "--gp-acq", fill: 0.32, stroke: 0.38 },
};
const trialColors = { good: "--good", bad: "--bad", unclassified: "--muted", "cmaes-current": "--cmaes-gen", "cmaes-past": "--muted", gp: "--sampler-gp", random: "--sampler-random" } as const;
// Limit a single RGBA backing store to 16 MiB, including on large high-DPI screens.
export function canvasPixelRatio(width: number, height: number, dpr: number) {
  return Math.min(dpr || 1, 2, 4096 / Math.max(width, height), Math.sqrt(4194304 / (width * height)));
}

export type Play3DFloor = readonly (readonly [number, number, number, number])[];
export type FloorOutline = readonly { x: number; y: number }[];

function strokeChainedSegments(ctx: CanvasRenderingContext2D, segments: readonly (readonly [number, number, number, number])[]) {
  const keyOf = (x: number, y: number) => `${Math.round(x * 1e3)},${Math.round(y * 1e3)}`;
  const adj = new Map<string, number[]>();
  const link = (key: string, index: number) => {
    const list = adj.get(key);
    if (list) list.push(index);
    else adj.set(key, [index]);
  };
  segments.forEach(([ax, ay, bx, by], index) => {
    link(keyOf(ax, ay), index);
    link(keyOf(bx, by), index);
  });
  const used = new Uint8Array(segments.length);
  const extend = (startX: number, startY: number): [number, number][] => {
    const points: [number, number][] = [];
    let x = startX, y = startY;
    while (true) {
      const neighbors = adj.get(keyOf(x, y));
      let nextIndex = -1;
      if (neighbors) {
        for (const index of neighbors) {
          if (!used[index]) { nextIndex = index; break; }
        }
      }
      if (nextIndex === -1) break;
      used[nextIndex] = 1;
      const [ax, ay, bx, by] = segments[nextIndex];
      const matchA = keyOf(ax, ay) === keyOf(x, y);
      x = matchA ? bx : ax;
      y = matchA ? by : ay;
      points.push([x, y]);
    }
    return points;
  };
  ctx.beginPath();
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const [ax, ay, bx, by] = segments[i];
    const backward = extend(ax, ay).reverse();
    const forward = extend(bx, by);
    const chain: [number, number][] = [...backward, [ax, ay], [bx, by], ...forward];
    ctx.moveTo(chain[0][0], chain[0][1]);
    for (let k = 1; k < chain.length; k++) ctx.lineTo(chain[k][0], chain[k][1]);
  }
  ctx.stroke();
}

export function drawScene(canvas: HTMLCanvasElement, items: readonly Play3DSceneItem[], floor: Play3DFloor, viewBox: Play3DViewBox, clipRect?: Play3DViewBox, floorOutline?: FloorOutline) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return "hidden";
  const ratio = canvasPixelRatio(width, height, globalThis.devicePixelRatio);
  const pixelWidth = Math.max(1, Math.floor(width * ratio));
  const pixelHeight = Math.max(1, Math.floor(height * ratio));
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx || ctx.isContextLost?.()) return "unavailable";
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pixelWidth, pixelHeight);
  const fit = fitPlay3DViewBox(viewBox, width, height);
  ctx.setTransform(ratio * fit.scale, 0, 0, ratio * fit.scale, ratio * fit.x, ratio * fit.y);
  const style = getComputedStyle(canvas);
  const colors = new Map<string, string>();
  const color = (name: string) => {
    let value = colors.get(name);
    if (value === undefined) { value = style.getPropertyValue(name).trim() || "#888"; colors.set(name, value); }
    return value;
  };
  ctx.lineJoin = "round";
  ctx.lineCap = "butt";

  if (clipRect) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(clipRect.x, clipRect.y, clipRect.width, clipRect.height);
    ctx.clip();
  }

  ctx.beginPath();
  for (const [x1, y1, x2, y2] of floor) { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
  ctx.globalAlpha = 1; ctx.strokeStyle = color("--grid"); ctx.lineWidth = 1;
  ctx.stroke();

  // Consecutive contour segments share one stroke call; surfaces keep one fill
  // per triangle so translucent overlaps accumulate exactly as SVG painted them.
  const lineStyles: Record<string, { token: string; alpha: number; width: number; dash?: readonly [number, number] }> = {
    contour: { token: "--objective", alpha: 0.7, width: 1.1 },
    muted: { token: "--neutral-point", alpha: 0.28, width: 1.1 },
    boundary: { token: "--constraint-boundary", alpha: 0.95, width: 1.8 },
    grid: { token: "--grid", alpha: 1, width: 1 },
    objective: { token: "--objective", alpha: 0.8, width: 1.1 },
    good: { token: "--good", alpha: 0.8, width: 1.1 },
    bad: { token: "--bad", alpha: 0.8, width: 1.1 },
    acquisition: { token: "--acquisition", alpha: 0.8, width: 1.1 },
    "potential-attractive": { token: "--potential-low-line", alpha: 0.85, width: 1.15 },
    "potential-repulsive": { token: "--potential-high-line", alpha: 0.85, width: 1.1, dash: [5, 3.5] },
    "potential-neutral": { token: "--neutral-point", alpha: 0.65, width: 1.0, dash: [2.5, 3] },
    cmaes: { token: "--cmaes", alpha: 0.8, width: 1.1 },
    "gp-mean": { token: "--gp", alpha: 0.8, width: 1.1 },
    "gp-uncertainty": { token: "--gp-soft", alpha: 0.8, width: 1.1 },
    "gp-acquisition": { token: "--gp-acq", alpha: 0.8, width: 1.1 },
  };
  let lineStyle: string | undefined;
  let dashedSegments: [number, number, number, number][] = [];
  const flushContour = () => {
    if (!lineStyle) return;
    const { token, alpha, width, dash } = lineStyles[lineStyle];
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color(token);
    ctx.lineWidth = width / fit.scale;
    if (dash) {
      ctx.setLineDash([dash[0] / fit.scale, dash[1] / fit.scale]);
      strokeChainedSegments(ctx, dashedSegments);
      ctx.setLineDash([]);
      dashedSegments = [];
    } else {
      ctx.stroke();
    }
    lineStyle = undefined;
  };
  for (const item of items) {
    if (item.kind === "segment" || item.kind === "boundary" || item.kind === "grid" || item.kind === "field-contour") {
      const nextStyle = item.kind === "segment" ? (item.muted ? "muted" : "contour")
        : item.kind === "field-contour" ? (item.layer === "acquisition" && item.polarity ? `potential-${item.polarity}` : item.layer)
          : item.kind;
      if (lineStyle !== nextStyle) {
        flushContour();
        lineStyle = nextStyle;
        if (!lineStyles[nextStyle].dash) ctx.beginPath();
      }
      const [ax, ay, bx, by] = item.points;
      if (lineStyles[nextStyle].dash) dashedSegments.push([ax, ay, bx, by]);
      else { ctx.moveTo(ax, ay); ctx.lineTo(bx, by); }
      continue;
    }
    flushContour();
    if (item.kind === "quad") {
      const [ax, ay, bx, by] = item.points;
      ctx.globalAlpha = item.alpha;
      const quadToken = item.muted ? "--neutral-point"
        : item.layer === "acquisition" && item.polarity
          ? (item.polarity === "attractive" ? "--potential-low" : item.polarity === "repulsive" ? "--potential-high" : "--neutral-point")
          : surfaceStyles[item.layer].color;
      ctx.fillStyle = color(quadToken);
      ctx.fillRect(ax, ay, bx - ax, by - ay);
    } else if (item.kind === "triangle") {
      const surface = surfaceStyles[item.layer];
      const [ax, ay, bx, by, cx, cy] = item.points;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, cy); ctx.closePath();
      if (item.layer === "acquisition" && item.tone !== undefined && !item.muted) {
        const mag = Math.min(1, Math.abs(item.tone));
        const neutral = mag < 0.04;
        const fillToken = neutral ? "--neutral-point" : item.tone < 0 ? "--potential-low" : "--potential-high";
        const strokeToken = neutral ? "--neutral-point" : item.tone < 0 ? "--potential-low-line" : "--potential-high-line";
        const fillAlpha = neutral ? 0.07 : 0.08 + 0.46 * mag;
        const strokeAlpha = neutral ? 0.14 : 0.14 + 0.32 * mag;
        ctx.globalAlpha = fillAlpha; ctx.fillStyle = color(fillToken); ctx.fill();
        ctx.globalAlpha = strokeAlpha; ctx.strokeStyle = color(strokeToken); ctx.lineWidth = 0.35; ctx.stroke();
      } else {
        const value = color(item.muted ? "--neutral-point" : surface.color);
        ctx.globalAlpha = (item.muted ? 0.035 : surface.fill); ctx.fillStyle = value; ctx.fill();
        if (surface.stroke) { ctx.globalAlpha = surface.stroke; ctx.strokeStyle = value; ctx.lineWidth = 0.35; ctx.stroke(); }
      }
    } else if (item.kind === "ellipse-fill" || item.kind === "ellipse-segment" || item.kind === "mean-path" || item.kind === "mean-drop") {
      const ellipse = item.kind === "ellipse-segment" ? item : undefined;
      const outer = ellipse?.sigmaLevel === 2;
      const clipFloor = ellipse?.footprint && floorOutline;
      if (clipFloor) {
        ctx.save();
        ctx.beginPath();
        floorOutline.forEach(({ x, y }, index) => index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y));
        ctx.closePath();
        ctx.clip();
      }
      ctx.beginPath();
      ctx.moveTo(item.points[0], item.points[1]);
      for (let i = 2; i < item.points.length; i += 2) ctx.lineTo(item.points[i], item.points[i + 1]);
      if (item.kind === "ellipse-fill") {
        ctx.closePath();
        ctx.globalAlpha = item.alpha; ctx.fillStyle = color("--cmaes"); ctx.fill();
        continue;
      }
      const drop = item.kind === "mean-drop";
      ctx.globalAlpha = drop ? 0.5 : item.kind === "mean-path" ? 0.8
        : ellipse?.footprint ? (outer ? 0.35 : 0.45) : (outer ? 0.9 : 0.95);
      ctx.strokeStyle = color(outer ? "--cmaes-soft" : "--cmaes");
      ctx.lineWidth = (drop ? 1 : item.kind === "mean-path" ? 1.8 : outer ? 1.5 : 2) / fit.scale;
      if (outer || drop) {
        ctx.setLineDash([5 / fit.scale, 4 / fit.scale]);
        ctx.lineDashOffset = ellipse?.dashOffset ?? 0;
      }
      ctx.stroke();
      if (outer || drop) {
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
      }
      if (clipFloor) ctx.restore();
    } else if (item.kind === "mean-step") {
      ctx.beginPath(); ctx.arc(item.x, item.y, 2.5 / fit.scale, 0, 2 * Math.PI);
      ctx.globalAlpha = 0.9; ctx.fillStyle = color("--cmaes"); ctx.fill();
      ctx.strokeStyle = color("--surface"); ctx.lineWidth = 1 / fit.scale; ctx.stroke();
    } else if (item.kind === "mean-marker") {
      const { x, y } = item;
      const r = 5 / fit.scale;
      ctx.beginPath();
      ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.globalAlpha = 1; ctx.fillStyle = color("--cmaes"); ctx.fill();
      ctx.strokeStyle = color("--surface"); ctx.lineWidth = 1.5 / fit.scale; ctx.stroke();
    } else if (item.kind === "guide") {
      const [ax, ay, bx, by] = item.points;
      ctx.globalAlpha = 0.65;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
      ctx.setLineDash([4 / fit.scale, 4 / fit.scale]);
      ctx.lineDashOffset = item.dashOffset;
      ctx.strokeStyle = color("--text"); ctx.lineWidth = 1.5 / fit.scale; ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
    } else if (item.kind === "floor-anchor") {
      const floorRadius = Math.max(3.4, 3 / fit.scale);
      ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(item.x, item.y, floorRadius, 0, 2 * Math.PI);
      ctx.fillStyle = color("--surface"); ctx.fill();
      ctx.strokeStyle = color("--text"); ctx.lineWidth = 1.6 / fit.scale; ctx.stroke();
    } else if (item.kind === "candidate") {
      if (item.selected) {
        const outer = candidateDotRadius(true, fit.scale);
        const inner = Math.max(1.8, 1.6 / fit.scale);
        ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.arc(item.x, item.y, outer, 0, 2 * Math.PI);
        ctx.fillStyle = color("--surface"); ctx.fill();
        ctx.strokeStyle = color("--text"); ctx.lineWidth = candidateStrokeWidth(true, fit.scale); ctx.stroke();
        ctx.beginPath(); ctx.arc(item.x, item.y, inner, 0, 2 * Math.PI);
        ctx.fillStyle = color("--text"); ctx.fill();
      } else {
        const r = candidateDotRadius(false, fit.scale);
        ctx.beginPath(); ctx.arc(item.x, item.y, r, 0, 2 * Math.PI);
        ctx.globalAlpha = 0.82; ctx.fillStyle = color("--proposal"); ctx.fill();
        ctx.globalAlpha = 0.85; ctx.strokeStyle = color("--surface"); ctx.lineWidth = candidateStrokeWidth(false, fit.scale); ctx.stroke();
      }
    } else if (item.kind === "axis-candidate") {
      const [ax, ay, bx, by] = item.points;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
      if (item.selected) {
        ctx.globalAlpha = 1; ctx.strokeStyle = color("--text"); ctx.lineWidth = axisTickWidth(true, fit.scale); ctx.stroke();
        const outer = axisWinnerRadius(fit.scale);
        const inner = Math.max(1.4, 1.3 / fit.scale);
        ctx.beginPath(); ctx.arc(item.x, item.y, outer, 0, 2 * Math.PI);
        ctx.fillStyle = color("--surface"); ctx.fill();
        ctx.strokeStyle = color("--text"); ctx.lineWidth = 1.8 / fit.scale; ctx.stroke();
        ctx.beginPath(); ctx.arc(item.x, item.y, inner, 0, 2 * Math.PI);
        ctx.fillStyle = color("--text"); ctx.fill();
      } else {
        ctx.globalAlpha = 0.85; ctx.strokeStyle = color("--proposal"); ctx.lineWidth = axisTickWidth(false, fit.scale); ctx.stroke();
      }
    } else if (item.kind === "trial" && item.feasible === false) {
      const { x, y } = item;
      const r = Math.max(4.5, 2.4 / fit.scale);
      ctx.beginPath();
      ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r);
      ctx.moveTo(x - r, y + r); ctx.lineTo(x + r, y - r);
      ctx.globalAlpha = 1; ctx.strokeStyle = color("--surface"); ctx.lineWidth = 3 / fit.scale; ctx.stroke();
      ctx.strokeStyle = color(trialColors[item.group]); ctx.lineWidth = 1.6 / fit.scale; ctx.stroke();
    } else if (item.kind === "trial") {
      ctx.beginPath(); ctx.arc(item.x, item.y, 4.5, 0, 2 * Math.PI);
      ctx.globalAlpha = 1; ctx.fillStyle = color(trialColors[item.group]); ctx.fill();
      ctx.strokeStyle = color("--surface"); ctx.lineWidth = 1.5; ctx.stroke();
    } else if (item.kind === "proposal") {
      ctx.globalAlpha = 1;
      if (item.floorX !== item.x || item.floorY !== item.y) {
        ctx.beginPath(); ctx.moveTo(item.floorX, item.floorY); ctx.lineTo(item.x, item.y);
        ctx.setLineDash([5, 4]); ctx.strokeStyle = color("--muted"); ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.beginPath(); ctx.arc(item.x, item.y, 7, 0, 2 * Math.PI);
      ctx.fillStyle = color("--surface"); ctx.fill();
      ctx.strokeStyle = color("--text"); ctx.lineWidth = 2; ctx.stroke();
    }
  }
  flushContour();
  ctx.globalAlpha = 1;
  if (clipRect) ctx.restore();
  return "drawn";
}
