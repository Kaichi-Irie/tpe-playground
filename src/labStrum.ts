export type StrumDot = { id: number; x: number; y: number };
export type StrumState = { readonly pointerId: number | null; readonly lastTriggeredId: number | null };

export function createStrumState(): StrumState {
  return { pointerId: null, lastTriggeredId: null };
}

export function startStrum(state: StrumState, pointerId: number): StrumState {
  if (state.pointerId !== null) return state;
  return { pointerId, lastTriggeredId: null };
}

export function endStrum(state: StrumState, pointerId: number): StrumState {
  return state.pointerId === pointerId ? createStrumState() : state;
}

export function stepStrum(
  state: StrumState,
  pointerId: number,
  point: { x: number; y: number },
  dots: readonly StrumDot[],
  hitRadius: number,
): { state: StrumState; triggeredId: number | null } {
  if (state.pointerId === null || state.pointerId !== pointerId) return { state, triggeredId: null };

  let nearest: StrumDot | undefined;
  let nearestDistance = Infinity;
  let withinLastDot = false;
  for (const dot of dots) {
    const distance = Math.hypot(dot.x - point.x, dot.y - point.y);
    if (distance <= hitRadius && distance < nearestDistance) {
      nearest = dot;
      nearestDistance = distance;
    }
    if (dot.id === state.lastTriggeredId && distance <= hitRadius * 1.35) withinLastDot = true;
  }

  if (nearest && nearest.id !== state.lastTriggeredId) {
    return { state: { ...state, lastTriggeredId: nearest.id }, triggeredId: nearest.id };
  }
  if (!nearest && !withinLastDot && state.lastTriggeredId !== null) {
    return { state: { ...state, lastTriggeredId: null }, triggeredId: null };
  }
  return { state, triggeredId: null };
}
