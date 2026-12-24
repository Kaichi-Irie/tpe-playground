import type { Play3DSceneItem, Play3DSurfaceLayer } from "./play3dScene";
import type { TwoParamSurfaceVertex } from "./twoParamSurfaceMesh";

interface TwoParamSurfaceTriangle {
  id: string;
  a: number;
  b: number;
  c: number;
  x1: number;
  x2: number;
  muted?: boolean;
  tone?: number;
}
interface TwoParamPreparedSurface {
  vertices: TwoParamSurfaceVertex[];
  triangles: TwoParamSurfaceTriangle[];
  layer: Play3DSurfaceLayer;
  inspect: (x1: number, x2: number) => void;
}
export interface TwoParamProjectedPoint { x: number; y: number; depth: number }

// Topology, centroids and inspection callbacks depend on the mesh, not camera.
export function prepareTwoParamSurface(mesh: TwoParamSurfaceVertex[][], layer: Play3DSurfaceLayer, inspect: (x1: number, x2: number) => void, feasible?: (x1: number, x2: number) => boolean): TwoParamPreparedSurface {
  const vertices = mesh.flat();
  const triangles: TwoParamSurfaceTriangle[] = [];
  function add(id: string, a: number, b: number, c: number) {
    const x1 = (vertices[a].x1 + vertices[b].x1 + vertices[c].x1) / 3;
    const x2 = (vertices[a].x2 + vertices[b].x2 + vertices[c].x2) / 3;
    const ta = vertices[a].tone, tb = vertices[b].tone, tc = vertices[c].tone;
    const tone = ta !== undefined && tb !== undefined && tc !== undefined ? (ta + tb + tc) / 3 : undefined;
    triangles.push({ id, a, b, c, x1, x2, muted: feasible && !feasible(x1, x2), tone });
  }
  let offset = 0;
  for (let i = 0; i < mesh.length - 1; i++) {
    const width = mesh[i].length;
    for (let j = 0; j < width - 1; j++) {
      const a = offset + j, b = a + width;
      add(`${layer}-${i}-${j}-0`, a, b, b + 1);
      add(`${layer}-${i}-${j}-1`, a, b + 1, a + 1);
    }
    offset += width;
  }
  return { vertices, triangles, layer, inspect };
}

// Each shared vertex is projected once; triangles reference the projected values.
export function projectTwoParamSurface(surface: TwoParamPreparedSurface, project: (x1: number, x2: number, height: number) => TwoParamProjectedPoint): Play3DSceneItem[] {
  const points = surface.vertices.map((p) => project(p.x1, p.x2, p.height));
  return surface.triangles.map(({ id, a, b, c, x1, x2, muted, tone }) => ({
    id, x1, x2, inspect: surface.inspect, muted, tone, kind: "triangle", layer: surface.layer,
    depth: (points[a].depth + points[b].depth + points[c].depth) / 3,
    points: [points[a].x, points[a].y, points[b].x, points[b].y, points[c].x, points[c].y],
  }));
}
