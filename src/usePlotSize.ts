import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/** Design size of --chart-base: chart text and label geometry are authored at 1×. */
const chartBaseDesignPx = 14.4;

// The chart's type factor comes from the CSS token, so text and the geometry
// around it (pills, label offsets) grow together.
function readTypeScale(element: Element) {
  const size = parseFloat(getComputedStyle(element).fontSize);
  return Number.isFinite(size) && size > 0 ? Math.round(size / chartBaseDesignPx * 1000) / 1000 : 1;
}

export function useChartTypeScale(ref: RefObject<SVGSVGElement | null>) {
  const [typeScale, setTypeScale] = useState(1);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    // The viewport can change --chart-base while the SVG keeps its dimensions.
    const update = () => setTypeScale(readTypeScale(element));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [ref]);
  return typeScale;
}

export function usePlotSize() {
  const ref = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState(() => ({
    width: typeof window === "undefined" ? 1110 : window.innerWidth || 1110,
    height: 470, typeScale: 1, measured: false,
  }));
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      // An outer SVG can have a layout box even when its client size is zero.
      const width = element.clientWidth || Math.round(element.getBoundingClientRect().width);
      const height = element.clientHeight || Math.round(element.getBoundingClientRect().height);
      if (!width || !height) {
        setSize((previous) => previous.measured ? { ...previous, measured: false } : previous);
        return;
      }
      const typeScale = readTypeScale(element);
      setSize((previous) => previous.measured && previous.width === width && previous.height === height && previous.typeScale === typeScale
        ? previous : { width, height, typeScale, measured: true });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);
  return { ref, ...size };
}
