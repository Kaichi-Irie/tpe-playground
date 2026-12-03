import { useCallback, useRef, useState, type ToggleEvent } from "react";

type Overlay = "tune" | "performance" | "compare";

export function nextPlayOverlay(current: Overlay | null, overlay: Overlay, open: boolean): Overlay | null {
  if (open) return overlay;
  // Native details can deliver their close event after another overlay opens.
  return current === overlay ? null : current;
}

export function usePlayOverlays() {
  const [active, setActive] = useState<Overlay | null>(null);
  const performanceRef = useRef<HTMLDetailsElement>(null);

  const change = useCallback((overlay: Overlay, open: boolean) => {
    if (open && overlay !== "performance" && performanceRef.current?.open) {
      performanceRef.current.open = false;
    }
    setActive((current) => nextPlayOverlay(current, overlay, open));
  }, []);

  const onTuneOpenChange = useCallback((open: boolean) => change("tune", open), [change]);
  const onCompareOpenChange = useCallback((open: boolean) => change("compare", open), [change]);
  function onPerformanceToggle(event: ToggleEvent<HTMLDetailsElement>) {
    change("performance", event.currentTarget.open);
  }

  return {
    tune: { tuneOpen: active === "tune", onTuneOpenChange },
    performance: { ref: performanceRef, onToggle: onPerformanceToggle },
    compare: { open: active === "compare", onOpenChange: onCompareOpenChange },
    performanceOpen: active === "performance",
    suppressGuide: active !== null,
  };
}
