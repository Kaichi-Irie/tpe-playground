import "./guide-bubble.css";
import tippyGuide from "./assets/tippy-guide.webp";

export const labHintElementId = "lab-guide-text";

export default function LabHintBubble({ message, phase, placement, onDismiss, onSkipAll, textId = labHintElementId }: {
  message: string;
  phase: "action" | "meaning";
  placement: "top" | "bottom" | "dock";
  textId?: string;
  onDismiss: (keyboard: boolean) => void;
  onSkipAll?: () => void;
}) {
  const avatar = <img className="lab-guide-tippy" src={tippyGuide} width="288" height="245" alt="" />;
  const dismiss = <button type="button" className="lab-hint-dismiss" onClick={(event) => onDismiss(event.detail === 0)}
    aria-label={phase === "action" ? "Skip this hint" : "Dismiss hint"}>
    <span aria-hidden="true">×</span>
  </button>;
  if (placement === "dock") {
    return <div className="lab-guide lab-guide-dock" data-placement={placement}>
      {avatar}
      <p id={textId} data-phase={phase}>{message}</p>
      {onSkipAll && <button type="button" className="lab-guide-skip" onClick={onSkipAll}>Skip tutorial</button>}
      {dismiss}
    </div>;
  }
  return <div className="lab-guide" data-placement={placement}>
    {avatar}
    <div className={`lab-hint lab-hint-${phase}`}>
      <p id={textId}>{message}</p>
      {dismiss}
    </div>
  </div>;
}
