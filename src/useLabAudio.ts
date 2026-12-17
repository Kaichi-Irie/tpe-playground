import { useEffect, useState } from "react";
import { LabAudio } from "./labAudio";

export function useLabAudio(visible: boolean) {
  const [audio] = useState(() => new LabAudio());
  const [soundState, setSoundState] = useState<"off" | "pending" | "on" | "error">("off");

  // The Lab stays mounted on other tabs; release the audio thread until it is shown again.
  useEffect(() => audio.observeVisibility(visible), [visible, audio]);
  useEffect(() => {
    const stop = () => audio.stop();
    window.addEventListener("hashchange", stop);
    return () => {
      window.removeEventListener("hashchange", stop);
      audio.dispose();
    };
  }, [audio]);

  async function toggleSound() {
    if (soundState === "pending") return false;
    if (soundState === "on") {
      audio.disable();
      setSoundState("off");
      return false;
    }
    setSoundState("pending");
    const enabled = await audio.enable();
    setSoundState(enabled ? "on" : "error");
    return enabled;
  }

  function resetSoundState() {
    setSoundState("off");
  }

  return { audio, soundState, toggleSound, resetSoundState };
}
