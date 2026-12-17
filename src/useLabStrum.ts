import { useEffect, useRef, useState, type PointerEvent } from "react";
import { createStrumState, endStrum, startStrum, stepStrum, type StrumDot, type StrumState } from "./labStrum";

type StrumRipple = { id: number; key: number };

type StrumPointer = Pick<PointerEvent, "pointerId" | "clientX" | "clientY">;
type StrumStart = StrumPointer & Pick<PointerEvent, "button" | "preventDefault"> & {
  currentTarget: Pick<SVGGElement, "setPointerCapture">;
};

export type LabStrum = ReturnType<typeof useLabStrum>;

// One strum gesture per canvas, so a drag stays continuous across both density lanes.
export function useLabStrum({ enabled, stage, dots, hitRadius, toPlot, onStrum }: {
  enabled: boolean;
  stage: number;
  dots: readonly StrumDot[];
  hitRadius: number;
  toPlot: (clientX: number, clientY: number) => { x: number; y: number } | null;
  onStrum: (id: number) => void;
}) {
  const stateRef = useRef<StrumState>(createStrumState());
  const [ripple, setRipple] = useState<StrumRipple | null>(null);
  useEffect(() => {
    stateRef.current = createStrumState();
    setRipple(null);
  }, [stage, enabled]);

  function move(event: StrumPointer) {
    if (!enabled || stateRef.current.pointerId !== event.pointerId) return;
    const point = toPlot(event.clientX, event.clientY);
    if (!point) return;
    const { state, triggeredId } = stepStrum(stateRef.current, event.pointerId, point, dots, hitRadius);
    stateRef.current = state;
    if (triggeredId === null) return;
    onStrum(triggeredId);
    setRipple((current) => ({ id: triggeredId, key: (current?.key ?? 0) + 1 }));
  }
  function begin(event: StrumStart) {
    if (!enabled || event.button !== 0 || stateRef.current.pointerId !== null) return;
    event.preventDefault();
    stateRef.current = startStrum(stateRef.current, event.pointerId);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    move(event);
  }
  function finish(event: Pick<PointerEvent, "pointerId">) {
    stateRef.current = endStrum(stateRef.current, event.pointerId);
  }
  return { enabled, ripple: enabled ? ripple : null, begin, move, finish };
}
