import mongoose from 'mongoose';

const candidateSchema = new mongoose.Schema({
  context: { type: [Number], required: true },
  nextDigit: { type: Number, min: 0, max: 9, required: true },
  discoverySamples: { type: Number, default: 0 },
  discoveryHits: { type: Number, default: 0 },
  discoveryRate: { type: Number, default: 0 },
  discoveryAdjustedPValue: { type: Number, default: 1 },
  validationSamplesA: { type: Number, default: 0 },
  validationHitsA: { type: Number, default: 0 },
  validationRateA: { type: Number, default: 0 },
  validationAdjustedPValueA: { type: Number, default: 1 },
  validationSamplesB: { type: Number, default: 0 },
  validationHitsB: { type: Number, default: 0 },
  validationRateB: { type: Number, default: 0 },
  validationAdjustedPValueB: { type: Number, default: 1 },
  baselineRate: { type: Number, default: 0.1 },
  lift: { type: Number, default: 0 },
  status: {
    type: String,
    enum: ['WATCH', 'VALIDATING', 'JACKPOT CANDIDATE', 'JACKPOT VERIFIED', 'REJECTED'],
    default: 'WATCH'
  },
  lastSeenEpoch: { type: Number, default: null }
}, { _id: false });

const prngResearchSchema = new mongoose.Schema({
  symbol: { type: String, required: true, unique: true, index: true },
  status: { type: String, enum: ['NOT_SCANNED', 'SCANNING', 'COMPLETE', 'INSUFFICIENT_DATA', 'ERROR'], default: 'NOT_SCANNED' },
  scanVersion: { type: Number, default: 1 },
  totalTicks: { type: Number, default: 0 },
  discoveryTicks: { type: Number, default: 0 },
  validationTicks: { type: Number, default: 0 },
  candidates: { type: [candidateSchema], default: [] },
  scannedAt: { type: Date, default: null },
  error: { type: String, default: null }
}, { timestamps: true, versionKey: false });

export default mongoose.models.PrngResearchResult ||
  mongoose.model('PrngResearchResult', prngResearchSchema);
