import { explainPrediction, type CandidateMetrics, type PredictionState } from "./labPrediction";
import { Help } from "./Help";
import "./lab-choose.css";

function CandidateReadout({ metrics, label, showRatio, showCoordinate = false }: {
  metrics: CandidateMetrics;
  label?: string;
  showRatio: boolean;
  showCoordinate?: boolean;
}) {
  return <span className="lab-choose-readout">
    <strong>{label && `${label} `}z<sub>{metrics.index + 1}</sub></strong>
    {showCoordinate && <span>x = {metrics.x.toPrecision(3)}</span>}
    <span className="lab-choose-good">ℓ{showCoordinate && "(x)"} = {metrics.l.toPrecision(3)}</span>
    <span className="lab-choose-bad">g{showCoordinate && "(x)"} = {metrics.g.toPrecision(3)}</span>
    {showRatio && <span className="lab-choose-ratio">{showCoordinate ? "r(x) = ℓ/g" : "r = ℓ/g"} = {metrics.ratio.toPrecision(3)}</span>}
  </span>;
}

export default function LabChooseChallenge({ stage, prediction, winner, guess, inspected, onReveal,
  placement = stage === 6 ? "plot" : "controls", showTelemetryHint = true }: {
  stage: number;
  prediction: PredictionState;
  winner: CandidateMetrics;
  guess: CandidateMetrics | undefined;
  inspected: CandidateMetrics | undefined;
  onReveal: () => void;
  placement?: "plot" | "controls";
  showTelemetryHint?: boolean;
}) {
  const sampling = stage === 6;
  if (!sampling && stage !== 7) return null;
  const predicting = prediction.phase === "predicting";
  if (placement === "plot") {
    return <div className="lab-choose lab-choose-overlay" data-sampling={sampling || undefined}>
      <div className="lab-choose-telemetry" aria-label="Candidate telemetry" role="group" aria-live="polite">
        {inspected
          ? <CandidateReadout metrics={inspected} showCoordinate showRatio={!sampling && !predicting} />
          : sampling && showTelemetryHint && <span className="sr-only">Hover or tap a candidate to inspect ℓ(x) and g(x)</span>}
      </div>
    </div>;
  }

  return <div className="lab-choose">
    {predicting ? <div className="lab-choose-prompt">
      <span>Tap a candidate to predict</span>
      {prediction.streak > 0 && <strong className="lab-choose-badge">Streak {prediction.streak}</strong>}
      <button type="button" className="lab-choose-reveal" onClick={onReveal}>Reveal r(x)</button>
    </div> : <div className="lab-choose-result">
      <div className="lab-choose-summary" role="status">
        {guess && <>
          <strong className="lab-choose-badge" data-hit={guess.isWinner}>
            {guess.isWinner ? `Exact hit · Streak ${prediction.streak}` : `Ranked #${guess.rank}`}
          </strong>
          <span>Pick z<sub>{guess.index + 1}</sub> (r={guess.ratio.toPrecision(3)})</span>
        </>}
        <span>Winner z<sub>{winner.index + 1}</sub> (r={winner.ratio.toPrecision(3)})</span>
      </div>
      <Help className="journey-info" label="the prediction result">
        {guess && <span className="lab-choose-explanation">{explainPrediction(guess, winner)}</span>}
        <span className="lab-choose-comparison">
          {guess && <CandidateReadout label="Your pick" metrics={guess} showRatio />}
          <CandidateReadout label="Winner" metrics={winner} showRatio />
        </span>
      </Help>
    </div>}
  </div>;
}
