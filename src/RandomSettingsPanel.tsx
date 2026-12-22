import type { ReactNode } from "react";
import { SamplerSettingsShell, type TuneControls } from "./SamplerSettingsShell";
import type { ShareExperiment } from "./shareSearch";

type RandomExperiment = Extract<ShareExperiment, { sampler: "random" }>;

interface Props extends TuneControls {
  experiment: RandomExperiment;
  seed: number;
  seedLabel?: string;
  seekHelpId?: string;
  onNewSeed: () => void;
  status?: ReactNode;
  note?: ReactNode;
  children?: ReactNode;
}

export function RandomSettingsPanel({ experiment, seed, seedLabel, seekHelpId, onNewSeed, status, note, children, ...tune }: Props) {
  return <SamplerSettingsShell
    {...tune} experiment={experiment} seed={seed} seedLabel={seedLabel ?? "Search seed"} onNewSeed={onNewSeed}
    experimentFields={children} status={status} liveSummary="Uniform"
    liveControls={note != null || seekHelpId ? <>{note != null && <p className="random-settings-note">{note}</p>}{seekHelpId && <span id={seekHelpId} className="sr-only">Seeking back discards later trials.</span>}</> : undefined}
    liveControlsLabel="Random sampler details" className="random-model-controls"
  />;
}
