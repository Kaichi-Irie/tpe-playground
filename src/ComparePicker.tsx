import type { CSSProperties } from "react";
import { compareOptionsForPage, getCompareSampler, type CompareSamplerId, type SamplerId, type SamplerPage } from "./samplers";

export function ComparePicker({ page, focus, selected, constrained = false, onChange }: {
  page: SamplerPage;
  focus: SamplerId;
  selected: readonly CompareSamplerId[];
  constrained?: boolean;
  onChange: (next: CompareSamplerId[]) => void;
}) {
  return <div className="compare-picker" role="group" aria-label="Compare samplers">
    <span className="compare-picker-label">Compare</span>
    <div className="compare-chips">
      {compareOptionsForPage(page, focus).map((option) => {
        const checked = selected.includes(option.id);
        const disabled = constrained && !option.supportsConstraints;
        return <button key={option.id} type="button" className="compare-chip" aria-pressed={checked} disabled={disabled}
          title={disabled ? `${option.label} does not support constraints` : undefined}
          onClick={() => onChange(checked ? selected.filter((id) => id !== option.id) : [...selected, option.id])}>
          <CompareSwatch id={option.id} />{option.label}
        </button>;
      })}
    </div>
  </div>;
}

function CompareSwatch({ id }: { id: CompareSamplerId }) {
  const { colorToken, dashed } = getCompareSampler(id);
  return <i aria-hidden="true" className={dashed ? "compare-swatch is-dashed" : "compare-swatch"} style={{ "--compare-color": `var(${colorToken})` } as CSSProperties} />;
}
