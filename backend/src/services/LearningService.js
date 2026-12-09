import Prediction from '../models/Prediction.js';
import { predictNextDigit } from './PredictionEngine.js';
import {
  recordTimePatternTick,
  recordTimePatternOutcome
} from './TimePatternMemoryService.js';
import {
  recordDayTimeTick,
  recordDayTimePredictionOutcome,
  findEstablishedDayTimePatterns
} from './DayTimePatternMemoryService.js';

/*
 * Process ticks sequentially for each symbol.
 *
 * This prevents two ticks for the same symbol
 * from modifying the learning state at the same time.
 */
const symbolQueues = new Map();
const lastDayTimeAlertDateByPattern = new Map();

function getNairobiDateKey(epoch) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date(Number(epoch) * 1000));
  const get = type => parts.find(part => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function queueForSymbol(symbol, task) {
  const previous =
    symbolQueues.get(symbol) ||
    Promise.resolve();

  const next =
    previous
      .catch(() => {})
      .then(task);

  symbolQueues.set(
    symbol,
    next
  );

  return next.finally(() => {
    if (
      symbolQueues.get(symbol) === next
    ) {
      symbolQueues.delete(symbol);
    }
  });
}

/*
 * Process a newly received Deriv tick.
 *
 * ORDER:
 *
 * 1. Resolve the prediction made from the
 *    previous known tick.
 *
 * 2. Create a new prediction based on the
 *    current tick for the NEXT tick.
 */
export function processTickForLearning({
  symbol,
  digit,
  epoch
}) {
  return queueForSymbol(
    symbol,
    async () => {
      /*
       * Validate incoming data.
       */
      if (!symbol) {
        return null;
      }

      if (
        !Number.isInteger(digit) ||
        digit < 0 ||
        digit > 9
      ) {
        console.warn(
          `⚠️ LEARNING SKIPPED: invalid digit for ${symbol}:`,
          digit
        );

        return null;
      }

      if (
        !Number.isFinite(epoch)
      ) {
        console.warn(
          `⚠️ LEARNING SKIPPED: invalid epoch for ${symbol}:`,
          epoch
        );

        return null;
      }

      /*
       * ==========================================
       * STEP 0
       * TIME-PATTERN MEMORY
       * ==========================================
       */

      // Only emit alerts that pass the weekday/time historical holdout test.
      // Legacy minute/10-second patterns are still recorded, but cannot trigger an alert.
      const establishedCandidates = await findEstablishedDayTimePatterns({ symbol, epoch });
      const timePatternAlerts = [];
      const dateKey = getNairobiDateKey(epoch);
      for (const candidate of establishedCandidates) {
        const patternKey = `${symbol}:${candidate.weekday}:${candidate.timeLabel}:digit-${candidate.digit}`;
        if (lastDayTimeAlertDateByPattern.get(patternKey) !== dateKey) {
          lastDayTimeAlertDateByPattern.set(patternKey, dateKey);
          timePatternAlerts.push(candidate);
        }
      }
      const timePatternAlert = timePatternAlerts[0] || null;

      await recordDayTimeTick({ symbol, digit, epoch });
      await recordTimePatternTick({
        symbol,
        digit,
        epoch
      });

      /*
       * ==========================================
       * STEP 1
       * RESOLVE PREVIOUS PREDICTION
       * ==========================================
       */

      const pending =
        await Prediction.findOne({
          symbol,
          result: 'PENDING',

          predictionEpoch: {
            $lt: epoch
          }
        }).sort({
          predictedAt: -1
        });

      let resolved = null;

      if (pending) {
        const won =
          pending.predictedDigit === digit;

        pending.actualDigit =
          digit;

        pending.result =
          won
            ? 'WIN'
            : 'LOSS';

        pending.resolvedAt =
          new Date();

        await pending.save();

        await recordDayTimePredictionOutcome({
          symbol,
          predictedDigit: pending.predictedDigit,
          won,
          predictionEpoch: pending.predictionEpoch
        });

        const timePatternOutcome =
          await recordTimePatternOutcome({
            symbol,
            predictedDigit: pending.predictedDigit,
            actualDigit: digit,
            epoch: pending.predictionEpoch
          });

        resolved = {
          predictionId:
            pending._id.toString(),

          predictedDigit:
            pending.predictedDigit,

          actualDigit:
            digit,

          pattern:
            pending.pattern || [],

          result:
            won
              ? 'WIN'
              : 'LOSS',

          probability:
            pending.probability,

          probabilityPercent:
            Number(
              (
                pending.probability *
                100
              ).toFixed(2)
            ),

          timePatternOutcome
        };

        console.log(
          `${won ? '✅' : '❌'} PREDICTION RESULT ${symbol}: predicted=${pending.predictedDigit} actual=${digit} result=${won ? 'WIN' : 'LOSS'} pattern=${JSON.stringify(pending.pattern || [])}`
        );
      }

      /*
       * ==========================================
       * STEP 2
       * CHECK WHETHER THIS TICK ALREADY HAS
       * A PREDICTION
       * ==========================================
       */

      const existing =
        await Prediction.findOne({
          symbol,
          predictionEpoch: epoch
        });

      if (existing) {
        console.log(
          `ℹ️ PREDICTION ALREADY EXISTS ${symbol}: epoch=${epoch} digit=${existing.predictedDigit}`
        );

        return {
          resolved,
          timePatternAlert,
          timePatternAlerts,

          prediction: {
            id:
              existing._id.toString(),

            symbol,

            predictedDigit:
              existing.predictedDigit,

            probability:
              existing.probability,

            probabilityPercent:
              Number(
                (
                  existing.probability *
                  100
                ).toFixed(2)
              ),

            signal:
              existing.signal,

            strategy:
              existing.strategy,

            historySize:
              existing.historySize,

            currentDigit:
              existing.currentDigit,

            pattern:
              existing.pattern || [],

            patternsByLength:
              existing.patternsByLength || {},

            transitionSamples:
              existing.transitionSamples,

            researchInfluence: existing.researchInfluence || null,

            timePattern:
              timePatternAlert,

            status:
              existing.result
          }
        };
      }

      /*
       * ==========================================
       * STEP 3
       * PREDICT THE NEXT TICK
       * ==========================================
       */

      const prediction =
        await predictNextDigit(
          symbol,
          {
            symbol,
            digit,
            epoch
          }
        );

      if (
        !prediction ||
        prediction.prediction === null ||
        prediction.prediction === undefined
      ) {
        console.log(
          `⏳ NOT READY TO PREDICT ${symbol}:`,
          prediction?.reason ||
            'insufficient history'
        );

        return {
          resolved,
          timePatternAlert,
          timePatternAlerts,
          prediction: null
        };
      }

      /*
       * Validate predicted digit.
       */
      if (
        !Number.isInteger(
          prediction.prediction
        ) ||
        prediction.prediction < 0 ||
        prediction.prediction > 9
      ) {
        console.error(
          `❌ INVALID PREDICTION GENERATED FOR ${symbol}:`,
          prediction.prediction
        );

        return {
          resolved,
          timePatternAlert,
          timePatternAlerts,
          prediction: null
        };
      }

      /*
       * ==========================================
       * STEP 4
       * SAVE LOCKED PREDICTION
       * ==========================================
       */

      const savedPrediction =
        await Prediction.create({
          symbol,

          predictionEpoch:
            epoch,

          pattern:
            Array.isArray(
              prediction.pattern
            )
              ? prediction.pattern
              : [],

          patternsByLength:
            prediction.patternsByLength || {},

          predictedDigit:
            prediction.prediction,

          actualDigit:
            null,

          probability:
            prediction.probability,

          signal:
            prediction.signal,

          result:
            'PENDING',

          strategy:
            prediction.strategy,

          historySize:
            prediction.historySize,

          currentDigit:
            prediction.currentDigit,

          transitionSamples:
            prediction.transitionSamples,

          researchInfluence: prediction.researchInfluence || null,

          predictedAt:
            new Date(),

          resolvedAt:
            null
        });

      console.log(
        `🔒 NEXT PREDICTION LOCKED ${symbol}: digit=${prediction.prediction} probability=${prediction.probabilityPercent}% signal=${prediction.signal} history=${prediction.historySize} pattern=${JSON.stringify(prediction.pattern || [])} epoch=${epoch}`
      );

      return {
        resolved,
        timePatternAlert,
        timePatternAlerts,

        prediction: {
          id:
            savedPrediction._id.toString(),

          symbol,

          predictedDigit:
            prediction.prediction,

          probability:
            prediction.probability,

          probabilityPercent:
            prediction.probabilityPercent,

          signal:
            prediction.signal,

          strategy:
            prediction.strategy,

          historySize:
            prediction.historySize,

          currentDigit:
            prediction.currentDigit,

          pattern:
            prediction.pattern || [],

          patternsByLength:
            prediction.patternsByLength || {},

          patternAnalysis:
            prediction.patternAnalysis || [],

          learning:
            prediction.learning || {},

          transitionSamples:
            prediction.transitionSamples,

          researchInfluence: prediction.researchInfluence || null,

          timePattern:
            timePatternAlert ||
            null,

          status:
            'PENDING'
        }
      };
    }
  );
}
