import Tick from '../models/Tick.js';
import PrngResearchResult from '../models/PrngResearchResult.js';

const SYMBOLS = ['R_10', 'R_25', 'R_50', 'R_75', 'R_100', '1HZ10V', '1HZ25V', '1HZ50V', '1HZ75V', '1HZ100V'];
const BASELINE = 0.10;
const DISCOVERY_FRACTION = 0.70;
const MIN_DISCOVERY_CONTEXTS = 40;
const MIN_DISCOVERY_HITS = 8;
const MIN_VALIDATION_SAMPLES = 50;
const MIN_VALIDATION_HITS = 10;
const MAX_RETURNED_CANDIDATES = 100;
const ADJUSTED_ALPHA = 0.01;
const MIN_LIFT = 1.5;
const VERIFIED_CANDIDATE_CACHE_TTL_MS = 30 * 1000;
const verifiedCandidateCache = new Map();

export function wilsonLowerBound(successes, total, z = 1.96) {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const p = successes / total;
  const z2 = z * z;
  return (p + z2 / (2 * total) - z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / (1 + z2 / total);
}

// Conservative Hoeffding upper bound for a one-sided binomial test.
export function binomialUpperTail(successes, total, probability = BASELINE) {
  if (total <= 0 || successes <= 0) return 1;
  if (successes > total) return 0;
  const observed = successes / total;
  if (observed <= probability) return 1;
  return Math.exp(-2 * total * Math.pow(observed - probability, 2));
}

export function benjaminiYekutieli(items) {
  const sorted = items.map((item, index) => ({ index, p: Math.max(0, Math.min(1, item.p)) }))
    .sort((a, b) => a.p - b.p);
  const adjusted = Array(items.length).fill(1);
  const dependenceCorrection = sorted.length ? sorted.reduce((sum, _, index) => sum + 1 / (index + 1), 0) : 1;
  let running = 1;
  for (let i = sorted.length - 1; i >= 0; i--) {
    running = Math.min(running, sorted[i].p * sorted.length * dependenceCorrection / (i + 1));
    adjusted[sorted[i].index] = Math.min(1, running);
  }
  return adjusted;
}

function addContextCounts(map, digits, start, end) {
  const nextAllowedIndexByContext = new Map();
  for (let i = start; i < end; i++) {
    for (let length = 2; length <= 4; length++) {
      const contextStart = i - length;
      if (contextStart < start) continue;
      const context = digits.slice(contextStart, i);
      const key = context.join('');
      if (i <= (nextAllowedIndexByContext.get(key) ?? -1)) continue;
      nextAllowedIndexByContext.set(key, i + length);
      let row = map.get(key);
      if (!row) {
        row = { context, counts: Array(10).fill(0), total: 0 };
        map.set(key, row);
      }
      row.counts[digits[i]]++;
      row.total++;
    }
  }
}

function buildCandidates(digits, discoveryEnd) {
  const counts = new Map();
  addContextCounts(counts, digits, 0, discoveryEnd);
  const candidates = [];
  for (const row of counts.values()) {
    if (row.total < MIN_DISCOVERY_CONTEXTS) continue;
    for (let nextDigit = 0; nextDigit < 10; nextDigit++) {
      const hits = row.counts[nextDigit];
      const p = binomialUpperTail(hits, row.total);
      candidates.push({
        context: row.context,
        nextDigit,
        discoverySamples: row.total,
        discoveryHits: hits,
        discoveryRate: hits / row.total,
        discoveryPValue: p
      });
    }
  }
  candidates.sort((a, b) => a.discoveryPValue - b.discoveryPValue);
  return candidates;
}

function countCandidateFromMap(map, context, nextDigit) {
  const row = map.get(context.join(''));
  const samples = row?.total || 0;
  const hits = row?.counts[nextDigit] || 0;
  return { samples, hits, rate: samples ? hits / samples : 0 };
}

export function analyzeDigitSequence(digits) {
  const valid = digits.filter(d => Number.isInteger(d) && d >= 0 && d <= 9);
  if (valid.length < 500) {
    return { status: 'INSUFFICIENT_DATA', totalTicks: valid.length, candidates: [] };
  }
  const discoveryEnd = Math.floor(valid.length * DISCOVERY_FRACTION);
  const validationMid = discoveryEnd + Math.floor((valid.length - discoveryEnd) / 2);
  const discovered = buildCandidates(valid, discoveryEnd);
  const validationA = new Map();
  const validationB = new Map();
  addContextCounts(validationA, valid, discoveryEnd, validationMid);
  addContextCounts(validationB, valid, validationMid, valid.length);
  const discoveryAdjusted = benjaminiYekutieli(discovered.map(c => ({ p: c.discoveryPValue })));
  const tested = discovered.map((candidate, index) => {
    const a = countCandidateFromMap(validationA, candidate.context, candidate.nextDigit);
    const b = countCandidateFromMap(validationB, candidate.context, candidate.nextDigit);
    return { ...candidate, discoveryAdjustedPValue: discoveryAdjusted[index], a, b,
      pA: a.samples ? binomialUpperTail(a.hits, a.samples) : 1,
      pB: b.samples ? binomialUpperTail(b.hits, b.samples) : 1 };
  });
  const adjustedA = benjaminiYekutieli(tested.map(c => ({ p: c.pA })));
  const adjustedB = benjaminiYekutieli(tested.map(c => ({ p: c.pB })));
  const results = tested.map((c, index) => {
    const enough = c.a.samples >= MIN_VALIDATION_SAMPLES && c.b.samples >= MIN_VALIDATION_SAMPLES &&
      c.a.hits >= MIN_VALIDATION_HITS && c.b.hits >= MIN_VALIDATION_HITS;
    const repeatable = wilsonLowerBound(c.a.hits, c.a.samples) > BASELINE &&
      wilsonLowerBound(c.b.hits, c.b.samples) > BASELINE;
    const lift = c.discoveryRate / BASELINE;
    let status = 'REJECTED';
    if (c.discoveryHits < MIN_DISCOVERY_HITS || c.discoveryAdjustedPValue >= ADJUSTED_ALPHA || lift < MIN_LIFT) status = 'REJECTED';
    else if (!enough) status = 'VALIDATING';
    else if (adjustedA[index] < ADJUSTED_ALPHA && adjustedB[index] < ADJUSTED_ALPHA && repeatable) status = 'JACKPOT VERIFIED';
    else status = 'JACKPOT CANDIDATE';
    return {
      context: c.context, nextDigit: c.nextDigit,
      discoverySamples: c.discoverySamples, discoveryHits: c.discoveryHits,
      discoveryRate: Number(c.discoveryRate.toFixed(5)),
      discoveryAdjustedPValue: c.discoveryAdjustedPValue,
      validationSamplesA: c.a.samples, validationHitsA: c.a.hits,
      validationRateA: Number(c.a.rate.toFixed(5)), validationAdjustedPValueA: adjustedA[index],
      validationSamplesB: c.b.samples, validationHitsB: c.b.hits,
      validationRateB: Number(c.b.rate.toFixed(5)), validationAdjustedPValueB: adjustedB[index],
      baselineRate: BASELINE, lift: Number(lift.toFixed(3)), status
    };
  }).filter(c => c.status !== 'REJECTED')
    .sort((a, b) => (a.status === 'JACKPOT VERIFIED' ? -1 : 0) - (b.status === 'JACKPOT VERIFIED' ? -1 : 0) ||
      Math.max(a.validationAdjustedPValueA, a.validationAdjustedPValueB) - Math.max(b.validationAdjustedPValueA, b.validationAdjustedPValueB))
    .slice(0, MAX_RETURNED_CANDIDATES);
  return { status: 'COMPLETE', significanceMethod: 'NON_OVERLAPPING_CONTEXTS_WITH_HOEFFDING_AND_BY_CORRECTION', totalTicks: valid.length, discoveryTicks: discoveryEnd,
    validationTicks: valid.length - discoveryEnd, candidates: results };
}

export async function scanPrngSymbol(symbol) {
  if (!SYMBOLS.includes(symbol)) throw new Error('Unsupported PRNG research symbol');
  await PrngResearchResult.updateOne({ symbol }, { $set: { status: 'SCANNING', error: null } }, { upsert: true });
  try {
    const digits = [];
    const cursor = Tick.find({ symbol, digit: { $gte: 0, $lte: 9 } })
      .select({ digit: 1, epoch: 1 }).sort({ epoch: 1 }).lean().cursor();
    for await (const tick of cursor) digits.push(tick.digit);
    const analysis = analyzeDigitSequence(digits);
    const candidates = analysis.candidates.map(candidate => ({ ...candidate, lastSeenEpoch: null }));
    const result = await PrngResearchResult.findOneAndUpdate(
      { symbol },
      { $set: { status: analysis.status === 'INSUFFICIENT_DATA' ? 'INSUFFICIENT_DATA' : 'COMPLETE',
        totalTicks: analysis.totalTicks, discoveryTicks: analysis.discoveryTicks || 0,
        validationTicks: analysis.validationTicks || 0, candidates,
        scannedAt: new Date(), scanVersion: 1, error: null } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    return result;
  } catch (error) {
    await PrngResearchResult.updateOne({ symbol }, { $set: { status: 'ERROR', error: error.message } }, { upsert: true });
    throw error;
  }
}

export async function getPrngResearchStatus() {
  return PrngResearchResult.find({}).sort({ symbol: 1 }).lean();
}

export async function getVerifiedPrngCandidate(symbol, context) {
  if (!Array.isArray(context) || context.length < 2) return null;

  const now = Date.now();
  let cached = verifiedCandidateCache.get(symbol);

  if (!cached || now - cached.fetchedAt >= VERIFIED_CANDIDATE_CACHE_TTL_MS) {
    const row = await PrngResearchResult.findOne({ symbol, status: 'COMPLETE' }).lean();
    cached = { row, fetchedAt: now };
    verifiedCandidateCache.set(symbol, cached);
  }

  const row = cached.row;
  if (!row || !row.scannedAt || now - new Date(row.scannedAt).getTime() > 7 * 24 * 60 * 60 * 1000) return null;

  return (row.candidates || []).find(candidate => candidate.status === 'JACKPOT VERIFIED' &&
    candidate.context.length <= context.length &&
    candidate.context.every((digit, index) => context.slice(-candidate.context.length)[index] === digit)) || null;
}

export { SYMBOLS as PRNG_RESEARCH_SYMBOLS };
