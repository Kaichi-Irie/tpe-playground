import { labStageNames, stepperStops } from "./labStages";
import "./lab-stepper.css";

export default function LabStepper({ currentStage, onSelect }: { currentStage: number; onSelect: (stage: number) => void }) {
  return <div className="lab-stepper" role="group" aria-label="Lab stages">
    <ol className="lab-stepper-rail">
      {stepperStops.map((stage, index) => <li key={stage} data-complete={stage < currentStage || undefined}>
        <button type="button" aria-label={labStageNames[stage]} aria-current={stage === currentStage ? "step" : undefined} onClick={() => onSelect(stage)}>
          <span className="lab-stepper-dot" aria-hidden="true">{index + 1}</span>
          <span className="lab-stepper-name">{labStageNames[stage]}</span>
        </button>
      </li>)}
    </ol>
    <span className="lab-stepper-current" aria-hidden="true">{labStageNames[currentStage]}</span>
    <span className="sr-only" aria-live="polite">{labStageNames[currentStage]}</span>
  </div>;
}
