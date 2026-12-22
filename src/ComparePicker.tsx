import type { CSSProperties } from "react";
import { comparePickerOptionsForPage, getCompareSampler, type CompareSamplerId, type SamplerId, type SamplerPage } from "./samplers";

export function ComparePicker({ page, focus, selected, constrained = false, onChange }: {
  page: SamplerPage;
  focus: SamplerId;
  selected: readonly CompareSamplerId[];
  constrained?: boolean;
  onChange: (next: CompareSamplerId[]) => void;
}) {
  return <div className="compare-picker" role="group" aria-label="Samplers shown">
    <span className="compare-picker-label">Show</span>
    <div className="compare-chips">
      {comparePickerOptionsForPage(page).map((option) => {
        const isFocus = option.id === focus;
        const checked = isFocus || selected.includes(option.id);
        const disabled = !isFocus && constrained && !option.supportsConstraints;
        return <button key={option.id} type="button" className="compare-chip" aria-pressed={checked} aria-disabled={isFocus || undefined} data-current={isFocus ? "true" : undefined} disabled={disabled}
          style={isFocus ? { "--compare-color": `var(${option.colorToken})` } as CSSProperties : undefined}
          title={isFocus ? "Shown in main view" : disabled ? `${option.label} does not support constraints` : undefined}
          onClick={() => !isFocus && onChange(checked ? selected.filter((id) => id !== option.id) : [...selected, option.id])}>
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
