# EquiGuard Base

> **Stocks Maxxing Season on Base — Track: Agentic Stock Finance**  
> Policy-bounded autonomous tokenized-equity rebalance vault and non-US compliance terminal on **Base Sepolia (`84532`)**.

## Live Links
- **Live Terminal:** `https://equiguard.admin-null0.workers.dev`
- **GitHub Repository:** `https://github.com/AdminNull0/base-stocksmaxxing`

## What It Solves
Autonomous trading agents interacting with tokenized equities (`NVDAx`, `AAPLx`, `MSFTx`, `GOOGLx`, `SPYx`) can over-concentrate single names, churn capital above risk budgets, or fail jurisdiction compliance if left unbounded. **EquiGuard Base** separates *AI policy reasoning* from *deterministic on-chain risk invariants*:

1. **Verified Live Equity Telemetry (`GET /api/quotes`):** Fetches live market quotes via allowlisted edge upstream (`query1.finance.yahoo.com`), computes basis-point portfolio weights and drift against policy targets, and fails closed (`HTTP 502`) on upstream failure.
2. **On-Chain Policy Vault (`contracts/AgenticEquityPolicyVault.sol`):** Compiled Solidity `^0.8.24` vault enforcing `maxSingleWeightBps` (`3500`), `driftThresholdBps` (`250`), `dailyTurnoverCapBps` (`1800`), `drawdownPauseBps` (`500` -> circuit breaker), and `nonUsOnly` attestation.
3. **Edge Jurisdiction Gate (`HTTP 451`):** Cloudflare Worker middleware rejects `request.cf?.country === 'US'` or missing non-US jurisdiction confirmation on `/api/policy/evaluate` cleanly per the official Stocks Maxxing Season FAQ rules.
4. **Fail-Closed Null AI Policy Brief (`NULL_AI_GATEWAY` Service Binding):** Audits proposed rebalance trades and explains active drift/circuit-breaker bounds without ever holding direct model provider keys.

## Local Setup & Verification
```bash
npm install
npm run compile:contract
npm test
npm run build
```

Configure `.dev.vars` or Cloudflare Worker secrets (never commit `.env`):
```ini
GATEWAY_TOKEN=<your_null_ai_gateway_token>
```

## Deploy to Cloudflare Workers
```bash
npm run build
npx wrangler deploy
```

## License
[MIT](./LICENSE)
