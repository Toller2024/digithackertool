import test from 'node:test';
import assert from 'node:assert/strict';
import { applyVerifiedResearchInfluence } from './ResearchInfluence.js';

const baseline = Array(10).fill(0.1);

test('unverified research candidates cannot alter prediction probabilities', () => {
  for (const status of ['WATCH', 'VALIDATING', 'JACKPOT CANDIDATE', 'REJECTED']) {
    const result = applyVerifiedResearchInfluence(baseline, {
      status, context: [1, 2], nextDigit: 7,
      validationSamplesA: 100, validationSamplesB: 100,
      validationHitsA: 80, validationHitsB: 80
    });
    assert.deepEqual(result.probabilities, baseline);
    assert.equal(result.researchInfluence, null);
  }
});

test('verified candidate blends validation rate and preserves a normalized distribution', () => {
  const result = applyVerifiedResearchInfluence(baseline, {
    status: 'JACKPOT VERIFIED', context: [1, 2], nextDigit: 7,
    validationSamplesA: 100, validationSamplesB: 100,
    validationHitsA: 60, validationHitsB: 80
  });
  assert.equal(result.researchInfluence.influencedSignal, true);
  assert.equal(result.researchInfluence.validationRate, 70);
  assert.ok(result.probabilities[7] > baseline[7]);
  assert.ok(Math.abs(result.probabilities.reduce((sum, value) => sum + value, 0) - 1) < 1e-12);
});

test('invalid validation counts cannot influence the prediction', () => {
  const result = applyVerifiedResearchInfluence(baseline, {
    status: 'JACKPOT VERIFIED', context: [1, 2], nextDigit: 7,
    validationSamplesA: 0, validationSamplesB: 0,
    validationHitsA: 1, validationHitsB: 1
  });
  assert.deepEqual(result.probabilities, baseline);
  assert.equal(result.researchInfluence, null);
});
