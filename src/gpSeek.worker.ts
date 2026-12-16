import { respondToGpSeek, type GpSeekRequest, type GpSeekResponse } from "./gpSeek";

// Dedicated module worker for GP catch-up. The page terminates it to cancel.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<GpSeekRequest>) => void) | null;
  postMessage(message: GpSeekResponse): void;
};

scope.onmessage = ({ data }) => scope.postMessage(respondToGpSeek(data));
