import { renderToStaticMarkup } from "react-dom/server";
import { vi } from "vitest";
import * as React from "react";

// The suite runs in Node. Use React's server renderer for hook execution and
// retain the component's state slots between renders to exercise its handlers.
export function renderStatefully(render: () => React.ReactElement) {
  const state: unknown[] = [];
  const refs: React.RefObject<unknown>[] = [];
  const flushedDeps: (React.DependencyList | undefined)[] = [];
  const hasFlushed: boolean[] = [];
  const cleanups: (void | (() => void))[] = [];
  let pending: { effect: React.EffectCallback; deps: React.DependencyList | undefined }[] = [];
  const rerender = () => {
    pending = [];
    let tree: React.ReactElement | undefined;
    function ReadTree() {
      let stateIndex = 0;
      let refIndex = 0;
      let effectIndex = 0;
      vi.mocked(React.useState).mockImplementation((initial?: unknown): [unknown, React.Dispatch<unknown>] => {
        const index = stateIndex++;
        if (index === state.length) state.push(typeof initial === "function" ? initial() : initial);
        return [state[index], (next) => {
          state[index] = typeof next === "function" ? next(state[index]) : next;
        }];
      });
      vi.mocked(React.useRef).mockImplementation((initial) => {
        const index = refIndex++;
        return refs[index] ?? (refs[index] = { current: initial });
      });
      vi.mocked(React.useLayoutEffect).mockImplementation((effect, deps) => {
        pending[effectIndex++] = { effect, deps };
      });
      try {
        tree = render();
        return null;
      } finally {
        vi.mocked(React.useState).mockReset();
        vi.mocked(React.useRef).mockReset();
        vi.mocked(React.useLayoutEffect).mockReset();
      }
    }
    renderToStaticMarkup(<ReadTree />);
    return tree!;
  };
  rerender.flushLayoutEffects = () => {
    pending.forEach(({ effect, deps }, index) => {
      const previous = flushedDeps[index];
      if (!hasFlushed[index] || deps === undefined || previous === undefined ||
          deps.length !== previous.length || deps.some((value, i) => !Object.is(value, previous[i]))) {
        cleanups[index]?.();
        cleanups[index] = effect();
        flushedDeps[index] = deps;
        hasFlushed[index] = true;
      }
    });
  };
  return rerender;
}

export type ElementProps = { children?: React.ReactNode; className?: string; onClick?: () => void; onChange?: () => void };

export function findElements(node: React.ReactNode, matches: (element: React.ReactElement<ElementProps>) => boolean): React.ReactElement<ElementProps>[] {
  return React.Children.toArray(node).flatMap((child) => {
    if (!React.isValidElement<ElementProps>(child)) return [];
    return [...(matches(child) ? [child] : []), ...findElements(child.props.children, matches)];
  });
}

export function propsOf<Props>(node: React.ReactNode, component: React.ComponentType<Props>): Props {
  const [element] = findElements(node, ({ type }) => type === component);
  if (!element) throw new Error(`Could not find ${component.displayName ?? component.name}`);
  return element.props as Props;
}

export function clickButton(node: React.ReactNode, label: string) {
  const [button] = findElements(node, ({ type, props }) => type === "button" && props.children === label);
  if (!button?.props.onClick) throw new Error(`Could not find button ${label}`);
  button.props.onClick();
}

