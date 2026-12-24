/** Negated TPE acquisition −log(ℓ/g): lower (negative) is preferred, higher (positive) is avoided. */
export const tpePotential = (logRatio: number) => (logRatio === 0 ? 0 : -logRatio);

/**
 * Symmetric signed log1p normalization in [-1, 1] anchored at 0 (ℓ = g):
 * - negative values (< 0) mark attractive Good-dominated wells (ℓ > g)
 * - 0 marks the neutral boundary (ℓ = g)
 * - positive values (> 0) mark repulsive Bad-dominated ridges (g > ℓ)
 */
export function createPotentialNormalizer(logRatioMin: number, logRatioMax: number) {
  const finiteMin = Number.isFinite(logRatioMin) ? Math.abs(logRatioMin) : 0;
  const finiteMax = Number.isFinite(logRatioMax) ? Math.abs(logRatioMax) : 0;
  const denom = Math.log1p(Math.max(finiteMin, finiteMax));
  return (logRatio: number) => {
    const potential = tpePotential(logRatio);
    if (!Number.isFinite(potential)) return potential > 0 ? 1 : potential < 0 ? -1 : 0;
    if (denom <= 0) return 0;
    return Math.sign(potential) * Math.log1p(Math.abs(potential)) / denom;
  };
}
