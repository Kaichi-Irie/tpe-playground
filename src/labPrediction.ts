import type { buildExplanation } from "./explanation";

export type CandidateMetrics = {
  index: number;
  x: number;
  l: number;
  g: number;
  ratio: number;
  rank: number;
  isWinner: boolean;
};

type CandidateData = Pick<ReturnType<typeof buildExplanation>, "candidates" | "selectedIndex">;

export function getCandidateMetrics({ candidates, selectedIndex }: CandidateData): CandidateMetrics[] {
  // Stable ties follow the model's first-candidate tie break.
  const ranked = candidates.map((candidate, index) => ({ score: candidate.score, index }))
    .sort((a, b) => b.score - a.score);
  const ranks = candidates.map(() => 0);
  ranked.forEach(({ index }, rank) => { ranks[index] = rank + 1; });
  return candidates.map(({ params, logL, logG, score }, index) => ({
    index,
    x: params.x,
    l: Math.exp(logL),
    g: Math.exp(logG),
    ratio: Math.exp(score),
    rank: ranks[index],
    isWinner: index === selectedIndex,
  }));
}

export type PredictionState = {
  phase: "predicting" | "revealed";
  guessedIndex: number | null;
  streak: number;
  bestStreak: number;
  attempts: number;
  hits: number;
};

export function createPredictionState(): PredictionState {
  return { phase: "predicting", guessedIndex: null, streak: 0, bestStreak: 0, attempts: 0, hits: 0 };
}

export function startChoosePrediction(state: PredictionState): PredictionState {
  return { ...state, phase: "predicting", guessedIndex: null };
}

export function submitPrediction(state: PredictionState, guessedIndex: number, winnerIndex: number): PredictionState {
  if (state.phase === "revealed") return state;
  const hit = guessedIndex === winnerIndex;
  const streak = hit ? state.streak + 1 : 0;
  return {
    phase: "revealed",
    guessedIndex,
    streak,
    bestStreak: Math.max(state.bestStreak, streak),
    attempts: state.attempts + 1,
    hits: state.hits + Number(hit),
  };
}

export function skipPrediction(state: PredictionState): PredictionState {
  if (state.phase === "revealed") return state;
  return { ...state, phase: "revealed", guessedIndex: null };
}

// Evaluate exposes the winner. Returning to Choose can inspect it, but cannot score it.
// Preserve identity on repeat renders of the same batch and stage.
export function enterPredictionStage(state: PredictionState, sameBatch: boolean, stage: 7 | 8): PredictionState {
  const current = sameBatch ? state : startChoosePrediction(state);
  return stage === 8 ? skipPrediction(current) : current;
}

export function resetPredictions(): PredictionState {
  return createPredictionState();
}

export function explainPrediction(guess: CandidateMetrics, winner: CandidateMetrics): string {
  if (guess.isWinner) return "Exact hit! Your pick had the highest ℓ/g ratio.";
  if (guess.l >= winner.l) {
    return `Close (#${guess.rank}) — z${guess.index + 1} had high ℓ(x), but g(x) was higher too, lowering ℓ/g.`;
  }
  return `Ranked #${guess.rank} — z${winner.index + 1} beat it with a higher ℓ/g ratio and higher ℓ(x).`;
}

export type SensitivityDelta = string | null;

type SettingSummary = {
  goodCount: number;
  totalCount: number;
  candidateCount: number;
  winner?: Pick<CandidateMetrics, "x" | "ratio">;
};

function signedCoordinate(x: number): string {
  return `${x >= 0 ? "+" : ""}${x.toFixed(2)}`;
}

export function describeSettingDelta(prev: SettingSummary, next: SettingSummary): SensitivityDelta {
  if (prev.goodCount !== next.goodCount) {
    return `Good split: ${prev.goodCount} → ${next.goodCount} of ${next.totalCount}`;
  }
  if (prev.winner && next.winner && Math.abs(next.winner.x - prev.winner.x) >= 0.05) {
    return `Winner shifted: x = ${signedCoordinate(prev.winner.x)} → ${signedCoordinate(next.winner.x)}`;
  }
  if (prev.candidateCount !== next.candidateCount) {
    return `Candidate pool: ${prev.candidateCount} → ${next.candidateCount}`;
  }
  if (prev.winner && next.winner) {
    const before = prev.winner.ratio.toPrecision(3);
    const after = next.winner.ratio.toPrecision(3);
    if (before !== after) return `Winner ℓ/g: ${before} → ${after}`;
  }
  return null;
}
