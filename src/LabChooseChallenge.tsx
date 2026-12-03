import { explainPrediction, type CandidateMetrics, type PredictionState } from "./labPrediction";
import "./lab-choose.css";

function CandidateReadout({ metrics, label, showRatio, showCoordinate = false }: {
  metrics: CandidateMetrics;
  label?: string;
  showRatio: boolean;
  showCoordinate?: boolean;
}) {
  return <div className="lab-choose-readout">
    <strong>{label && `${label} `}z<sub>{metrics.index + 1}</sub></strong>
    {showCoordinate && <span>x = {metrics.x.toPrecision(3)}</span>}
    <span className="lab-choose-good">ℓ{showCoordinate && "(x)"} = {metrics.l.toPrecision(3)}</span>
    <span className="lab-choose-bad">g{showCoordinate && "(x)"} = {metrics.g.toPrecision(3)}</span>
    {showRatio && <span className="lab-choose-ratio">{showCoordinate ? "r(x) = ℓ/g" : "r = ℓ/g"} = {metrics.ratio.toPrecision(3)}</span>}
  </div>;
}

export default function LabChooseChallenge({ stage, prediction, winner, guess, inspected, onReveal }: {
  stage: number;
  prediction: PredictionState;
  winner: CandidateMetrics;
  guess: CandidateMetrics | undefined;
  inspected: CandidateMetrics | undefined;
  onReveal: () => void;
}) {
  const sampling = stage === 6;
  const choosing = stage === 7;
  const predicting = choosing && prediction.phase === "predicting";
  const telemetry = sampling || choosing ? inspected ?? (choosing && !predicting ? winner : undefined) : undefined;
  if (!sampling && !choosing) return null;

  return <div className="lab-choose" data-sampling={sampling || undefined}>
    {predicting && <div className="lab-choose-prompt">
      <span>Tap the candidate zⱼ you think wins based on ℓ(x) and g(x)</span>
      {prediction.streak > 0 && <strong className="lab-choose-badge">Streak {prediction.streak}</strong>}
      <button type="button" className="lab-choose-reveal" onClick={onReveal}>Reveal r(x)</button>
    </div>}
    {choosing && !predicting && guess && <div className="lab-choose-result" role="status">
      <div className="lab-choose-prompt">
        <strong className="lab-choose-badge" data-hit={guess.isWinner}>
          {guess.isWinner ? `Exact hit · Streak ${prediction.streak}` : `Ranked #${guess.rank}`}
        </strong>
        <span>{explainPrediction(guess, winner)}</span>
      </div>
      <div className="lab-choose-comparison">
        <CandidateReadout label="Your pick" metrics={guess} showRatio />
        <CandidateReadout label="Winner" metrics={winner} showRatio />
      </div>
    </div>}
    <div className="lab-choose-telemetry" aria-label="Candidate telemetry" role="group" aria-live="polite">
      {telemetry
        ? <CandidateReadout metrics={telemetry} showCoordinate showRatio={choosing && !predicting} />
        : sampling && <span>Hover or tap a candidate to inspect ℓ(x) and g(x)</span>}
    </div>
  </div>;
}
