import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Help } from "./Help";
import { ResponsiveSettings } from "./ResponsiveSettings";
import { ShareSearchLink } from "./ShareSearchLink";
import type { ShareExperiment } from "./shareSearch";

export interface TuneControls {
  tuneOpen?: boolean;
  onTuneOpenChange?: (open: boolean) => void;
  guideTuneTarget?: boolean;
  guideTuneDescribedBy?: string;
}

interface Props extends TuneControls {
  experiment: ShareExperiment;
  seed: number;
  seedLabel: string;
  onNewSeed: () => void;
  isDefault?: boolean;
  onReset?: () => void;
  isOptunaPreset?: boolean;
  onOptunaPreset?: () => void;
  optunaPresetHelp?: ReactNode;
  experimentFields: ReactNode;
  modelFields?: ReactNode;
  status?: ReactNode;
  liveSummary: ReactNode;
  liveControls?: ReactNode;
  liveControlsLabel?: string;
  liveControlsClassName?: string;
  className?: string;
}

export function SamplerSettingsShell({
  experiment, seed, seedLabel, onNewSeed, isDefault, onReset, isOptunaPreset, onOptunaPreset,
  optunaPresetHelp, experimentFields, modelFields, status, liveControls, liveControlsLabel,
  liveControlsClassName, className, liveSummary, tuneOpen, onTuneOpenChange, guideTuneTarget, guideTuneDescribedBy,
}: Props) {
  const sampler = experiment.sampler ?? "tpe";
  const [localTuneOpen, setLocalTuneOpen] = useState(false);
  const isTuneOpen = tuneOpen ?? localTuneOpen;
  const tuneDrawerId = useId();
  const tuneTrigger = useRef<HTMLButtonElement>(null);
  const tuneClose = useRef<HTMLButtonElement>(null);
  const wasTuneOpen = useRef(isTuneOpen);

  const setTuneOpen = useCallback((open: boolean) => {
    if (tuneOpen === undefined) setLocalTuneOpen(open);
    onTuneOpenChange?.(open);
  }, [tuneOpen, onTuneOpenChange]);

  useEffect(() => {
    if (!isTuneOpen) return;
    const desktop = window.matchMedia("(width > 700px)");
    function closeOnDesktop() {
      if (desktop.matches) setTuneOpen(false);
    }
    function dismissWithEscape(event: KeyboardEvent) {
      const trigger = tuneTrigger.current;
      const target = event.target instanceof Element ? event.target : null;
      if (event.key !== "Escape" || event.defaultPrevented || desktop.matches || !trigger ||
          trigger.closest("[hidden]") || document.querySelector("dialog[open]") ||
          target?.closest(".help")?.querySelector('.help-trigger[aria-expanded="true"]')) return;
      event.preventDefault();
      setTuneOpen(false);
      trigger.focus();
    }
    desktop.addEventListener("change", closeOnDesktop);
    document.addEventListener("keydown", dismissWithEscape, true);
    return () => {
      desktop.removeEventListener("change", closeOnDesktop);
      document.removeEventListener("keydown", dismissWithEscape, true);
    };
  }, [isTuneOpen, setTuneOpen]);

  useEffect(() => {
    if (isTuneOpen && !wasTuneOpen.current) tuneClose.current?.focus({ preventScroll: true });
    wasTuneOpen.current = isTuneOpen;
  }, [isTuneOpen]);

  return (
    <div data-sampler={sampler} className={className ? `model-controls ${className}` : "model-controls"}>
      <button ref={tuneTrigger} type="button" className="tune-toggle" aria-expanded={isTuneOpen} aria-controls={tuneDrawerId}
        data-guide-target={!isTuneOpen && guideTuneTarget || undefined}
        aria-describedby={!isTuneOpen && guideTuneTarget ? guideTuneDescribedBy : undefined}
        onClick={() => setTuneOpen(!isTuneOpen)}>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M2 4h3m3 0h6M2 8h8m3 0h1M2 12h2m3 0h7M5 2v4m5 0v4m-6 0v4" />
        </svg>
        Tune <span className="tune-summary">{liveSummary}</span>
        <span className="tune-chevron" aria-hidden="true">⌃</span>
      </button>
      <ResponsiveSettings footer={<>
        {onReset && <button type="button" className="settings-reset" disabled={isDefault} onClick={onReset} aria-label="Reset model defaults"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 2.64-6.36L3 8" /><path d="M3 3v5h5" /></svg>Reset</button>}
        {onOptunaPreset && <span className="settings-preset-action">
          <button type="button" disabled={isOptunaPreset} onClick={onOptunaPreset}>Optuna preset</button>
          <Help label="Optuna preset">{optunaPresetHelp}</Help>
        </span>}
        <ShareSearchLink experiment={experiment} seed={seed} />
      </>}>
        <div className="settings-form">
          <fieldset className="settings-fields"><legend>Experiment</legend>
            {experimentFields}
            <div className="parameter seed-settings">
              <div className="parameter-label"><span>Seed</span><output aria-label={seedLabel}>{seed}</output></div>
              <button type="button" className="resample" title="Restart the search with a random seed from 0 to 99" onClick={onNewSeed}>↻ New seed</button>
            </div>
          </fieldset>
          <p className="settings-impact">{sampler === "random"
            ? "Random draws each trial independently and uniformly across the domain."
            : sampler === "cmaes"
            ? "Changing CMA-ES settings reruns the search up to the current trial."
            : "Tuning this sampler affects future trials."} Changing the problem or seed starts over. Rewinding discards later trials.</p>
          {modelFields}
        </div>
      </ResponsiveSettings>
      <div id={tuneDrawerId} className="tune-drawer" data-open={isTuneOpen || undefined}>
        <div className="tune-drawer-header">
          <strong>Tune</strong>
          <button ref={tuneClose} type="button" className="tune-close" aria-label="Close live controls" onClick={() => {
            setTuneOpen(false);
            tuneTrigger.current?.focus();
          }}>×</button>
        </div>
        {status != null && <div className="model-status" aria-live="polite">{status}</div>}
        {liveControls != null && <section className={liveControlsClassName ? `config live-model-controls ${liveControlsClassName}` : "config live-model-controls"} aria-label={liveControlsLabel}>
          {liveControls}
        </section>}
      </div>
    </div>
  );
}
