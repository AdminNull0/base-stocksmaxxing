import type { EquityQuote, PolicyEvaluationResult } from '../core/policyEngine';

export type WorkspaceView = 'overview' | 'rebalance' | 'inspector' | 'contract';

export interface HealthResponse {
  status: 'ok' | 'error';
  chainId: string;
  chainIdDecimal: number;
  blockNumber: number;
  blockHex: string;
  gasPriceWei: string;
  gasPriceGwei: string;
  rpcLatencyMs: number;
  aiGatewayConfigured: boolean;
  geoCountry: string;
  usTradingBlocked: boolean;
  explorerUrl: string;
}

export interface QuotesResponse {
  ok: boolean;
  fetchedAtIso: string;
  geoCountry: string;
  quotes: EquityQuote[];
  evaluation: PolicyEvaluationResult;
}

export interface PolicyEvaluateResponse {
  ok: boolean;
  fetchedAtIso: string;
  geoCountry: string;
  evaluation: PolicyEvaluationResult;
  aiSummary: {
    brief: string;
    model: string;
    provider: string;
  } | null;
}
