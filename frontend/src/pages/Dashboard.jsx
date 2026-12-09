import { useEffect, useRef, useState } from 'react';

const BACKEND_URL =
  'https://digithackertool-backend.onrender.com';

const SYMBOLS = [
  {
    symbol: 'R_10',
    name: 'Volatility 10'
  },
  {
    symbol: 'R_25',
    name: 'Volatility 25'
  },
  {
    symbol: 'R_50',
    name: 'Volatility 50'
  },
  {
    symbol: 'R_75',
    name: 'Volatility 75'
  },
  {
    symbol: 'R_100',
    name: 'Volatility 100'
  }
];

const REQUIRED_TICKS = 30;

export default function Dashboard() {
  const [prngResearch, setPrngResearch] = useState([]);
  const [prngScanBusy, setPrngScanBusy] = useState(false);
  const prngScanActive = useRef(false);
  const verifiedPrngAlerts = useRef(new Set());
  const researchInitialized = useRef(false);

  const [notificationsEnabled, setNotificationsEnabled] = useState(() =>
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted'
  );

  const [marketData, setMarketData] = useState(() => {
    const initial = {};

    SYMBOLS.forEach(({ symbol }) => {
      initial[symbol] = {
        ticks: [],
        prediction: null,
        result: null,
        timePatternAlert: null,
        loading: true,
        connected: false,
        error: null
      };
    });

    return initial;
  });

  const streams = useRef({});
  const mounted = useRef(false);

  async function enableNotifications() {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return;
    }

    try {
      const permission = await Notification.requestPermission();
      setNotificationsEnabled(permission === 'granted');
    } catch (error) {
      console.error('Notification permission request failed:', error);
    }
  }

  useEffect(() => {
    mounted.current = true;

    console.log('====================================');
    console.log('🚀 DASHBOARD ADAPTIVE LEARNING START');
    console.log('====================================');

    SYMBOLS.forEach(({ symbol }) => {
      startStream(symbol);
    });

    return () => {
      mounted.current = false;

      console.log(
        '🛑 DASHBOARD STOPPING TICK STREAMS'
      );

      Object.values(streams.current).forEach(
        (source) => {
          try {
            source.close();
          } catch (error) {
            console.error(
              'Stream close error:',
              error
            );
          }
        }
      );

      streams.current = {};
    };
  }, []);

  useEffect(() => {
    let active = true;
    const loadResearch = async () => {
      try {
        const response = await fetch(`${BACKEND_URL}/research/prng/status`);
        if (!response.ok) return;
        const payload = await response.json();
        if (!active || !payload.success) return;
        const results = payload.results || [];
        const nextKeys = new Set();
        for (const row of results) {
          for (const candidate of row.candidates || []) {
            if (candidate.status !== 'JACKPOT VERIFIED') continue;
            const key = `${row.symbol}:${candidate.context.join('')}:${candidate.nextDigit}`;
            nextKeys.add(key);
            if (researchInitialized.current && !verifiedPrngAlerts.current.has(key) && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
              new Notification(`DigiHackerTool — JACKPOT VERIFIED · ${row.symbol}`, {
                body: `Validated output anomaly: context ${candidate.context.join(' → ')} predicted digit ${candidate.nextDigit}. This is statistical evidence, not a guaranteed trade.`,
                tag: `prng-${key}`
              });
            }
          }
        }
        verifiedPrngAlerts.current = nextKeys;
        researchInitialized.current = true;
        setPrngResearch(results);
        if (prngScanActive.current && results.length > 0 && results.every(row => row.status !== 'SCANNING')) {
          prngScanActive.current = false;
          setPrngScanBusy(false);
        }
      } catch (error) {
        console.error('PRNG research status unavailable:', error);
      }
    };
    loadResearch();
    const timer = setInterval(loadResearch, 20000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  async function startPrngScan() {
    if (prngScanBusy) return;
    setPrngScanBusy(true);
    try {
      const response = await fetch(`${BACKEND_URL}/research/prng/scan`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: 'SCAN_PRNG' })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Unable to start PRNG scan');
      prngScanActive.current = true;
    } catch (error) {
      console.error('PRNG scan could not start:', error);
      window.alert(error.message);
      setPrngScanBusy(false);
      prngScanActive.current = false;
    }
  }

  /*
   * ==========================================
   * START SSE STREAM
   * ==========================================
   */
  function startStream(symbol) {
    if (!mounted.current) {
      return;
    }

    if (streams.current[symbol]) {
      try {
        streams.current[symbol].close();
      } catch (_) {}
    }

    const url =
      `${BACKEND_URL}/ticks/stream/${symbol}`;

    console.log(
      `📡 Connecting to ${symbol}:`,
      url
    );

    const source =
      new EventSource(url);

    streams.current[symbol] = source;

    /*
     * ========================================
     * CONNECTION OPEN
     * ========================================
     */
    source.onopen = () => {
      console.log(
        `✅ SSE CONNECTED: ${symbol}`
      );

      if (!mounted.current) {
        return;
      }

      setMarketData((previous) => ({
        ...previous,

        [symbol]: {
          ...previous[symbol],

          connected: true,

          error: null
        }
      }));
    };

    /*
     * ========================================
     * CONNECTED EVENT
     * ========================================
     */
    source.addEventListener(
      'connected',
      (event) => {
        console.log(
          `🔗 CONNECTED EVENT ${symbol}:`,
          event.data
        );

        if (!mounted.current) {
          return;
        }

        setMarketData((previous) => ({
          ...previous,

          [symbol]: {
            ...previous[symbol],

            connected: true,

            error: null
          }
        }));
      }
    );

    /*
     * ========================================
     * LIVE TICK EVENT
     * ========================================
     *
     * Backend sends:
     *
     * event: message
     * data: {...}
     */
    source.addEventListener(
      'message',
      (event) => {
        try {
          const tick =
            JSON.parse(event.data);

          console.log(
            `📥 TICK RECEIVED ${symbol}:`,
            tick
          );

          const quote =
            Number(
              tick.quote ??
              tick.price ??
              tick.spot
            );

          if (
            !Number.isFinite(quote)
          ) {
            console.warn(
              `⚠️ Invalid quote ${symbol}:`,
              tick
            );

            return;
          }

          if (!mounted.current) {
            return;
          }

          setMarketData((previous) => {
            const oldTicks =
              previous[symbol]?.ticks ||
              [];

            const newTicks = [
              ...oldTicks,
              quote
            ].slice(
              -REQUIRED_TICKS
            );

            console.log(
              `📊 ${symbol}: ${newTicks.length}/${REQUIRED_TICKS} TICKS`
            );

            return {
              ...previous,

              [symbol]: {
                ...previous[symbol],

                ticks: newTicks,

                loading:
                  newTicks.length <
                  REQUIRED_TICKS,

                connected: true,

                error: null
              }
            };
          });
        } catch (error) {
          console.error(
            `❌ Failed to process ${symbol} tick:`,
            error
          );
        }
      }
    );

    /*
     * ========================================
     * ADAPTIVE PREDICTION EVENT
     * ========================================
     *
     * This comes directly from:
     *
     * PredictionEngine
     *      ↓
     * LearningService
     *      ↓
     * ticks.js
     *      ↓
     * Dashboard
     */
    source.addEventListener(
      'prediction',
      (event) => {
        try {
          console.log(
            `🎯 ADAPTIVE PREDICTION RECEIVED ${symbol}:`,
            event.data
          );

          const data =
            JSON.parse(event.data);

          const prediction =
            data.prediction;

          if (!prediction) {
            return;
          }

          if (!mounted.current) {
            return;
          }

          setMarketData((previous) => ({
            ...previous,

            [symbol]: {
              ...previous[symbol],

              prediction,

              connected: true,

              error: null
            }
          }));
        } catch (error) {
          console.error(
            `❌ Prediction event error ${symbol}:`,
            error
          );
        }
      }
    );

    /*
     * ========================================
     * WIN / LOSS RESULT EVENT
     * ========================================
     */
    source.addEventListener(
      'result',
      (event) => {
        try {
          console.log(
            `📈 LEARNING RESULT RECEIVED ${symbol}:`,
            event.data
          );

          const data =
            JSON.parse(event.data);

          const result =
            data.result;

          if (!result) {
            return;
          }

          if (!mounted.current) {
            return;
          }

          setMarketData((previous) => ({
            ...previous,

            [symbol]: {
              ...previous[symbol],

              result,

              connected: true,

              error: null
            }
          }));
        } catch (error) {
          console.error(
            `❌ Result event error ${symbol}:`,
            error
          );
        }
      }
    );

    /*
     * ========================================
     * RECURRING TIME-PATTERN ALERT
     * ========================================
     */
    source.addEventListener(
      'timePatternAlert',
      (event) => {
        try {
          console.log(
            `⏰ TIME-PATTERN ALERT RECEIVED ${symbol}:`,
            event.data
          );

          const alertData =
            JSON.parse(event.data);

          if (!alertData || alertData.status !== 'ESTABLISHED_PATTERN') {
            // Ignore legacy time alerts; only show independently validated weekday/time patterns.
            return;
          }

          if (!mounted.current) {
            return;
          }

          setMarketData((previous) => {
            const oldAlerts = previous[symbol]?.timePatternAlerts || [];
            const key = item => `${item.weekday}:${item.timeLabel}:${item.digit}`;
            const nextAlerts = [...oldAlerts.filter(item => key(item) !== key(alertData)), alertData];
            return { ...previous, [symbol]: { ...previous[symbol], timePatternAlert: alertData, timePatternAlerts: nextAlerts, connected: true, error: null } };
          });

          /*
           * Use the browser notification only when
           * permission has already been granted.
           * The dashboard alert itself does not depend
           * on browser notification permission.
           */
          if (
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'granted'
          ) {
            new Notification(
              `DigiHackerTool — ${symbol}`,
              {
                body:
                  `Verified weekday/time pattern: digit ${alertData.digit} on ${alertData.weekday} at ${alertData.timeLabel} — discovery ${alertData.historicalRate}% (lower bound ${alertData.historicalLowerBound}%), validation ${alertData.validationRate}% (lower bound ${alertData.validationLowerBound}%) across ${alertData.discoveryDates} discovery dates and ${alertData.validationDates} validation dates.`,
                tag:
                  `time-pattern-${symbol}-${alertData.weekday}-${alertData.timeLabel}-${alertData.digit}`
              }
            );
          }
        } catch (error) {
          console.error(
            `❌ Time-pattern alert error ${symbol}:`,
            error
          );
        }
      }
    );

    /*
     * ========================================
     * SSE ERROR
     * ========================================
     */
    source.onerror = (error) => {
      console.error(
        `❌ SSE ERROR: ${symbol}`,
        error
      );

      if (!mounted.current) {
        return;
      }

      setMarketData((previous) => ({
        ...previous,

        [symbol]: {
          ...previous[symbol],

          connected: false,

          error:
            'Connection lost. Reconnecting...'
        }
      }));
    };
  }

  /*
   * ==========================================
   * FORMAT PERCENTAGE
   * ==========================================
   */
  function formatProbability(prediction) {
    if (!prediction) {
      return '—';
    }

    if (
      Number.isFinite(
        prediction.probabilityPercent
      )
    ) {
      return `${prediction.probabilityPercent}%`;
    }

    if (
      Number.isFinite(
        prediction.probability
      )
    ) {
      return `${(
        prediction.probability * 100
      ).toFixed(2)}%`;
    }

    return '—';
  }

  /*
   * ==========================================
   * SIGNAL STYLE
   * ==========================================
   */
  function getSignalStyle(signal) {
    if (signal === 'ENTRY') {
      return styles.entry;
    }

    if (signal === 'WAIT') {
      return styles.wait;
    }

    if (signal === 'NO_ENTRY') {
      return styles.noEntry;
    }

    return styles.wait;
  }

  /*
   * ==========================================
   * RENDER ADAPTIVE PREDICTION
   * ==========================================
   */
  function renderPrediction(data) {
    const prediction =
      data?.prediction;

    if (!prediction) {
      return (
        <div style={styles.waitingPrediction}>
          Waiting for adaptive prediction...
        </div>
      );
    }

    const signal =
      prediction.signal ||
      'WAIT';

    const result =
      data.result;

    const timePatternAlerts =
      data.timePatternAlerts || (data.timePatternAlert ? [data.timePatternAlert] : []);

    return (
      <div style={styles.predictionBox}>

        {timePatternAlerts.map((timePatternAlert) => (
          <div key={`${timePatternAlert.weekday}-${timePatternAlert.timeLabel}-${timePatternAlert.digit}`} style={styles.timePatternAlert}>
            <div style={styles.timePatternAlertTitle}>🔔 VERIFIED WEEKDAY · TIME PATTERN</div>
            <div style={styles.timePatternAlertDigit}>DIGIT {timePatternAlert.digit}</div>
            <div style={styles.timePatternAlertDetails}>{timePatternAlert.weekday} · {timePatternAlert.timeLabel} · discovery {timePatternAlert.historicalRate}% · validation {timePatternAlert.validationRate}%</div>
            <div style={styles.timePatternAlertEvidence}>Separate chronological holdout · baseline 10% · discovery lower bound {timePatternAlert.historicalLowerBound}% · validation lower bound {timePatternAlert.validationLowerBound}% · dates {timePatternAlert.discoveryDates}/{timePatternAlert.validationDates}</div>
          </div>
        ))}

        {prediction.researchInfluence?.influencedSignal && (
          <div style={styles.timePatternAlert}>
            <div style={styles.timePatternAlertTitle}>🏆 JACKPOT VERIFIED · SIGNAL INFLUENCE ACTIVE</div>
            <div style={styles.timePatternAlertDetails}>Context {prediction.researchInfluence.context.join(' → ')} → digit {prediction.researchInfluence.nextDigit}</div>
            <div style={styles.timePatternAlertEvidence}>Independent holdout samples {prediction.researchInfluence.validationSamples} · observed rate {prediction.researchInfluence.validationRate}% · conservative blend {prediction.researchInfluence.blendWeight * 100}%</div>
          </div>
        )}

        <div style={styles.predictionHeader}>
          <div style={styles.predictionTitle}>
            Adaptive Prediction
          </div>

          <div
            style={{
              ...styles.signal,
              ...getSignalStyle(signal)
            }}
          >
            {signal.replace(
              '_',
              ' '
            )}
          </div>
        </div>

        <div style={styles.mainPrediction}>
          <div style={styles.digitLabel}>
            NEXT DIGIT
          </div>

          <div style={styles.predictedDigit}>
            {prediction.predictedDigit ??
              '—'}
          </div>
        </div>

        <div style={styles.row}>
          <span>Probability</span>

          <strong>
            {formatProbability(
              prediction
            )}
          </strong>
        </div>

        <div style={styles.row}>
          <span>Historical Ticks</span>

          <strong>
            {prediction.historySize ??
              '—'}
          </strong>
        </div>

        <div style={styles.row}>
          <span>Current Digit</span>

          <strong>
            {prediction.currentDigit ??
              '—'}
          </strong>
        </div>

        <div style={styles.row}>
          <span>Pattern</span>

          <strong>
            {Array.isArray(
              prediction.pattern
            )
              ? prediction.pattern.join(
                  ' → '
                )
              : '—'}
          </strong>
        </div>

        <div style={styles.patternAnalysis}>
          <div style={styles.patternAnalysisTitle}>MULTI-SCALE PATTERN MEMORY</div>
          {(prediction.patternAnalysis || []).map((item) => (
            <div key={item.length} style={styles.patternAnalysisRow}>
              <span>{item.length}-digit context: {Array.isArray(item.pattern) ? item.pattern.join(' → ') : '—'}</span>
              <strong>
                {item.samples} historical matches · {item.strongestDigit == null ? 'no match' : `top ${item.strongestDigit} (${item.strongestProbability}%)`}
                {' · outcomes '}
                {prediction.learning?.patternPerformanceByLength?.[String(item.length)]?.wins ?? 0}W/
                {prediction.learning?.patternPerformanceByLength?.[String(item.length)]?.losses ?? 0}L
                {prediction.learning?.patternPerformanceByLength?.[String(item.length)]?.winRate != null
                  ? ` · smoothed win rate ${prediction.learning.patternPerformanceByLength[String(item.length)].winRate}%`
                  : ''}
              </strong>
            </div>
          ))}
        </div>

        <div style={styles.row}>
          <span>Transition Samples</span>

          <strong>
            {prediction.transitionSamples ??
              '—'}
          </strong>
        </div>

        <div style={styles.row}>
          <span>Strategy</span>

          <strong style={styles.strategy}>
            {prediction.strategy ||
              'Adaptive Learning'}
          </strong>
        </div>

        {result && (
          <div
            style={{
              ...styles.resultBox,

              ...(result.result === 'WIN'
                ? styles.win
                : styles.loss)
            }}
          >
            <div style={styles.resultTitle}>
              {result.result === 'WIN'
                ? '✅ WIN'
                : '❌ LOSS'}
            </div>

            <div style={styles.resultDetails}>
              Predicted:{' '}
              <strong>
                {result.predictedDigit}
              </strong>

              {'   '}

              Actual:{' '}
              <strong>
                {result.actualDigit}
              </strong>
            </div>
          </div>
        )}
      </div>
    );
  }

  /*
   * ==========================================
   * DASHBOARD
   * ==========================================
   */
  return (
    <div style={styles.page}>

      <div style={styles.header}>
        <h1 style={styles.title}>
          Live Predictions
        </h1>

        <p style={styles.subtitle}>
          Adaptive historical-learning
          engine
        </p>
      </div>

      <div style={styles.learningBanner}>
        🧠 Predictions are generated from
        historical tick learning and live
        results.

        <div style={styles.notificationRow}>
          {typeof window !== 'undefined' && 'Notification' in window ? (
            notificationsEnabled ? (
              <span style={styles.notificationEnabled}>
                🔔 Browser alerts enabled
              </span>
            ) : (
              <button
                type="button"
                onClick={enableNotifications}
                style={styles.notificationButton}
              >
                🔔 Enable browser alerts
              </button>
            )
          ) : (
            <span style={styles.notificationUnavailable}>
              Browser notifications are not supported here.
            </span>
          )}
        </div>
      </div>

      <section style={styles.prngPanel}>
        <div style={styles.prngHeader}>
          <div>
            <div style={styles.prngTitle}>PRNG RESEARCH · JACKPOT WATCH</div>
            <div style={styles.prngSubtitle}>Historical output-anomaly testing · discovery and two separate holdout checks</div>
          </div>
          <button type="button" style={styles.prngButton} onClick={startPrngScan} disabled={prngScanBusy}>
            {prngScanBusy ? 'Scanning…' : 'Run PRNG scan'}
          </button>
        </div>
        {prngResearch.length === 0 ? (
          <div style={styles.prngEmpty}>No PRNG research scan has been completed yet. Run a scan to inspect stored historical ticks.</div>
        ) : (
          <div style={styles.prngResults}>
            {prngResearch.map(row => {
              const verified = (row.candidates || []).filter(item => item.status === 'JACKPOT VERIFIED');
              const candidates = verified.length ? verified : (row.candidates || []).filter(item => item.status !== 'REJECTED').slice(0, 2);
              return (
                <div key={row.symbol} style={styles.prngSymbol}>
                  <div style={styles.prngSymbolHeader}><strong>{row.symbol}</strong><span>{row.status} · {Number(row.totalTicks || 0).toLocaleString()} ticks</span></div>
                  {candidates.length === 0 ? <div style={styles.prngEmpty}>No qualifying candidate in the stored scan.</div> : candidates.slice(0, 3).map((item, index) => (
                    <div key={`${item.context.join('')}-${item.nextDigit}-${index}`} style={styles.prngCandidate}>
                      <strong>{item.status}</strong> · context {item.context.join(' → ')} → digit {item.nextDigit}
                      <div style={styles.prngEvidence}>Discovery {item.discoveryRate * 100}% · validation A {item.validationRateA * 100}% ({item.validationSamplesA}) · validation B {item.validationRateB * 100}% ({item.validationSamplesB}) · lift {item.lift}×</div>
                      <div style={styles.prngEvidence}>BY-adjusted Hoeffding bounds: {Number(item.discoveryAdjustedPValue).toExponential(2)} / {Number(item.validationAdjustedPValueA).toExponential(2)} / {Number(item.validationAdjustedPValueB).toExponential(2)}</div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
        <div style={styles.prngDisclaimer}>A verified finding means a repeatable statistical anomaly in historical outputs. It does not prove access to Deriv’s internal RNG, guarantee a future digit, or guarantee profit. Only VERIFIED findings may influence the model, and the existing ENTRY / WAIT / NO_ENTRY rules remain active.</div>
      </section>

      <div style={styles.grid}>
        {SYMBOLS.map(
          ({
            symbol,
            name
          }) => {
            const data =
              marketData[symbol] || {
                ticks: [],
                prediction: null,
                result: null,
                timePatternAlert: null,
                loading: true,
                connected: false,
                error: null
              };

            const count =
              data.ticks.length;

            const ready =
              count >=
              REQUIRED_TICKS;

            const progress =
              Math.min(
                (count /
                  REQUIRED_TICKS) *
                  100,
                100
              );

            return (
              <div
                key={symbol}
                style={styles.card}
              >

                <div
                  style={
                    styles.cardHeader
                  }
                >
                  <div>
                    <h2
                      style={
                        styles.name
                      }
                    >
                      {name}
                    </h2>

                    <div
                      style={
                        styles.symbol
                      }
                    >
                      {symbol}
                    </div>
                  </div>

                  <div
                    style={{
                      ...styles.status,

                      ...(data.connected
                        ? styles.live
                        : styles.connecting)
                    }}
                  >
                    <span
                      style={
                        styles.statusDot
                      }
                    />

                    {data.connected
                      ? 'LIVE'
                      : 'CONNECTING'}
                  </div>
                </div>

                {data.error && (
                  <div
                    style={
                      styles.error
                    }
                  >
                    {data.error}
                  </div>
                )}

                {!ready && (
                  <div
                    style={
                      styles.collecting
                    }
                  >
                    <div>
                      Collecting live
                      ticks...
                    </div>

                    <div
                      style={
                        styles.progressText
                      }
                    >
                      {count}/
                      {REQUIRED_TICKS}{' '}
                      ticks
                    </div>

                    <div
                      style={
                        styles.progressBackground
                      }
                    >
                      <div
                        style={{
                          ...styles.progressBar,

                          width:
                            `${progress}%`
                        }}
                      />
                    </div>

                    <div
                      style={
                        styles.waiting
                      }
                    >
                      Live display becomes
                      ready after{' '}
                      {REQUIRED_TICKS}{' '}
                      ticks.
                    </div>
                  </div>
                )}

                {ready &&
                  renderPrediction(
                    data
                  )}

                {!data.prediction &&
                  ready && (
                    <div
                      style={
                        styles.learningStatus
                      }
                    >
                      🧠 Learning engine is
                      processing historical
                      data...
                    </div>
                  )}

                <div
                  style={
                    styles.tickInfo
                  }
                >
                  Live ticks:{' '}
                  {count}/
                  {REQUIRED_TICKS}
                </div>

              </div>
            );
          }
        )}
      </div>
    </div>
  );
}

/*
 * ==========================================
 * STYLES
 * ==========================================
 */
const styles = {
  page: {
    minHeight: '100vh',

    background:
      'linear-gradient(135deg, #05070d, #101722)',

    color: '#ffffff',

    padding:
      '40px 20px 60px',

    boxSizing: 'border-box'
  },

  header: {
    textAlign: 'center',

    marginBottom: '20px'
  },

  title: {
    fontSize:
      'clamp(32px, 8vw, 48px)',

    fontWeight: '800',

    margin: 0
  },

  subtitle: {
    color: '#9da7b8',

    fontSize: '17px',

    marginTop: '10px'
  },

  learningBanner: {
    maxWidth: '1000px',

    margin:
      '0 auto 35px',

    padding: '14px 18px',

    borderRadius: '12px',

    background:
      'rgba(77,163,255,0.08)',

    border:
      '1px solid rgba(77,163,255,0.2)',

    color: '#a9cfff',

    textAlign: 'center',

    fontSize: '14px'
  },

  notificationRow: {
    marginTop: '10px',
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center'
  },

  notificationButton: {
    border: '1px solid rgba(143,193,255,0.45)',
    background: 'rgba(77,163,255,0.12)',
    color: '#a9cfff',
    borderRadius: '8px',
    padding: '8px 12px',
    cursor: 'pointer',
    fontWeight: '700',
    fontSize: '12px'
  },

  notificationEnabled: {
    color: '#70e090',
    fontSize: '12px',
    fontWeight: '700'
  },

  notificationUnavailable: {
    color: '#8f98a8',
    fontSize: '12px'
  },

  prngPanel: {
    maxWidth: '1000px', margin: '0 auto 28px', padding: '20px', borderRadius: '16px',
    background: 'rgba(24, 20, 12, 0.88)', border: '1px solid rgba(212, 175, 55, 0.42)',
    boxSizing: 'border-box'
  },
  prngHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', flexWrap: 'wrap' },
  prngTitle: { color: '#e7c66a', fontSize: '16px', fontWeight: '800', letterSpacing: '1px' },
  prngSubtitle: { color: '#a9a08a', fontSize: '12px', marginTop: '5px' },
  prngButton: { background: '#d4af37', color: '#17130a', border: 0, borderRadius: '8px', padding: '10px 14px', fontWeight: '800', cursor: 'pointer' },
  prngResults: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px', marginTop: '16px' },
  prngSymbol: { background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '10px', padding: '12px' },
  prngSymbolHeader: { display: 'flex', justifyContent: 'space-between', gap: '8px', color: '#e7c66a', fontSize: '12px' },
  prngCandidate: { marginTop: '10px', paddingTop: '9px', borderTop: '1px solid rgba(255,255,255,0.08)', color: '#f4e7bd', fontSize: '12px', lineHeight: '1.5' },
  prngEvidence: { color: '#a9a08a', fontSize: '11px', marginTop: '4px' },
  prngEmpty: { color: '#a9a08a', fontSize: '12px', marginTop: '12px' },
  prngDisclaimer: { color: '#8e8777', fontSize: '11px', lineHeight: '1.5', marginTop: '14px' },

  grid: {
    maxWidth: '1000px',

    margin: '0 auto',

    display: 'grid',

    gridTemplateColumns:
      'repeat(auto-fit, minmax(280px, 1fr))',

    gap: '24px'
  },

  card: {
    background:
      'rgba(35, 38, 45, 0.9)',

    border:
      '1px solid rgba(255,255,255,0.18)',

    borderRadius: '22px',

    padding: '26px',

    minHeight: '300px',

    boxShadow:
      '0 10px 35px rgba(0,0,0,0.3)',

    boxSizing: 'border-box'
  },

  cardHeader: {
    display: 'flex',

    justifyContent:
      'space-between',

    alignItems: 'center',

    gap: '15px',

    marginBottom: '25px'
  },

  name: {
    color: '#8fc1ff',

    fontSize: '24px',

    margin: 0
  },

  symbol: {
    color: '#687386',

    fontSize: '12px',

    marginTop: '4px',

    fontWeight: '600'
  },

  status: {
    display: 'flex',

    alignItems: 'center',

    gap: '7px',

    fontSize: '12px',

    fontWeight: '800',

    letterSpacing: '0.5px',

    whiteSpace: 'nowrap'
  },

  live: {
    color: '#70e090'
  },

  connecting: {
    color: '#ffd166'
  },

  statusDot: {
    width: '8px',

    height: '8px',

    borderRadius: '50%',

    background:
      'currentColor',

    display: 'inline-block'
  },

  collecting: {
    color: '#c1c7d0',

    fontSize: '18px'
  },

  progressText: {
    marginTop: '10px',

    color: '#ffffff',

    fontWeight: '700'
  },

  progressBackground: {
    height: '8px',

    width: '100%',

    background:
      'rgba(255,255,255,0.12)',

    borderRadius: '20px',

    overflow: 'hidden',

    marginTop: '12px'
  },

  progressBar: {
    height: '100%',

    background:
      'linear-gradient(90deg, #4da3ff, #70e090)',

    borderRadius: '20px',

    transition:
      'width 0.25s ease'
  },

  waiting: {
    color: '#8f98a8',

    fontSize: '13px',

    marginTop: '12px',

    lineHeight: '1.5'
  },

  predictionBox: {
    marginTop: '10px',

    padding: '20px',

    borderRadius: '16px',

    background:
      'rgba(0,0,0,0.25)',

    border:
      '1px solid rgba(255,255,255,0.08)'
  },

  predictionHeader: {
    display: 'flex',

    justifyContent:
      'space-between',

    alignItems: 'center',

    gap: '10px',

    marginBottom: '15px'
  },

  predictionTitle: {
    fontSize: '19px',

    fontWeight: '700'
  },

  signal: {
    padding:
      '7px 11px',

    borderRadius: '8px',

    fontSize: '11px',

    fontWeight: '900',

    letterSpacing: '0.5px'
  },

  entry: {
    background:
      'rgba(60,200,100,0.15)',

    color: '#70e090',

    border:
      '1px solid rgba(60,200,100,0.3)'
  },

  wait: {
    background:
      'rgba(255,209,102,0.12)',

    color: '#ffd166',

    border:
      '1px solid rgba(255,209,102,0.25)'
  },

  noEntry: {
    background:
      'rgba(255,100,100,0.12)',

    color: '#ff8d8d',

    border:
      '1px solid rgba(255,100,100,0.25)'
  },

  mainPrediction: {
    textAlign: 'center',

    padding:
      '10px 0 20px'
  },

  digitLabel: {
    color: '#7f8999',

    fontSize: '11px',

    fontWeight: '800',

    letterSpacing: '1px'
  },

  predictedDigit: {
    fontSize: '64px',

    lineHeight: '1',

    fontWeight: '900',

    marginTop: '8px',

    color: '#ffffff'
  },

  row: {
    display: 'flex',

    justifyContent:
      'space-between',

    alignItems: 'center',

    gap: '15px',

    padding: '9px 0',

    borderBottom:
      '1px solid rgba(255,255,255,0.08)',

    fontSize: '13px',

    color: '#aeb6c4'
  },

  strategy: {
    color: '#8fc1ff',

    fontSize: '11px',

    textAlign: 'right'
  },

  patternAnalysis: {
    marginTop: '14px', padding: '12px', borderRadius: '10px',
    background: 'rgba(77,163,255,0.06)', border: '1px solid rgba(143,193,255,0.18)'
  },
  patternAnalysisTitle: {
    color: '#8fc1ff', fontSize: '10px', fontWeight: '900', letterSpacing: '0.8px', marginBottom: '6px'
  },
  patternAnalysisRow: {
    display: 'flex', justifyContent: 'space-between', gap: '10px', padding: '6px 0',
    borderBottom: '1px solid rgba(255,255,255,0.06)', color: '#aeb6c4', fontSize: '11px'
  },

  timePatternAlert: {
    marginBottom: '16px',
    padding: '14px',
    borderRadius: '12px',
    background: 'rgba(255, 193, 7, 0.12)',
    border: '1px solid rgba(255, 193, 7, 0.45)',
    textAlign: 'center'
  },

  timePatternAlertTitle: {
    color: '#ffd166',
    fontSize: '11px',
    fontWeight: '900',
    letterSpacing: '1px'
  },

  timePatternAlertDigit: {
    color: '#ffffff',
    fontSize: '30px',
    fontWeight: '900',
    marginTop: '5px'
  },

  timePatternAlertDetails: {
    color: '#ffd166',
    fontSize: '12px',
    marginTop: '4px'
  },

  timePatternAlertEvidence: {
    color: '#aeb6c4',
    fontSize: '11px',
    marginTop: '5px'
  },

  resultBox: {
    marginTop: '16px',

    padding: '12px',

    borderRadius: '10px',

    textAlign: 'center'
  },

  win: {
    background:
      'rgba(60,200,100,0.12)',

    border:
      '1px solid rgba(60,200,100,0.3)',

    color: '#70e090'
  },

  loss: {
    background:
      'rgba(255,100,100,0.12)',

    border:
      '1px solid rgba(255,100,100,0.3)',

    color: '#ff8d8d'
  },

  resultTitle: {
    fontSize: '16px',

    fontWeight: '900'
  },

  resultDetails: {
    fontSize: '12px',

    marginTop: '5px'
  },

  waitingPrediction: {
    padding: '25px 10px',

    textAlign: 'center',

    color: '#8f98a8',

    fontSize: '14px'
  },

  learningStatus: {
    marginTop: '15px',

    padding: '12px',

    borderRadius: '10px',

    background:
      'rgba(77,163,255,0.08)',

    color: '#8fc1ff',

    fontSize: '13px',

    textAlign: 'center'
  },

  error: {
    color: '#ff8d8d',

    fontSize: '14px',

    marginTop: '10px',

    marginBottom: '10px'
  },

  tickInfo: {
    marginTop: '18px',

    color: '#7f8999',

    fontSize: '13px',

    textAlign: 'right'
  }
};
