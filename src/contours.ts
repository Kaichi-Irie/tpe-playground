interface GridPoint { x1: number; x2: number }
export interface ContourPoint extends GridPoint { objective: number }
export interface ContourSegment { level: number; a: ContourPoint; b: ContourPoint }

// Split each cell along the same diagonal as the surface. Half-open crossings
// avoid duplicate vertices and division by zero on edges equal to the level.
export function scalarContours<T extends GridPoint>(grid: readonly (readonly T[])[], levels: readonly number[], valueAt: (point: T) => number) {
  const segments: { level: number; a: GridPoint; b: GridPoint }[] = [];
  for (const level of levels) {
    for (let i = 0; i < grid.length - 1; i++) for (let j = 0; j < grid[i].length - 1; j++) {
      const p0 = grid[i][j], p1 = grid[i + 1][j], p2 = grid[i + 1][j + 1], p3 = grid[i][j + 1];
      const v0 = valueAt(p0), v1 = valueAt(p1), v2 = valueAt(p2), v3 = valueAt(p3);
      const below0 = v0 < level, below1 = v1 < level, below2 = v2 < level, below3 = v3 < level;
      if (below0 === below1 && below0 === below2 && below0 === below3) continue;
      addTriangle(level, p0, p1, p2, v0, v1, v2);
      addTriangle(level, p0, p2, p3, v0, v2, v3);
    }
  }
  return segments;

  function addTriangle(level: number, p0: GridPoint, p1: GridPoint, p2: GridPoint, v0: number, v1: number, v2: number) {
    const below0 = v0 < level, below1 = v1 < level, below2 = v2 < level;
    if (below0 === below1 && below1 === below2) return;
    // Walk the crossing edges in perimeter order, preserving interpolation direction.
    const a = below0 !== below1 ? crossing(p0, p1, v0, v1, level) : crossing(p1, p2, v1, v2, level);
    const b = below2 !== below0 ? crossing(p2, p0, v2, v0, level) : crossing(p1, p2, v1, v2, level);
    if (a.x1 !== b.x1 || a.x2 !== b.x2) segments.push({ level, a, b });
  }
}

function crossing(a: GridPoint, b: GridPoint, av: number, bv: number, level: number) {
  const t = (level - av) / (bv - av);
  return { x1: a.x1 + t * (b.x1 - a.x1), x2: a.x2 + t * (b.x2 - a.x2) };
}

export function objectiveContours(grid: readonly (readonly ContourPoint[])[], levels: readonly number[]): ContourSegment[] {
  return scalarContours(grid, levels, (point) => point.objective).map(({ level, a, b }) => ({
    level, a: { ...a, objective: level }, b: { ...b, objective: level },
  }));
}
