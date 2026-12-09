/**
 * Apply only independently verified PRNG research to the model distribution.
 * Returns an unchanged distribution when the candidate is not verified or invalid.
 */
export function applyVerifiedResearchInfluence(baseProbabilities, candidate) {
  const probabilities = [...baseProbabilities];

  if (
    !candidate ||
    candidate.status !== 'JACKPOT VERIFIED' ||
    !Array.isArray(candidate.context) ||
    candidate.context.length < 2 ||
    !Number.isInteger(candidate.nextDigit) ||
    candidate.nextDigit < 0 ||
    candidate.nextDigit > 9
  ) {
    return { probabilities, researchInfluence: null };
  }

  const samplesA = Number(candidate.validationSamplesA);
  const samplesB = Number(candidate.validationSamplesB);
  const hitsA = Number(candidate.validationHitsA);
  const hitsB = Number(candidate.validationHitsB);
  const validationSamples = samplesA + samplesB;
  const validationHits = hitsA + hitsB;

  if (
    !Number.isFinite(validationSamples) ||
    validationSamples <= 0 ||
    !Number.isFinite(validationHits) ||
    validationHits < 0 ||
    validationHits > validationSamples
  ) {
    return { probabilities, researchInfluence: null };
  }

  const total = probabilities.reduce((sum, value) => sum + value, 0);
  if (
    probabilities.length !== 10 ||
    probabilities.some(value => !Number.isFinite(value) || value < 0) ||
    total <= 0
  ) {
    return { probabilities, researchInfluence: null };
  }

  for (let i = 0; i < probabilities.length; i++) probabilities[i] /= total;

  const observedRate = validationHits / validationSamples;
  const targetDigit = candidate.nextDigit;
  const previousTargetProbability = probabilities[targetDigit];
  const blendedTargetProbability = (previousTargetProbability * 0.75) + (observedRate * 0.25);
  const remainingScale = previousTargetProbability < 1
    ? (1 - blendedTargetProbability) / (1 - previousTargetProbability)
    : 0;

  for (let digit = 0; digit < 10; digit++) {
    probabilities[digit] = digit === targetDigit
      ? blendedTargetProbability
      : probabilities[digit] * remainingScale;
  }

  const normalizedTotal = probabilities.reduce((sum, value) => sum + value, 0);
  if (normalizedTotal > 0) {
    for (let digit = 0; digit < 10; digit++) probabilities[digit] /= normalizedTotal;
  }

  return {
    probabilities,
    researchInfluence: {
      status: 'JACKPOT VERIFIED',
      context: candidate.context,
      nextDigit: targetDigit,
      validationSamples,
      validationRate: Number((observedRate * 100).toFixed(2)),
      blendWeight: 0.25,
      influencedSignal: true
    }
  };
}
