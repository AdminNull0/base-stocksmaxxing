import { useEffect, useState } from 'react';
import {
  Activity,
  Command,
  ExternalLink,
  FileCode2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react';
import {
  BASE_SEPOLIA_CHAIN_HEX,
  BASE_SEPOLIA_CHAIN_ID,
  BASE_SEPOLIA_EXPLORER_URL,
  BASE_SEPOLIA_RPC_URL,
  DEFAULT_POLICY_BASKET,
} from '../core/constants';
import { OverviewView } from './components/OverviewView';
import type { HealthResponse, PolicyEvaluateResponse, QuotesResponse, WorkspaceView } from './types';

interface EthereumProvider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

const VIEW_LABELS: Record<WorkspaceView, string> = {
  overview: 'Overview',
  rebalance: 'Agentic Rebalance Desk',
  inspector: 'Base Sepolia Inspector',
  contract: 'Policy Contract & Compliance',
};

export function App() {
  const [view, setView] = useState<WorkspaceView>('overview');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [quotesData, setQuotesData] = useState<QuotesResponse | null>(null);
  const [policyResult, setPolicyResult] = useState<PolicyEvaluateResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [driftBps, setDriftBps] = useState(250);
  const [turnoverCapBps, setTurnoverCapBps] = useState(1800);
  const [drawdownPauseBps, setDrawdownPauseBps] = useState(500);
  const [nonUsConfirmed, setNonUsConfirmed] = useState(true);

  const [walletAddr, setWalletAddr] = useState<string | null>(null);
  const [rpcAddress, setRpcAddress] = useState('0x4200000000000000000000000000000000000006');
  const [rpcOutput, setRpcOutput] = useState<string>('Run a live query to inspect Base Sepolia (84532) state.');
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdFilter, setCmdFilter] = useState('');

  async function loadTelemetry() {
    setErrorMsg(null);
    try {
      const [hRes, qRes] = await Promise.all([fetch('/api/health'), fetch('/api/quotes')]);
      const hJson = (await hRes.json()) as HealthResponse;
      const qJson = (await qRes.json()) as QuotesResponse;
      if (!hRes.ok || hJson.status !== 'ok') {
        throw new Error('Base Sepolia health check failed');
      }
      if (!qRes.ok || !qJson.ok) {
        throw new Error('Live equity quote telemetry unavailable');
      }
      setHealth(hJson);
      setQuotesData(qJson);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Telemetry refresh error');
    }
  }

  async function runEvaluate(withAi: boolean) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/policy/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          driftThresholdBps: driftBps,
          dailyTurnoverCapBps: turnoverCapBps,
          drawdownPauseBps,
          nonUsConfirmed,
          holdings: DEFAULT_POLICY_BASKET.map((b) => ({ ...b })),
          runAiBrief: withAi,
        }),
      });
      const json = (await res.json()) as PolicyEvaluateResponse & { error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `Policy evaluation HTTP ${res.status}`);
      }
      setPolicyResult(json);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Policy evaluation failed');
    } finally {
      setBusy(false);
    }
  }

  async function runInspector(action: 'block_and_gas' | 'address_state' | 'tx_receipt') {
    setBusy(true);
    try {
      const res = await fetch('/api/inspector/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          addressOrHash: action === 'block_and_gas' ? undefined : rpcAddress.trim(),
        }),
      });
      const json = await res.json();
      setRpcOutput(JSON.stringify(json, null, 2));
    } catch (err) {
      setRpcOutput(JSON.stringify({ ok: false, error: String(err) }, null, 2));
    } finally {
      setBusy(false);
    }
  }

  async function connectBaseSepolia() {
    const eth = (window as unknown as { ethereum?: EthereumProvider }).ethereum;
    if (!eth) {
      setErrorMsg('No injected EVM wallet detected in this browser.');
      return;
    }
    try {
      await eth.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: BASE_SEPOLIA_CHAIN_HEX,
            chainName: 'Base Sepolia Testnet',
            nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 },
            rpcUrls: [BASE_SEPOLIA_RPC_URL],
            blockExplorerUrls: [BASE_SEPOLIA_EXPLORER_URL],
          },
        ],
      });
      const accts = (await eth.request({ method: 'eth_requestAccounts' })) as string[];
      if (accts?.[0]) setWalletAddr(accts[0]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Wallet connection canceled');
    }
  }

  useEffect(() => {
    void loadTelemetry();
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setCmdOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const cmdActions = [
    { label: 'Go to Overview & Drift Telemetry', k: '1', run: () => setView('overview') },
    { label: 'Go to Agentic Rebalance Desk', k: '2', run: () => setView('rebalance') },
    { label: 'Go to Base Sepolia Inspector', k: '3', run: () => setView('inspector') },
    { label: 'Go to Policy Contract & Compliance', k: '4', run: () => setView('contract') },
    { label: 'Run AI Policy Screen (Null AI Gateway)', k: 'A', run: () => void runEvaluate(true) },
    { label: 'Refresh Base Sepolia & Market Quotes', k: 'R', run: () => void loadTelemetry() },
  ].filter((a) => a.label.toLowerCase().includes(cmdFilter.toLowerCase()));

  const activeEval = policyResult?.evaluation ?? quotesData?.evaluation ?? null;

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Primary navigation">
        <div>
          <div className="brand-lockup">
            <img className="brand-mark" src="/logo.svg" alt="EquiGuard Base logo" />
            <div>
              <div className="brand-title">EquiGuard Base</div>
              <div className="brand-sub">POLICY VAULT · {BASE_SEPOLIA_CHAIN_ID}</div>
            </div>
          </div>

          <div className="nav-section-label">Agentic Stock Desk</div>
          <nav className="nav-list">
            <button
              type="button"
              className="nav-item"
              aria-current={view === 'overview' ? 'page' : undefined}
              onClick={() => setView('overview')}
            >
              <Activity size={16} aria-hidden="true" />
              <span>Overview</span>
            </button>
            <button
              type="button"
              className="nav-item"
              aria-current={view === 'rebalance' ? 'page' : undefined}
              onClick={() => setView('rebalance')}
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
              <span>Rebalance Desk</span>
            </button>
            <button
              type="button"
              className="nav-item"
              aria-current={view === 'inspector' ? 'page' : undefined}
              onClick={() => setView('inspector')}
            >
              <Search size={16} aria-hidden="true" />
              <span>Base Sepolia Inspector</span>
            </button>
            <button
              type="button"
              className="nav-item"
              aria-current={view === 'contract' ? 'page' : undefined}
              onClick={() => setView('contract')}
            >
              <FileCode2 size={16} aria-hidden="true" />
              <span>Solidity &amp; Compliance</span>
            </button>
          </nav>
        </div>

        <div className="sidebar-footer">
          <div className="status-row">
            <span>
              <span className="status-dot" />
              Base Sepolia
            </span>
            <span className="mono">{health ? `#${health.blockNumber.toLocaleString()}` : '…'}</span>
          </div>
          <div className="status-row">
            <span>Geo Fence</span>
            <span className="mono">{health ? health.geoCountry : 'NON-US'}</span>
          </div>
          <div className="status-row">
            <span>AI Gateway</span>
            <span className="mono">{health?.aiGatewayConfigured ? 'READY' : 'WAIT'}</span>
          </div>
        </div>
      </aside>

      <div className="main-pane">
        <header className="topbar">
          <div className="topbar-title-group">
            <span className="breadcrumb-muted">EquiGuard Base</span>
            <span className="breadcrumb-muted">/</span>
            <span className="breadcrumb-active">{VIEW_LABELS[view]}</span>
            <span className="badge badge-verified">
              {health ? `${health.rpcLatencyMs} ms RPC` : 'Connecting'}
            </span>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="btn btn-compact"
              onClick={() => setCmdOpen(true)}
              aria-label="Open command palette (Ctrl+K)"
            >
              <Command size={14} aria-hidden="true" />
              <span>Commands</span>
              <span className="kbd-hint">Ctrl+K</span>
            </button>
            <button
              type="button"
              className="btn btn-compact"
              onClick={() => void loadTelemetry()}
            >
              <RefreshCw size={14} aria-hidden="true" />
              <span>Refresh Feed</span>
            </button>
            <button type="button" className="btn btn-primary btn-compact" onClick={() => void connectBaseSepolia()}>
              <Wallet size={14} aria-hidden="true" />
              <span>{walletAddr ? `${walletAddr.slice(0, 6)}…${walletAddr.slice(-4)}` : 'Connect Base 84532'}</span>
            </button>
          </div>
        </header>

        <main className="workspace-content">
          {view === 'overview' ? (
            <OverviewView
              health={health}
              quotesData={quotesData}
              policyResult={policyResult}
              busy={busy}
              errorMsg={errorMsg}
              onRunAiPolicyScreen={() => void runEvaluate(true)}
              onNavigate={setView}
            />
          ) : null}

          {view === 'rebalance' ? (
            <section className="card" aria-labelledby="rebalance-heading">
              <div className="card-header">
                <div>
                  <h2 id="rebalance-heading" className="card-title">
                    Agentic Stock Rebalance Policy Simulator
                  </h2>
                  <p className="card-subtitle">
                    Configure deterministic drift, daily turnover cap, and drawdown breaker bounds against live equity prices
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => void runEvaluate(true)}
                >
                  <span>{busy ? 'Evaluating…' : 'Evaluate Policy + AI Brief'}</span>
                </button>
              </div>

              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Drift Trigger Threshold (bps)</span>
                  <input
                    className="input"
                    type="number"
                    value={driftBps}
                    min={50}
                    max={1500}
                    onChange={(e) => setDriftBps(Number(e.target.value) || 250)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Daily Turnover Cap (bps)</span>
                  <input
                    className="input"
                    type="number"
                    value={turnoverCapBps}
                    min={200}
                    max={5000}
                    onChange={(e) => setTurnoverCapBps(Number(e.target.value) || 1800)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Drawdown Circuit Breaker (bps)</span>
                  <input
                    className="input"
                    type="number"
                    value={drawdownPauseBps}
                    min={100}
                    max={2000}
                    onChange={(e) => setDrawdownPauseBps(Number(e.target.value) || 500)}
                  />
                </label>
                <div className="field" style={{ justifyContent: 'flex-end' }}>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={nonUsConfirmed}
                      onChange={(e) => setNonUsConfirmed(e.target.checked)}
                    />
                    <span>Confirm Non-US Jurisdiction (Mandatory Compliance Gate)</span>
                  </label>
                </div>
              </div>

              {errorMsg ? (
                <div className="alert-box" role="alert">
                  {errorMsg}
                </div>
              ) : null}

              {activeEval ? (
                <table className="ledger-table" aria-label="Proposed rebalance orders">
                  <thead>
                    <tr>
                      <th>Tokenized Equity</th>
                      <th className="num">Live Quote</th>
                      <th className="num">Shares</th>
                      <th className="num">Actual vs Target</th>
                      <th className="num">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeEval.sleeves.map((s) => (
                      <tr key={s.ticker}>
                        <td className="mono">{s.wrappedSymbol}</td>
                        <td className="num mono">${s.priceUsd.toFixed(2)}</td>
                        <td className="num mono">{s.currentShares}</td>
                        <td className="num mono">
                          {(s.actualWeightBps / 100).toFixed(1)}% / {(s.targetWeightBps / 100).toFixed(1)}%
                        </td>
                        <td className="num mono">
                          {s.action} (${s.cappedTradeNotionalUsd.toLocaleString()})
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
            </section>
          ) : null}

          {view === 'inspector' ? (
            <section className="card" aria-labelledby="inspector-heading">
              <div className="card-header">
                <div>
                  <h2 id="inspector-heading" className="card-title">
                    Live Base Sepolia (84532) JSON-RPC Inspector
                  </h2>
                  <p className="card-subtitle">
                    Allowlisted upstream RPC verification against sepolia.base.org (WETH predeploy default)
                  </p>
                </div>
                <a
                  className="inline-link"
                  href={BASE_SEPOLIA_EXPLORER_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  <span>BaseScan Sepolia</span>
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              </div>

              <label className="field">
                <span className="field-label">Address (0x40 hex) or Transaction Hash (0x64 hex)</span>
                <input
                  className="input"
                  value={rpcAddress}
                  onChange={(e) => setRpcAddress(e.target.value)}
                />
              </label>

              <div className="topbar-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => void runInspector('address_state')}
                >
                  Inspect Contract / Address
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => void runInspector('block_and_gas')}
                >
                  Query Latest Block &amp; Gas
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => void runInspector('tx_receipt')}
                >
                  Query Tx Receipt
                </button>
              </div>

              <pre className="code-block">{rpcOutput}</pre>
            </section>
          ) : null}

          {view === 'contract' ? (
            <section className="card" aria-labelledby="contract-heading">
              <div className="card-header">
                <div>
                  <h2 id="contract-heading" className="card-title">
                    AgenticEquityPolicyVault.sol &amp; Geo-Compliance Architecture
                  </h2>
                  <p className="card-subtitle">
                    On-chain invariants verified by solc 0.8.39 alongside edge US-exclusion enforcement
                  </p>
                </div>
                <span className="badge badge-verified">Solidity ^0.8.24</span>
              </div>

              <div className="kv-list">
                <div className="kv-row">
                  <span className="kv-key">proposeRebalance(...)</span>
                  <span className="kv-val mono">
                    Requires nonUsConfirmed, !circuitBreakerPaused, drift &gt;= threshold, turnover &lt;= cap
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">triggerCircuitBreaker(bps)</span>
                  <span className="kv-val mono">
                    Pauses all autonomous rebalance execution when daily drawdown exceeds drawdownPauseBps
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Edge Geo Fence (Worker)</span>
                  <span className="kv-val mono">
                    request.cf.country === &apos;US&apos; returns HTTP 451 (Unavailable For Legal Reasons)
                  </span>
                </div>
              </div>
            </section>
          ) : null}
        </main>
      </div>

      {cmdOpen ? (
        <div
          className="cmd-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
        >
          <button
            type="button"
            className="cmd-backdrop-btn"
            aria-label="Close command palette"
            onClick={() => setCmdOpen(false)}
          />
          <div className="cmd-dialog">
            <input
              autoFocus
              className="cmd-input"
              placeholder="Jump to view or run policy action…"
              value={cmdFilter}
              onChange={(e) => setCmdFilter(e.target.value)}
            />
            <div className="cmd-list">
              {cmdActions.map((act) => (
                <button
                  key={act.label}
                  type="button"
                  className="cmd-item"
                  onClick={() => {
                    act.run();
                    setCmdOpen(false);
                  }}
                >
                  <span>{act.label}</span>
                  <span className="kbd-hint">{act.k}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
