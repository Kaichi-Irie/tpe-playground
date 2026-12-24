export type Play3DSurfaceLayer = "objective" | "good" | "bad" | "acquisition" | "cmaes" | "gp-mean" | "gp-uncertainty" | "gp-acquisition";
export type PotentialPolarity = "attractive" | "repulsive" | "neutral";
// Plain drawing commands in SVG viewBox units. Thousands of these
// are painted into one canvas, so no per-item DOM nodes, layout or style exist.
export type Play3DSceneItem = { id: string; depth: number } & (
  | { kind: "triangle"; x1: number; x2: number; layer: Play3DSurfaceLayer; points: readonly number[]; inspect: (x1: number, x2: number) => void; muted?: boolean; tone?: number }
  | { kind: "segment"; points: readonly number[]; level?: number; muted?: boolean }
  | { kind: "boundary" | "grid"; points: readonly number[] }
  | { kind: "quad"; layer: Play3DSurfaceLayer; alpha: number; points: readonly number[]; muted?: boolean; polarity?: PotentialPolarity }
  | { kind: "field-contour"; layer: Play3DSurfaceLayer; points: readonly number[]; polarity?: PotentialPolarity }
  | { kind: "guide"; points: readonly number[]; dashOffset: number }
  | { kind: "floor-anchor"; x: number; y: number }
  | { kind: "candidate"; x: number; y: number; selected: boolean; inspect: () => void }
  | { kind: "axis-candidate"; points: readonly number[]; x: number; y: number; selected: boolean; inspect: () => void }
  | { kind: "trial"; feasible?: boolean; x: number; y: number; group: "good" | "bad" | "unclassified" | "cmaes-current" | "cmaes-past" | "gp" | "random" }
  | { kind: "ellipse-segment"; sigmaLevel: 1 | 2; points: readonly number[]; footprint?: boolean; dashOffset?: number }
  | { kind: "ellipse-fill"; points: readonly number[]; alpha: number }
  | { kind: "mean-path" | "mean-drop"; points: readonly number[] }
  | { kind: "mean-marker" | "mean-step"; x: number; y: number }
  | { kind: "proposal"; x: number; y: number; floorX: number; floorY: number }
);
export interface Play3DViewBox { x: number; y: number; width: number; height: number }

// Same mapping as SVG's default preserveAspectRatio="xMidYMid meet".
export function fitPlay3DViewBox(box: Play3DViewBox, width: number, height: number) {
  const scale = Math.min(width / box.width, height / box.height);
  return { scale, x: (width - box.width * scale) / 2 - box.x * scale, y: (height - box.height * scale) / 2 - box.y * scale };
}

export const candidateDotRadius = (selected: boolean, fitScale: number) =>
  selected ? Math.max(4.5, 4 / fitScale) : Math.max(2.9, 2.5 / fitScale);
export const candidateStrokeWidth = (selected: boolean, fitScale: number) => (selected ? 1.8 : 1.1) / fitScale;
export const axisWinnerRadius = (fitScale: number) => Math.max(3.8, 3.4 / fitScale);
export const axisTickWidth = (selected: boolean, fitScale: number) => (selected ? 2.2 : 1.8) / fitScale;

function segmentDistance(x: number, y: number, points: readonly number[]) {
  const [ax, ay, bx, by] = points;
  const dx = bx - ax, dy = by - ay, length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

// Matches Canvas 2D stroke geometry when lineCap === "butt".
function isOnButtSegment(x: number, y: number, points: readonly number[], halfWidth: number) {
  const [ax, ay, bx, by] = points;
  const dx = bx - ax, dy = by - ay, lenSq = dx * dx + dy * dy;
  if (!lenSq) return false;
  const proj = (x - ax) * dx + (y - ay) * dy;
  if (proj < 0 || proj > lenSq) return false;
  const perp = Math.abs((x - ax) * dy - (y - ay) * dx) / Math.sqrt(lenSq);
  return perp <= halfWidth;
}

// Topmost painted candidate, surface triangle, or contour under (x, y), in viewBox units.
// Painted candidate geometry always wins over proximity tolerance; proximity ties resolve by distance.
export function hitTestPlay3DScene(
  items: readonly Play3DSceneItem[],
  x: number,
  y: number,
  tolerance: number,
  candidates?: readonly Play3DSceneItem[],
  fitScale?: number,
) {
  const candidateItems = candidates ?? items;
  const proximityTolerance = tolerance * 2;
  let closestProximity: Play3DSceneItem | null = null;
  let closestDistance = Infinity;
  for (let i = candidateItems.length - 1; i >= 0; i--) {
    const item = candidateItems[i];
    if (item.kind === "candidate") {
      const distance = Math.hypot(x - item.x, y - item.y);
      const directRadius = fitScale !== undefined
        ? candidateDotRadius(item.selected, fitScale) + candidateStrokeWidth(item.selected, fitScale) / 2
        : item.selected ? tolerance * 1.5 : tolerance;
      if (distance <= directRadius) return item;
      if (distance <= proximityTolerance && distance < closestDistance) {
        closestDistance = distance;
        closestProximity = item;
      }
    } else if (item.kind === "axis-candidate") {
      const segDist = segmentDistance(x, y, item.points);
      const anchorDist = Math.hypot(x - item.x, y - item.y);
      const tickRadius = fitScale !== undefined ? axisTickWidth(item.selected, fitScale) / 2 : tolerance * 0.6;
      const winnerRadius = fitScale !== undefined
        ? axisWinnerRadius(fitScale) + 0.9 / fitScale
        : tolerance * 1.5;
      if (isOnButtSegment(x, y, item.points, tickRadius) || (item.selected && anchorDist <= winnerRadius)) return item;
      const distance = item.selected ? Math.min(segDist, anchorDist) : segDist;
      if (distance <= proximityTolerance && distance < closestDistance) {
        closestDistance = distance;
        closestProximity = item;
      }
    }
  }
  if (closestProximity) return closestProximity;
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.kind === "triangle") {
      const [ax, ay, bx, by, cx, cy] = item.points;
      if ((bx - ax) * (cy - ay) === (by - ay) * (cx - ax)) continue;
      const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by);
      const d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy);
      const d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay);
      if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) return item;
    } else if (item.kind === "segment") {
      if (segmentDistance(x, y, item.points) <= tolerance) return item;
    }
  }
  return null;
}
