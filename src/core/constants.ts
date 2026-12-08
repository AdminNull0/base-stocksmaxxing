export const BASE_SEPOLIA_CHAIN_ID = 84532;
export const BASE_SEPOLIA_CHAIN_HEX = '0x14a34';
export const BASE_SEPOLIA_RPC_URL = 'https://sepolia.base.org';
export const BASE_SEPOLIA_EXPLORER_URL = 'https://sepolia.basescan.org';

export interface EquitySleevePolicy {
  ticker: 'NVDA' | 'AAPL' | 'MSFT' | 'GOOGL' | 'SPY';
  wrappedSymbol: string;
  targetWeightBps: number;
  currentShares: number;
}

export const DEFAULT_POLICY_BASKET: readonly EquitySleevePolicy[] = [
  { ticker: 'NVDA', wrappedSymbol: 'NVDAx', targetWeightBps: 2500, currentShares: 18 },
  { ticker: 'AAPL', wrappedSymbol: 'AAPLx', targetWeightBps: 2000, currentShares: 8 },
  { ticker: 'MSFT', wrappedSymbol: 'MSFTx', targetWeightBps: 2000, currentShares: 5 },
  { ticker: 'GOOGL', wrappedSymbol: 'GOOGLx', targetWeightBps: 1500, currentShares: 9 },
  { ticker: 'SPY', wrappedSymbol: 'SPYx', targetWeightBps: 2000, currentShares: 4 },
] as const;

export const DEFAULT_VAULT_BOUNDS = {
  maxSingleWeightBps: 3500,
  driftThresholdBps: 250,
  dailyTurnoverCapBps: 1800,
  drawdownPauseBps: 500,
  nonUsOnly: true,
} as const;
