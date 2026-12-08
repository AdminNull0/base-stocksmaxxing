import { keccak256, encodePacked } from 'viem';
import type { EquitySleevePolicy } from './constants';

export interface EquityQuote {
  ticker: EquitySleevePolicy['ticker'];
  wrappedSymbol: string;
  priceUsd: number;
  previousCloseUsd: number;
  dayChangePct: number;
  currency: string;
  exchangeName: string;
  marketTimeIso: string;
}

export interface PolicyPolicyParams {
  driftThresholdBps: number;
  dailyTurnoverCapBps: number;
  drawdownPauseBps: number;
  maxSingleWeightBps: number;
}

export interface SleeveEvaluation {
  ticker: EquitySleevePolicy['ticker'];
  wrappedSymbol: string;
  priceUsd: number;
  dayChangePct: number;
  currentShares: number;
  positionValueUsd: number;
  targetWeightBps: number;
  actualWeightBps: number;
  driftBps: number;
  action: 'BUY' | 'TRIM' | 'HOLD';
  tradeNotionalUsd: number;
  cappedTradeNotionalUsd: number;
}

export interface PolicyEvaluationResult {
  totalNavUsd: number;
  weightedDayChangePct: number;
  maxAbsDriftBps: number;
  rawTurnoverBps: number;
  appliedTurnoverBps: number;
  turnoverCapped: boolean;
  circuitBreakerTriggered: boolean;
  status: 'CIRCUIT_BREAKER_PAUSED' | 'REBALANCE_REQUIRED' | 'IN_POLICY_BAND';
  quoteDigest: `0x${string}`;
  attestationDigest: `0x${string}`;
  proposalId: `0x${string}`;
  sleeves: SleeveEvaluation[];
}

/**
 * Computes exact basis-point portfolio drift, turnover caps, circuit breaker status,
 * and deterministic keccak256 digests for Base Sepolia vault verification.
 */
export function evaluatePolicyBasket(
  quotes: EquityQuote[],
  holdings: readonly EquitySleevePolicy[],
  bounds: PolicyPolicyParams,
  nonUsJurisdiction: string,
): PolicyEvaluationResult {
  const quoteByTicker = new Map(quotes.map((q) => [q.ticker, q]));

  const valuations = holdings.map((h) => {
    const q = quoteByTicker.get(h.ticker);
    if (!q || !Number.isFinite(q.priceUsd) || q.priceUsd <= 0) {
      throw new Error(`Missing verified live market quote for ${h.ticker}`);
    }
    const positionValueUsd = Number((h.currentShares * q.priceUsd).toFixed(2));
    return { h, q, positionValueUsd };
  });

  const totalNavUsd = valuations.reduce((acc, v) => acc + v.positionValueUsd, 0);
  if (totalNavUsd <= 0) {
    throw new Error('Portfolio net asset value must exceed zero');
  }

  let weightedDayNumerator = 0;
  let maxAbsDriftBps = 0;
  let buyNotionalSumUsd = 0;

  const rawSleeves = valuations.map(({ h, q, positionValueUsd }) => {
    const actualWeightBps = Math.round((positionValueUsd / totalNavUsd) * 10_000);
    const driftBps = actualWeightBps - h.targetWeightBps;
    weightedDayNumerator += positionValueUsd * q.dayChangePct;
    maxAbsDriftBps = Math.max(maxAbsDriftBps, Math.abs(driftBps));

    const targetNotionalUsd = (totalNavUsd * h.targetWeightBps) / 10_000;
    const deltaUsd = Number((targetNotionalUsd - positionValueUsd).toFixed(2));
    const action: 'BUY' | 'TRIM' | 'HOLD' =
      Math.abs(driftBps) < bounds.driftThresholdBps
        ? 'HOLD'
        : deltaUsd > 0
          ? 'BUY'
          : 'TRIM';

    const tradeNotionalUsd = action === 'HOLD' ? 0 : Math.abs(deltaUsd);
    if (deltaUsd > 0 && action !== 'HOLD') {
      buyNotionalSumUsd += tradeNotionalUsd;
    }

    return {
      ticker: h.ticker,
      wrappedSymbol: h.wrappedSymbol,
      priceUsd: Number(q.priceUsd.toFixed(2)),
      dayChangePct: Number(q.dayChangePct.toFixed(2)),
      currentShares: h.currentShares,
      positionValueUsd,
      targetWeightBps: h.targetWeightBps,
      actualWeightBps,
      driftBps,
      action,
      tradeNotionalUsd,
    };
  });

  const weightedDayChangePct = Number((weightedDayNumerator / totalNavUsd).toFixed(2));
  const rawTurnoverBps = Math.round(
    (rawSleeves.reduce((acc, s) => acc + s.tradeNotionalUsd, 0) / 2 / totalNavUsd) * 10_000,
  );
  const turnoverScale =
    rawTurnoverBps > bounds.dailyTurnoverCapBps && rawTurnoverBps > 0
      ? bounds.dailyTurnoverCapBps / rawTurnoverBps
      : 1;
  const turnoverCapped = turnoverScale < 1;
  const appliedTurnoverBps = turnoverCapped ? bounds.dailyTurnoverCapBps : rawTurnoverBps;

  const drawdownBps = weightedDayChangePct < 0 ? Math.round(Math.abs(weightedDayChangePct) * 100) : 0;
  const circuitBreakerTriggered =
    drawdownBps >= bounds.drawdownPauseBps ||
    rawSleeves.some((s) => s.actualWeightBps > bounds.maxSingleWeightBps * 1.35);

  const sleeves: SleeveEvaluation[] = rawSleeves.map((s) => ({
    ...s,
    cappedTradeNotionalUsd: circuitBreakerTriggered
      ? 0
      : Number((s.tradeNotionalUsd * turnoverScale).toFixed(2)),
  }));

  const status: PolicyEvaluationResult['status'] = circuitBreakerTriggered
    ? 'CIRCUIT_BREAKER_PAUSED'
    : maxAbsDriftBps >= bounds.driftThresholdBps && buyNotionalSumUsd >= 0
      ? 'REBALANCE_REQUIRED'
      : 'IN_POLICY_BAND';

  const priceKey = quotes
    .map((q) => `${q.ticker}:${Math.round(q.priceUsd * 100)}`)
    .sort()
    .join('|');

  const quoteDigest = keccak256(encodePacked(['string'], [priceKey]));
  const attestationDigest = keccak256(
    encodePacked(['string', 'string'], ['NON_US_VERIFIED', nonUsJurisdiction.toUpperCase()]),
  );
  const proposalId = keccak256(
    encodePacked(['bytes32', 'bytes32', 'uint16'], [quoteDigest, attestationDigest, maxAbsDriftBps]),
  );

  return {
    totalNavUsd: Number(totalNavUsd.toFixed(2)),
    weightedDayChangePct,
    maxAbsDriftBps,
    rawTurnoverBps,
    appliedTurnoverBps,
    turnoverCapped,
    circuitBreakerTriggered,
    status,
    quoteDigest,
    attestationDigest,
    proposalId,
    sleeves,
  };
}
