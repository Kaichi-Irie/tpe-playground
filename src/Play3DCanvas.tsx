import { memo, useLayoutEffect, useRef, useState } from "react";
import { drawScene, type FloorOutline, type Play3DFloor } from "./drawPlay3DScene";
import { measurePlay3D } from "./play3dProfiling";
import type { Play3DSceneItem, Play3DViewBox } from "./play3dScene";

interface CanvasProps {
  ready: boolean;
  items: readonly Play3DSceneItem[];
  floor: Play3DFloor;
  viewBox: Play3DViewBox;
  clipRect?: Play3DViewBox;
  floorOutline?: FloorOutline;
}

// The observer lives until unmount or retry. Keep it independent of scene data.
function useCanvasLifecycle() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [revision, redraw] = useState(0);
  const [attempt, retry] = useState(0);

  useLayoutEffect(() => {
    const element = canvas.current!;
    const repaint = () => redraw((value) => value + 1);
    const lost = () => setUnavailable(true);
    element.addEventListener("contextlost", lost);
    element.addEventListener("contextrestored", repaint);
    const theme = new MutationObserver(repaint);
    const root = element.ownerDocument.documentElement;
    if (root) theme.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      theme.disconnect();
      element.removeEventListener("contextlost", lost);
      element.removeEventListener("contextrestored", repaint);
      // Release the backing store immediately on navigation or retry.
      element.width = 0;
      element.height = 0;
    };
  }, [attempt]);

  return { canvas, unavailable, setUnavailable, revision, attempt, retry };
}

export const Play3DCanvas = memo(function Play3DCanvas({ ready, items, floor, viewBox, clipRect, floorOutline }: CanvasProps) {
  const { canvas, unavailable, setUnavailable, revision, attempt, retry } = useCanvasLifecycle();
  useLayoutEffect(() => {
    // The SVG and canvas share their container. Wait for its first real size
    // and let the SVG measurement drive both updates on subsequent resizes.
    if (!ready) return;
    const element = canvas.current!;
    const paint = () => measurePlay3D("canvas-draw", () => drawScene(element, items, floor, viewBox, clipRect, floorOutline));
    if (paint() === "drawn") {
      setUnavailable(false);
      return;
    }
    const frame = requestAnimationFrame(() => setUnavailable(paint() === "unavailable"));
    return () => cancelAnimationFrame(frame);
  }, [ready, items, floor, viewBox, clipRect, floorOutline, revision, attempt]);

  return <>
    <canvas key={attempt} ref={canvas} className="scene-canvas-play-3d" aria-hidden="true" />
    {unavailable && <div className="scene-unavailable" role="status">
      Plot unavailable. <button type="button" onClick={() => retry((value) => value + 1)}>Retry drawing</button>
    </div>}
  </>;
});
