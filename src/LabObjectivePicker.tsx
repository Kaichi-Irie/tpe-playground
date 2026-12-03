import { getObjective, objectivePresets, type ObjectivePreset } from "./objectives";
import "./lab-objective.css";

export default function LabObjectivePicker({ value, onChange }: {
  value: ObjectivePreset;
  onChange: (preset: ObjectivePreset) => void;
}) {
  return <label className="lab-objective-picker">
    <span className="sr-only">Objective</span>
    <select aria-label="Objective function" title={getObjective(value).description}
      value={value} onChange={(event) => onChange(event.currentTarget.value as ObjectivePreset)}>
      {Object.entries(objectivePresets).map(([preset, { label }]) => <option key={preset} value={preset}>{label}</option>)}
    </select>
  </label>;
}
