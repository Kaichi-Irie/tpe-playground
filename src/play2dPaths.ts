export function plotLine(xs: readonly number[], ys: readonly number[], sx: (x: number) => number, sy: (y: number) => number) {
  return ys.map((y, i) => `${i ? "L" : "M"}${sx(xs[i]).toFixed(2)},${sy(y).toFixed(2)}`).join(" ");
}

// Interpolate between the fixed posterior sample locations using local tangents.
export function posteriorPath(xs: readonly number[], ys: readonly number[], sx: (x: number) => number, sy: (y: number) => number) {
  const coordinates = xs.map((x, i) => ({ x: sx(x), y: sy(ys[i]) }));
  const point = (x: number, y: number) => `${x.toFixed(2)},${y.toFixed(2)}`;
  return coordinates.map(({ x, y }, i) => {
    if (i === 0) return `M${point(x, y)}`;
    const previous = coordinates[i - 1];
    const before = coordinates[i - 2] ?? previous;
    const after = coordinates[i + 1] ?? coordinates[i];
    const dx = (x - previous.x) / 3;
    return `C${point(previous.x + dx, previous.y + (y - before.y) / 6)} ${point(x - dx, y - (after.y - previous.y) / 6)} ${point(x, y)}`;
  }).join(" ");
}

export function confidenceBandPath(xs: readonly number[], upper: readonly number[], lower: readonly number[], sx: (x: number) => number, sy: (y: number) => number) {
  if (!xs.length) return "";
  const top = plotLine(xs, upper, sx, sy);
  const bottom = lower.map((y, i) => `L${sx(xs[i]).toFixed(2)},${sy(y).toFixed(2)}`).reverse().join(" ");
  return `${top} ${bottom} Z`;
}
