import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeDigitSequence,
  benjaminiYekutieli,
  binomialUpperTail,
  wilsonLowerBound
} from './PrngResearchService.js';

test('Benjamini-Yekutieli adjusted values are bounded and monotonic by p-value rank', () => {
  const adjusted = benjaminiYekutieli([{ p: 0.01 }, { p: 0.04 }, { p: 0.03 }]);
  assert.equal(adjusted.length, 3);
  assert.ok(adjusted.every(value => value >= 0 && value <= 1));
  assert.ok(adjusted[0] <= adjusted[2]);
  assert.ok(adjusted[2] <= adjusted[1]);
});

test('conservative significance bound rejects rates at or below baseline', () => {
  assert.equal(binomialUpperTail(10, 100), 1);
  assert.equal(binomialUpperTail(30, 100) < 0.01, true);
  assert.ok(wilsonLowerBound(70, 100) > 0.1);
});

test('uniform-like deterministic sequence does not produce a verified jackpot', () => {
  let state = 0x12345678;
  const digits = [];
  for (let i = 0; i < 50000; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    digits.push((state >>> 0) % 10);
  }
  const result = analyzeDigitSequence(digits);
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.candidates.some(candidate => candidate.status === 'JACKPOT VERIFIED'), false);
});

test('repeatable strong conditional pattern passes separate holdout validation', () => {
  const digits = [];
  const block = [1, 2, 7, 4, 5, 6, 1, 2, 7, 4, 5, 6, 1, 2, 3, 4, 5, 6];
  for (let i = 0; i < 1200; i++) digits.push(...block);
  const result = analyzeDigitSequence(digits);
  const candidate = result.candidates.find(item =>
    item.status === 'JACKPOT VERIFIED' &&
    item.context.join(',') === '1,2' &&
    item.nextDigit === 7
  );
  assert.ok(candidate, 'expected the deliberately repeated context to verify');
  assert.ok(candidate.validationSamplesA >= 50);
  assert.ok(candidate.validationSamplesB >= 50);
  assert.ok(candidate.validationAdjustedPValueA < 0.01);
  assert.ok(candidate.validationAdjustedPValueB < 0.01);
});
