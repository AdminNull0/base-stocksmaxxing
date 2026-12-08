import { describe, expect, it } from 'vitest';
import { createPublicClient, http } from 'viem';
import { baseSepolia } from 'viem/chains';
import {
  BASE_SEPOLIA_CHAIN_ID,
  BASE_SEPOLIA_RPC_URL,
  DEFAULT_POLICY_BASKET,
  DEFAULT_VAULT_BOUNDS,
} from '../src/core/constants';
import { evaluatePolicyBasket, type EquityQuote } from '../src/core/policyEngine';
import worker, { fetchLiveEquityQuotes } from '../worker/index';

describe('EquiGuard Base — Policy Engine & Compliance', () => {
  it('detects basis-point drift and enforces daily turnover cap', () => {
    const quotes: EquityQuote[] = [
      { ticker: 'NVDA', wrappedSymbol: 'NVDAx', priceUsd: 240, previousCloseUsd: 220, dayChangePct: 9.09, currency: 'USD', exchangeName: 'NMS', marketTimeIso: '2026-12-08T00:00:00.000Z' },
      { ticker: 'AAPL', wrappedSymbol: 'AAPLx', priceUsd: 220, previousCloseUsd: 220, dayChangePct: 0, currency: 'USD', exchangeName: 'NMS', marketTimeIso: '2026-12-08T00:00:00.000Z' },
      { ticker: 'MSFT', wrappedSymbol: 'MSFTx', priceUsd: 400, previousCloseUsd: 400, dayChangePct: 0, currency: 'USD', exchangeName: 'NMS', marketTimeIso: '2026-12-08T00:00:00.000Z' },
      { ticker: 'GOOGL', wrappedSymbol: 'GOOGLx', priceUsd: 160, previousCloseUsd: 160, dayChangePct: 0, currency: 'USD', exchangeName: 'NMS', marketTimeIso: '2026-12-08T00:00:00.000Z' },
      { ticker: 'SPY', wrappedSymbol: 'SPYx', priceUsd: 500, previousCloseUsd: 500, dayChangePct: 0, currency: 'USD', exchangeName: 'PCX', marketTimeIso: '2026-12-08T00:00:00.000Z' },
    ];

    const res = evaluatePolicyBasket(quotes, DEFAULT_POLICY_BASKET, DEFAULT_VAULT_BOUNDS, 'MX');
    expect(res.totalNavUsd).toBeGreaterThan(10000);
    expect(res.maxAbsDriftBps).toBeGreaterThanOrEqual(250);
    expect(res.status).toBe('REBALANCE_REQUIRED');
    expect(res.appliedTurnoverBps).toBeLessThanOrEqual(DEFAULT_VAULT_BOUNDS.dailyTurnoverCapBps);
    expect(res.proposalId).toMatch(/^0x[a-f0-9]{64}$/);
  });

  it('triggers drawdown circuit breaker and zeroes rebalance orders on severe drawdown', () => {
    const quotes: EquityQuote[] = [
      { ticker: 'NVDA', wrappedSymbol: 'NVDAx', priceUsd: 120, previousCloseUsd: 135, dayChangePct: -6.5, currency: 'USD', exchangeName: 'NMS', marketTimeIso: '2026-12-08T00:00:00.000Z' },
      { ticker: 'AAPL', wrappedSymbol: 'AAPLx', priceUsd: 210, previousCloseUsd: 225, dayChangePct: -6.2, currency: 'USD', exchangeName: 'NMS', marketTimeIso: '2026-12-08T00:00:00.000Z' },
      { ticker: 'MSFT', wrappedSymbol: 'MSFTx', priceUsd: 390, previousCloseUsd: 420, dayChangePct: -5.8, currency: 'USD', exchangeName: 'NMS', marketTimeIso: '2026-12-08T00:00:00.000Z' },
      { ticker: 'GOOGL', wrappedSymbol: 'GOOGLx', priceUsd: 150, previousCloseUsd: 162, dayChangePct: -5.5, currency: 'USD', exchangeName: 'NMS', marketTimeIso: '2026-12-08T00:00:00.000Z' },
      { ticker: 'SPY', wrappedSymbol: 'SPYx', priceUsd: 470, previousCloseUsd: 500, dayChangePct: -6.0, currency: 'USD', exchangeName: 'PCX', marketTimeIso: '2026-12-08T00:00:00.000Z' },
    ];

    const res = evaluatePolicyBasket(quotes, DEFAULT_POLICY_BASKET, DEFAULT_VAULT_BOUNDS, 'MX');
    expect(res.circuitBreakerTriggered).toBe(true);
    expect(res.status).toBe('CIRCUIT_BREAKER_PAUSED');
    expect(res.sleeves.every((s) => s.cappedTradeNotionalUsd === 0)).toBe(true);
  });

  it('rejects US jurisdiction (cf.country === US) with HTTP 451 fail-closed', async () => {
    const req = new Request('https://equiguard.admin-null0.workers.dev/api/policy/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        driftThresholdBps: 250,
        dailyTurnoverCapBps: 1800,
        drawdownPauseBps: 500,
        nonUsConfirmed: true,
      }),
    });
    // Attach simulated Cloudflare cf edge metadata strictly in test harness
    Object.defineProperty(req, 'cf', { value: { country: 'US' } });
    const resp = await worker.fetch(req, { ASSETS: { fetch: async () => new Response('ok') } as unknown as Fetcher });
    expect(resp.status).toBe(451);
  });
});

describe('Live Base Sepolia (84532) & Market Quote Integration', () => {
  it('fetches live chainId 84532 and blockNumber from sepolia.base.org', async () => {
    const client = createPublicClient({ chain: baseSepolia, transport: http(BASE_SEPOLIA_RPC_URL) });
    const [chainId, blockNumber] = await Promise.all([client.getChainId(), client.getBlockNumber()]);
    expect(chainId).toBe(BASE_SEPOLIA_CHAIN_ID);
    expect(blockNumber).toBeGreaterThan(10_000_000n);
  });

  it('fetches real live equity prices for all 5 basket tickers', async () => {
    const { quotes } = await fetchLiveEquityQuotes();
    expect(quotes).toHaveLength(5);
    for (const q of quotes) {
      expect(q.priceUsd).toBeGreaterThan(10);
    }
  });
});
