import express from 'express';
import rateLimit from 'express-rate-limit';
import requireAuth from '../middleware/requireAuth.js';
import {
  PRNG_RESEARCH_SYMBOLS,
  getPrngResearchStatus,
  scanPrngSymbol
} from '../services/PrngResearchService.js';

const router = express.Router();
let scanInProgress = false;

router.get('/status', async (req, res) => {
  try {
    const results = await getPrngResearchStatus();
    res.json({
      success: true,
      researchType: 'historical-output-anomaly',
      significanceMethod: 'NON_OVERLAPPING_CONTEXTS_WITH_HOEFFDING_AND_BY_CORRECTION',
      warning: 'A statistical output anomaly is not proof of an internal PRNG compromise or a profitable trading edge.',
      supportedSymbols: PRNG_RESEARCH_SYMBOLS,
      results
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/scan', requireAuth, rateLimit({ windowMs: 10 * 60 * 1000, max: 1, standardHeaders: true, legacyHeaders: false }), async (req, res) => {
  if (req.body?.confirm !== 'SCAN_PRNG') {
    return res.status(400).json({
      success: false,
      error: 'Confirmation required',
      required: '{ "confirm": "SCAN_PRNG" }'
    });
  }
  if (scanInProgress) {
    return res.status(409).json({ success: false, status: 'SCANNING', message: 'A PRNG research scan is already running.' });
  }
  const requested = req.body?.symbol ? [String(req.body.symbol).toUpperCase()] : PRNG_RESEARCH_SYMBOLS;
  if (requested.some(symbol => !PRNG_RESEARCH_SYMBOLS.includes(symbol))) {
    return res.status(400).json({ success: false, error: 'Unsupported symbol', supportedSymbols: PRNG_RESEARCH_SYMBOLS });
  }
  scanInProgress = true;
  res.status(202).json({ success: true, status: 'STARTED', symbols: requested, monitor: '/research/prng/status' });
  try {
    for (const symbol of requested) await scanPrngSymbol(symbol);
  } catch (error) {
    console.error('PRNG research scan failed:', error.message);
  } finally {
    scanInProgress = false;
  }
});

export default router;
