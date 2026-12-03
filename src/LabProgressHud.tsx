import { useEffect, useId, useState } from "react";
import tippyGuide from "./assets/tippy-guide.webp";
import { labMissions, optimumProximity, type LabMissionId, type LabProgressState } from "./labMissions";
import "./lab-hud.css";

const missionIds = Object.keys(labMissions) as LabMissionId[];

export function LabProgressHud({ progress }: { progress: LabProgressState }) {
  const missionsId = useId();
  const { round, bestY, completedMissions, recentMission } = progress;
  const [dismissedMission, setDismissedMission] = useState<LabMissionId | null>(null);
  useEffect(() => {
    if (!recentMission) {
      setDismissedMission(null);
      return;
    }
    const timer = window.setTimeout(() => setDismissedMission(recentMission), 4000);
    return () => window.clearTimeout(timer);
  }, [recentMission]);
  const proximity = Math.round(100 * optimumProximity(bestY));
  const showToast = recentMission && recentMission !== dismissedMission;
  const best = Number.isFinite(bestY) ? bestY.toFixed(2) : "—";

  return <div className="lab-progress-hud">
    <span className="lab-progress-round"><span className="lab-round-long">Round {round + 1}</span><span className="lab-round-short" aria-hidden="true">R{round + 1}</span></span>
    <span className="lab-progress-best"><span className="lab-best-long">Best y = {best}</span><span className="lab-best-short" aria-hidden="true">Best {best}</span></span>
    <div className="lab-mission-status" role="status">
      {showToast && <span className="lab-mission-toast">Mission unlocked: {labMissions[recentMission].title}</span>}
    </div>
    <button type="button" className="lab-missions-trigger" popoverTarget={missionsId}>Missions {completedMissions.length}/{missionIds.length}</button>
    <aside className="lab-missions-panel" id={missionsId} popover="auto" aria-label="Lab Missions">
      <header className="lab-missions-progress">
        <strong>Proximity to y* = 1.00</strong>
        <div className="lab-progress-meter" role="progressbar" aria-label="Proximity to y* = 1.00"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={proximity}>
          <span style={{ width: `${proximity}%` }} />
        </div>
      </header>
      <ul>
        {missionIds.map((mission) => {
          const complete = completedMissions.includes(mission);
          const { title, description } = labMissions[mission];
          return <li key={mission}>
            <span className="lab-mission-mark" aria-label={complete ? "Completed" : "Incomplete"} role="img">{complete ? "✓" : "○"}</span>
            <div><strong>{title}</strong><p>{description}</p></div>
          </li>;
        })}
      </ul>
    </aside>
  </div>;
}

export function LabNewBestBadge({ improvement }: { improvement: number }) {
  return <div className="lab-new-best" role="status">
    <strong className="lab-new-best-badge">NEW BEST · −{improvement.toFixed(2)}</strong>
    <span className="lab-new-best-note"><img src={tippyGuide} width="288" height="245" alt="Tippy" /> A lower y!</span>
  </div>;
}
