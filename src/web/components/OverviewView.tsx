import { useState } from 'react';
import { ShieldAlert, ShieldCheck, Sparkles } from 'lucide-react';
import { BASE_SEPOLIA_CHAIN_ID, BASE_SEPOLIA_RPC_URL } from '../../core/constants';
import type { HealthResponse, PolicyEvaluateResponse, QuotesResponse, WorkspaceView } from '../types';

interface OverviewViewProps {
  health: HealthResponse | null;
  quotesData: QuotesResponse | null;
  policyResult: PolicyEvaluateResponse | null;
  busy: boolean;
  errorMsg: string | null;
  onRunAiPolicyScreen: () => void;
  onNavigate: (view: WorkspaceView) => void;
}

export function OverviewView({
  health,
  quotesData,
  policyResult,
  busy,
  errorMsg,
  onRunAiPolicyScreen,
  onNavigate,
}: OverviewViewProps) {
  const [chartView, setChartView] = useState<'chart' | 'ledger'>('chart');
  const activeEval = policyResult?.evaluation ?? quotesData?.evaluation ?? null;
  const sleeves = activeEval?.sleeves ?? [];
  const maxWeightBps = sleeves.reduce(
    (acc, s) => Math.max(acc, s.targetWeightBps, s.actualWeightBps),
    3500,
  );

  return (
    <>
      <div className="editorial-lead">
        <p className="editorial-thesis">
          Policy-bounded agentic stock rebalancing on Base.{' '}
          <span className="editorial-thesis-muted">
            Live market quotes constrained by on-chain drift bands, drawdown breakers, and HTTP 451 non-US geo-compliance.
          </span>
        </p>
        <span className="editorial-tag">[POLICY v1.0 · BASE SEPOLIA {BASE_SEPOLIA_CHAIN_ID}]</span>
      </div>

      {errorMsg ? (
        <div className="alert-box" role="alert">
          {errorMsg}
        </div>
      ) : null}

      <section className="kpi-strip" aria-label="Live Base Sepolia and equity basket telemetry">
        <div className="kpi-cell">
          <span className="kpi-label">Live Basket NAV</span>
          <span className="kpi-value mono num">
            {activeEval ? `$${activeEval.totalNavUsd.toLocaleString()}` : 'Loading…'}
          </span>
          <span className="kpi-meta mono num">
            {activeEval
              ? `${activeEval.weightedDayChangePct >= 0 ? '+' : ''}${activeEval.weightedDayChangePct}% 24h weighted`
              : 'Live Yahoo Finance v8'}
          </span>
        </div>

        <div className="kpi-cell">
          <span className="kpi-label">Max Policy Drift</span>
          <span className="kpi-value mono num">
            {activeEval ? `${activeEval.maxAbsDriftBps} bps` : '—'}
          </span>
          <span className="kpi-meta mono num">
            {activeEval ? `Turnover cap: ${activeEval.appliedTurnoverBps} bps` : 'Threshold: 250 bps'}
          </span>
        </div>

        <div className="kpi-cell">
          <span className="kpi-label">Base Sepolia Block</span>
          <span className="kpi-value mono num">
            {health ? `#${health.blockNumber.toLocaleString()}` : '—'}
          </span>
          <span className="kpi-meta mono num">
            {health ? `${health.gasPriceGwei} Gwei · Chain ${health.chainIdDecimal}` : BASE_SEPOLIA_RPC_URL}
          </span>
        </div>

        <div className="kpi-cell">
          <span className="kpi-label">Geo &amp; Vault Posture</span>
          <span className="kpi-value" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {health?.usTradingBlocked ? (
              <ShieldAlert size={19} aria-hidden="true" />
            ) : (
              <ShieldCheck size={19} aria-hidden="true" />
            )}
            <span>{health?.usTradingBlocked ? 'US Blocked (451)' : 'Non-US Cleared'}</span>
          </span>
          <span className="kpi-meta mono">
            {health ? `Edge region: ${health.geoCountry}` : 'CF-IPCountry enforced'}
          </span>
        </div>
      </section>

      <div className="overview-split">
        <section className="card" aria-labelledby="ai-policy-heading">
          <div className="card-header">
            <div>
              <h2 id="ai-policy-heading" className="card-title">
                Null AI Agentic Risk &amp; Policy Brief
              </h2>
              <p className="card-subtitle">
                Audits live equity drift, daily turnover cap, and non-US attestation via Null AI Gateway
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={onRunAiPolicyScreen}
              disabled={busy}
            >
              <Sparkles size={15} aria-hidden="true" />
              <span>{busy ? 'Evaluating…' : 'Run AI Policy Screen'}</span>
            </button>
          </div>

          {policyResult?.aiSummary ? (
            <div className="subcard">
              <div className="card-header">
                <span
                  className={
                    activeEval?.circuitBreakerTriggered
                      ? 'badge badge-danger'
                      : 'badge badge-verified'
                  }
                >
                  {activeEval?.status ?? 'EVALUATED'}
                </span>
                <span className="mono" style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                  {policyResult.aiSummary.provider} · {policyResult.aiSummary.model}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--text-primary)' }}>
                {policyResult.aiSummary.brief}
              </p>
              <div className="kv-list" style={{ marginBlockStart: '4px' }}>
                <div className="kv-row">
                  <span className="kv-key">Proposal ID</span>
                  <span className="kv-val mono">{activeEval?.proposalId}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Quote Feed Digest</span>
                  <span className="kv-val mono">{activeEval?.quoteDigest}</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="info-box">
              Click <strong>Run AI Policy Screen</strong> to evaluate the live tokenized equity basket
              against <code>AgenticEquityPolicyVault.sol</code> bounds through Null AI Gateway.
            </div>
          )}
        </section>

        <section className="card" aria-labelledby="base-coords-heading">
          <div className="card-header">
            <div>
              <h2 id="base-coords-heading" className="card-title">
                Vault Coordinates &amp; Compliance
              </h2>
              <p className="card-subtitle">
                Stocks Maxxing Rules Sec. 5 (Base Testnet parity) &amp; FAQ non-US gate
              </p>
            </div>
            <span className="badge badge-cobalt">CHAIN 84532</span>
          </div>

          <div className="kv-list">
            <div className="kv-row">
              <span className="kv-key">Base Sepolia RPC</span>
              <span className="kv-val mono">{BASE_SEPOLIA_RPC_URL}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Max Single Equity Weight</span>
              <span className="kv-val mono num">3,500 bps (35.0%)</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Drawdown Circuit Breaker</span>
              <span className="kv-val mono num">500 bps (-5.0% daily)</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">US Geo-Blocking Middleware</span>
              <span className="kv-val mono">request.cf.country === US -&gt; HTTP 451</span>
            </div>
          </div>
        </section>
      </div>

      <section className="card" aria-labelledby="drift-heading">
        <div className="card-header">
          <div>
            <h2 id="drift-heading" className="card-title">
              Tokenized Equity Allocation vs Target Weights
            </h2>
            <p className="card-subtitle">
              Live market quote valuation compared against AgenticEquityPolicyVault target basis points
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div className="seg-group" role="group" aria-label="Drift visualization toggle">
              <button
                type="button"
                className="seg-btn"
                aria-pressed={chartView === 'chart'}
                onClick={() => setChartView('chart')}
              >
                Drift Chart
              </button>
              <button
                type="button"
                className="seg-btn"
                aria-pressed={chartView === 'ledger'}
                onClick={() => setChartView('ledger')}
              >
                Policy Ledger
              </button>
            </div>
            <button
              type="button"
              className="btn btn-compact"
              onClick={() => onNavigate('rebalance')}
            >
              Open Rebalance Desk
            </button>
          </div>
        </div>

        {chartView === 'chart' ? (
          <svg
            className="chart-svg"
            viewBox="0 0 760 176"
            role="img"
            aria-label="Target versus actual basis-point allocation chart for NVDAx, AAPLx, MSFTx, GOOGLx, and SPYx"
          >
            <title>Target vs Actual Weight Allocation (bps)</title>
            <line x1="56" y1="18" x2="56" y2="144" stroke="var(--border-subtle)" strokeWidth="1" />
            <line x1="56" y1="144" x2="736" y2="144" stroke="var(--border-subtle)" strokeWidth="1" />
            <text x="10" y="148" fill="var(--text-muted)" fontSize="11">
              0%
            </text>
            <text x="10" y="84" fill="var(--text-muted)" fontSize="11">
              17.5%
            </text>
            <text x="10" y="24" fill="var(--text-muted)" fontSize="11">
              35%
            </text>
            {sleeves.map((s, idx) => {
              const x0 = 92 + idx * 128;
              const maxH = 112;
              const targetH = Math.max(4, (s.targetWeightBps / maxWeightBps) * maxH);
              const actualH = Math.max(4, (s.actualWeightBps / maxWeightBps) * maxH);
              return (
                <g key={s.ticker}>
                  <rect
                    x={x0}
                    y={144 - targetH}
                    width="24"
                    height={targetH}
                    rx="2"
                    fill="var(--border-strong)"
                  />
                  <rect
                    x={x0 + 30}
                    y={144 - actualH}
                    width="24"
                    height={actualH}
                    rx="2"
                    fill={
                      Math.abs(s.driftBps) >= 250
                        ? 'var(--accent-primary)'
                        : 'var(--status-verified-fg)'
                    }
                  />
                  <text
                    x={x0 + 27}
                    y="164"
                    textAnchor="middle"
                    fill="var(--text-secondary)"
                    fontSize="11.5"
                  >
                    {s.wrappedSymbol} ({s.driftBps >= 0 ? `+${s.driftBps}` : s.driftBps})
                  </text>
                </g>
              );
            })}
            <rect x="480" y="12" width="10" height="10" rx="2" fill="var(--border-strong)" />
            <text x="496" y="21" fill="var(--text-secondary)" fontSize="11">
              Target bps
            </text>
            <rect x="578" y="12" width="10" height="10" rx="2" fill="var(--accent-primary)" />
            <text x="594" y="21" fill="var(--text-secondary)" fontSize="11">
              Actual (Drift &gt;=250 bps)
            </text>
          </svg>
        ) : (
          <table className="ledger-table" aria-label="Equity policy drift ledger">
            <thead>
              <tr>
                <th>Asset</th>
                <th className="num">Live Price</th>
                <th className="num">Target</th>
                <th className="num">Actual</th>
                <th className="num">Drift</th>
                <th className="num">Order</th>
              </tr>
            </thead>
            <tbody>
              {sleeves.map((s) => (
                <tr key={s.ticker}>
                  <td className="mono">{s.wrappedSymbol}</td>
                  <td className="num mono">${s.priceUsd.toFixed(2)}</td>
                  <td className="num mono">{(s.targetWeightBps / 100).toFixed(1)}%</td>
                  <td className="num mono">{(s.actualWeightBps / 100).toFixed(1)}%</td>
                  <td className="num mono">{s.driftBps >= 0 ? `+${s.driftBps}` : s.driftBps} bps</td>
                  <td className="num mono">
                    {s.action} (${s.cappedTradeNotionalUsd.toLocaleString()})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div className="grid-three" style={{ marginBlockStart: '4px' }}>
          <div className="pipeline-step">
            <span className="pipeline-num">01 · Market Telemetry</span>
            <h3 className="pipeline-title">Verified Live Equity Feed</h3>
            <p className="pipeline-desc">
              Streams real stock quotes via allowlisted edge fetch with fail-closed 502 guardrails.
            </p>
          </div>
          <div className="pipeline-step">
            <span className="pipeline-num">02 · Policy Envelope</span>
            <h3 className="pipeline-title">Bounded Agent Execution</h3>
            <p className="pipeline-desc">
              Constrains drift triggers, daily turnover cap, and -5.0% drawdown pause on-chain.
            </p>
          </div>
          <div className="pipeline-step">
            <span className="pipeline-num">03 · Jurisdiction Gate</span>
            <h3 className="pipeline-title">HTTP 451 Non-US Check</h3>
            <p className="pipeline-desc">
              Blocks US execution automatically at edge and requires non-US attestation digest.
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
