import { z } from 'zod';
import {
  BASE_SEPOLIA_CHAIN_ID,
  BASE_SEPOLIA_EXPLORER_URL,
  BASE_SEPOLIA_RPC_URL,
  DEFAULT_POLICY_BASKET,
  DEFAULT_VAULT_BOUNDS,
} from '../src/core/constants';
import { evaluatePolicyBasket, type EquityQuote } from '../src/core/policyEngine';

export interface Env {
  ASSETS: Fetcher;
  NULL_AI_GATEWAY?: Fetcher;
  GATEWAY_TOKEN?: string;
  BASE_CHAIN_ID?: string;
  BASE_RPC_URL?: string;
  BASE_EXPLORER_URL?: string;
  PUBLIC_APP_URL?: string;
}

const MAX_BODY_BYTES = 16_384;
const ALLOWED_UPSTREAM_HOSTS = new Set([
  'sepolia.base.org',
  'query1.finance.yahoo.com',
]);

const SECURE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'",
} as const;

const EvaluatePolicyRequestSchema = z
  .object({
    driftThresholdBps: z.number().int().min(50).max(1500),
    dailyTurnoverCapBps: z.number().int().min(200).max(5000),
    drawdownPauseBps: z.number().int().min(100).max(2000),
    nonUsConfirmed: z.boolean(),
    holdings: z
      .array(
        z
          .object({
            ticker: z.enum(['NVDA', 'AAPL', 'MSFT', 'GOOGL', 'SPY']),
            wrappedSymbol: z.string().min(2).max(12),
            targetWeightBps: z.number().int().min(0).max(5000),
            currentShares: z.number().min(0).max(10_000),
          })
          .strict(),
      )
      .length(5)
      .optional(),
    runAiBrief: z.boolean().optional(),
  })
  .strict();

const RpcInspectorSchema = z
  .object({
    action: z.enum(['block_and_gas', 'address_state', 'tx_receipt']),
    addressOrHash: z
      .string()
      .regex(/^0x[a-fA-F0-9]{40,64}$/)
      .optional(),
  })
  .strict();

function assertAllowedHost(urlStr: string): string {
  const parsed = new URL(urlStr);
  if (parsed.protocol !== 'https:' || !ALLOWED_UPSTREAM_HOSTS.has(parsed.hostname)) {
    throw new Error(`Blocked non-allowlisted outbound host: ${parsed.hostname}`);
  }
  return parsed.toString();
}

function getCorsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin');
  const allowed = env.PUBLIC_APP_URL || 'https://equiguard.admin-null0.workers.dev';
  if (!origin) return {};
  if (origin === allowed || origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      Vary: 'Origin',
    };
  }
  return { Vary: 'Origin' };
}

function jsonResponse(
  body: unknown,
  status: number,
  request: Request,
  env: Env,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURE_HEADERS,
      ...getCorsHeaders(request, env),
    },
  });
}

async function readStrictJson(request: Request): Promise<unknown> {
  const lenHeader = request.headers.get('content-length');
  if (lenHeader && Number(lenHeader) > MAX_BODY_BYTES) {
    throw new Error('PAYLOAD_TOO_LARGE');
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    throw new Error('PAYLOAD_TOO_LARGE');
  }
  return JSON.parse(text);
}

async function callBaseRpc<T>(rpcUrl: string, method: string, params: unknown[]): Promise<T> {
  const safeUrl = assertAllowedHost(rpcUrl);
  const res = await fetch(safeUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (!res.ok) {
    throw new Error(`Base Sepolia RPC HTTP ${res.status}`);
  }
  const payload = (await res.json()) as { result?: T; error?: { message: string } };
  if (payload.error || payload.result === undefined) {
    throw new Error(payload.error?.message || 'Empty RPC result');
  }
  return payload.result;
}

export async function fetchLiveEquityQuotes(): Promise<{
  quotes: EquityQuote[];
  fetchedAtIso: string;
}> {
  const results = await Promise.all(
    DEFAULT_POLICY_BASKET.map(async (sleeve) => {
      const safeUrl = assertAllowedHost(
        `https://query1.finance.yahoo.com/v8/finance/chart/${sleeve.ticker}?interval=1d&range=5d`,
      );
      const res = await fetch(safeUrl, {
        headers: { 'User-Agent': 'EquiGuard-Base-Terminal/1.0' },
      });
      if (!res.ok) {
        throw new Error(`Quote upstream HTTP ${res.status} for ${sleeve.ticker}`);
      }
      const data = (await res.json()) as {
        chart?: {
          result?: Array<{
            meta?: {
              regularMarketPrice?: number;
              chartPreviousClose?: number;
              previousClose?: number;
              currency?: string;
              exchangeName?: string;
              regularMarketTime?: number;
            };
          }>;
        };
      };
      const meta = data.chart?.result?.[0]?.meta;
      if (!meta || typeof meta.regularMarketPrice !== 'number') {
        throw new Error(`Incomplete market quote metadata for ${sleeve.ticker}`);
      }
      const priceUsd = meta.regularMarketPrice;
      const prev = meta.chartPreviousClose ?? meta.previousClose ?? priceUsd;
      const dayChangePct = prev > 0 ? ((priceUsd - prev) / prev) * 100 : 0;

      return {
        ticker: sleeve.ticker,
        wrappedSymbol: sleeve.wrappedSymbol,
        priceUsd: Number(priceUsd.toFixed(2)),
        previousCloseUsd: Number(prev.toFixed(2)),
        dayChangePct: Number(dayChangePct.toFixed(2)),
        currency: meta.currency ?? 'USD',
        exchangeName: meta.exchangeName ?? 'NMS',
        marketTimeIso: meta.regularMarketTime
          ? new Date(meta.regularMarketTime * 1000).toISOString()
          : new Date().toISOString(),
      };
    }),
  );

  return {
    quotes: results,
    fetchedAtIso: new Date().toISOString(),
  };
}

async function generateNullAiPolicyBrief(
  env: Env,
  evaluation: ReturnType<typeof evaluatePolicyBasket>,
  geoCountry: string,
): Promise<{ brief: string; model: string; provider: string }> {
  if (!env.NULL_AI_GATEWAY || !env.GATEWAY_TOKEN) {
    throw new Error('NULL_AI_GATEWAY_UNCONFIGURED');
  }

  const prompt = [
    'You are the EquiGuard Base Agentic Stock Finance risk officer.',
    'Write a crisp 3-sentence plain-text policy review (no JSON, no markdown headings).',
    `Jurisdiction check: CF-IPCountry=${geoCountry} (US trading strictly blocked HTTP 451).`,
    `Status: ${evaluation.status}; NAV=$${evaluation.totalNavUsd}; MaxDrift=${evaluation.maxAbsDriftBps}bps; AppliedTurnover=${evaluation.appliedTurnoverBps}bps (capped=${evaluation.turnoverCapped}); WeightedDay=${evaluation.weightedDayChangePct}%.`,
    'Orders: ' +
      evaluation.sleeves
        .map((s) => `${s.wrappedSymbol}:${s.action}($${s.cappedTradeNotionalUsd})`)
        .join(', '),
  ].join('\n');

  const gwRes = await env.NULL_AI_GATEWAY.fetch('https://null-ai-gateway/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GATEWAY_TOKEN}`,
      'Content-Type': 'application/json',
      'x-null-fallback': 'true',
      'x-null-route': 'triage',
    },
    body: JSON.stringify({
      model: 'triage',
      max_tokens: 180,
      temperature: 0.15,
      messages: [
        { role: 'system', content: 'Concise quantitative risk desk reviewer. Plain text only.' },
        { role: 'user', content: prompt },
      ],
    }),
  });

  if (!gwRes.ok) {
    throw new Error(`Null AI Gateway HTTP ${gwRes.status}`);
  }
  const gwJson = (await gwRes.json()) as {
    model?: string;
    choices?: Array<{ message?: { content?: string } }>;
  };
  const brief = gwJson.choices?.[0]?.message?.content?.trim();
  if (!brief) {
    throw new Error('Null AI Gateway returned empty content');
  }
  return {
    brief,
    model: gwJson.model ?? 'triage',
    provider: 'null-ai-gateway',
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const rpcUrl = env.BASE_RPC_URL || BASE_SEPOLIA_RPC_URL;
    const cfCountry =
      (request as Request & { cf?: { country?: string } }).cf?.country ?? 'GLOBAL';

    if (request.method === 'OPTIONS' && url.pathname.startsWith('/api/')) {
      return new Response(null, {
        status: 204,
        headers: { ...SECURE_HEADERS, ...getCorsHeaders(request, env) },
      });
    }

    if (url.pathname === '/api/health' && request.method === 'GET') {
      try {
        const start = Date.now();
        const [chainHex, blockHex, gasHex] = await Promise.all([
          callBaseRpc<string>(rpcUrl, 'eth_chainId', []),
          callBaseRpc<string>(rpcUrl, 'eth_blockNumber', []),
          callBaseRpc<string>(rpcUrl, 'eth_gasPrice', []),
        ]);
        const chainIdDecimal = Number.parseInt(chainHex, 16);
        const blockNumber = Number.parseInt(blockHex, 16);
        const gasPriceWei = BigInt(gasHex);
        const gasPriceGwei = (Number(gasPriceWei) / 1e9).toFixed(4);

        return jsonResponse(
          {
            status: 'ok',
            chainId: chainHex,
            chainIdDecimal: chainIdDecimal || BASE_SEPOLIA_CHAIN_ID,
            blockNumber,
            blockHex,
            gasPriceWei: gasPriceWei.toString(),
            gasPriceGwei,
            rpcLatencyMs: Date.now() - start,
            aiGatewayConfigured: Boolean(env.NULL_AI_GATEWAY && env.GATEWAY_TOKEN),
            geoCountry: cfCountry,
            usTradingBlocked: cfCountry === 'US',
            explorerUrl: env.BASE_EXPLORER_URL || BASE_SEPOLIA_EXPLORER_URL,
            defaultBounds: DEFAULT_VAULT_BOUNDS,
          },
          200,
          request,
          env,
        );
      } catch (err) {
        return jsonResponse(
          { status: 'error', error: err instanceof Error ? err.message : 'Base RPC check failed' },
          502,
          request,
          env,
        );
      }
    }

    if (url.pathname === '/api/quotes' && request.method === 'GET') {
      try {
        const { quotes, fetchedAtIso } = await fetchLiveEquityQuotes();
        const evaluation = evaluatePolicyBasket(
          quotes,
          DEFAULT_POLICY_BASKET,
          DEFAULT_VAULT_BOUNDS,
          cfCountry,
        );
        return jsonResponse(
          {
            ok: true,
            fetchedAtIso,
            geoCountry: cfCountry,
            quotes,
            evaluation,
          },
          200,
          request,
          env,
        );
      } catch (err) {
        return jsonResponse(
          { ok: false, error: err instanceof Error ? err.message : 'Market feed unavailable' },
          502,
          request,
          env,
        );
      }
    }

    if (url.pathname === '/api/policy/evaluate' && request.method === 'POST') {
      // Compliance Gate (Stocks Maxxing Official FAQ): projects enabling trading for US users are ineligible.
      if (cfCountry === 'US') {
        return jsonResponse(
          {
            ok: false,
            code: 'US_JURISDICTION_PROHIBITED',
            error: 'HTTP 451: Tokenized equity rebalance execution is unavailable in US jurisdiction per program compliance.',
          },
          451,
          request,
          env,
        );
      }

      let rawBody: unknown;
      try {
        rawBody = await readStrictJson(request);
      } catch (err) {
        const msg = err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE' ? 'Payload exceeds 16KB cap' : 'Malformed JSON';
        return jsonResponse({ ok: false, error: msg }, 400, request, env);
      }

      const parsed = EvaluatePolicyRequestSchema.safeParse(rawBody);
      if (!parsed.success) {
        return jsonResponse({ ok: false, error: 'Invalid policy payload schema' }, 400, request, env);
      }

      if (!parsed.data.nonUsConfirmed) {
        return jsonResponse(
          {
            ok: false,
            code: 'NON_US_ATTESTATION_REQUIRED',
            error: 'Explicit non-US jurisdiction confirmation is required before proposing a rebalance.',
          },
          451,
          request,
          env,
        );
      }

      try {
        const { quotes, fetchedAtIso } = await fetchLiveEquityQuotes();
        const holdings = parsed.data.holdings ?? DEFAULT_POLICY_BASKET;
        const evaluation = evaluatePolicyBasket(
          quotes,
          holdings,
          {
            driftThresholdBps: parsed.data.driftThresholdBps,
            dailyTurnoverCapBps: parsed.data.dailyTurnoverCapBps,
            drawdownPauseBps: parsed.data.drawdownPauseBps,
            maxSingleWeightBps: DEFAULT_VAULT_BOUNDS.maxSingleWeightBps,
          },
          cfCountry,
        );

        let aiSummary: { brief: string; model: string; provider: string } | null = null;
        if (parsed.data.runAiBrief) {
          try {
            aiSummary = await generateNullAiPolicyBrief(env, evaluation, cfCountry);
          } catch (aiErr) {
            return jsonResponse(
              {
                ok: false,
                error: aiErr instanceof Error ? aiErr.message : 'Null AI Gateway failed closed',
              },
              503,
              request,
              env,
            );
          }
        }

        return jsonResponse(
          {
            ok: true,
            fetchedAtIso,
            geoCountry: cfCountry,
            evaluation,
            aiSummary,
          },
          200,
          request,
          env,
        );
      } catch (err) {
        return jsonResponse(
          { ok: false, error: err instanceof Error ? err.message : 'Evaluation failed' },
          502,
          request,
          env,
        );
      }
    }

    if (url.pathname === '/api/inspector/rpc' && request.method === 'POST') {
      let rawBody: unknown;
      try {
        rawBody = await readStrictJson(request);
      } catch {
        return jsonResponse({ ok: false, error: 'Invalid request body' }, 400, request, env);
      }

      const parsed = RpcInspectorSchema.safeParse(rawBody);
      if (!parsed.success) {
        return jsonResponse({ ok: false, error: 'Invalid inspector schema' }, 400, request, env);
      }

      try {
        const { action, addressOrHash } = parsed.data;
        if (action === 'block_and_gas') {
          const [blockHex, gasHex] = await Promise.all([
            callBaseRpc<string>(rpcUrl, 'eth_blockNumber', []),
            callBaseRpc<string>(rpcUrl, 'eth_gasPrice', []),
          ]);
          return jsonResponse(
            {
              ok: true,
              action,
              blockNumber: Number.parseInt(blockHex, 16),
              gasPriceGwei: (Number(BigInt(gasHex)) / 1e9).toFixed(4),
            },
            200,
            request,
            env,
          );
        }

        if (!addressOrHash) {
          return jsonResponse({ ok: false, error: 'Address or hash is required' }, 400, request, env);
        }

        if (action === 'address_state') {
          if (!/^0x[a-fA-F0-9]{40}$/.test(addressOrHash)) {
            return jsonResponse({ ok: false, error: 'Expected 20-byte EVM address' }, 400, request, env);
          }
          const [balHex, nonceHex, codeHex] = await Promise.all([
            callBaseRpc<string>(rpcUrl, 'eth_getBalance', [addressOrHash, 'latest']),
            callBaseRpc<string>(rpcUrl, 'eth_getTransactionCount', [addressOrHash, 'latest']),
            callBaseRpc<string>(rpcUrl, 'eth_getCode', [addressOrHash, 'latest']),
          ]);
          const codeBytes = codeHex.length > 2 ? (codeHex.length - 2) / 2 : 0;
          return jsonResponse(
            {
              ok: true,
              action,
              address: addressOrHash,
              balanceEth: (Number(BigInt(balHex)) / 1e18).toFixed(6),
              nonce: Number.parseInt(nonceHex, 16),
              isContract: codeBytes > 0,
              codeBytes,
            },
            200,
            request,
            env,
          );
        }

        if (!/^0x[a-fA-F0-9]{64}$/.test(addressOrHash)) {
          return jsonResponse({ ok: false, error: 'Expected 32-byte transaction hash' }, 400, request, env);
        }
        const receipt = await callBaseRpc<Record<string, unknown> | null>(
          rpcUrl,
          'eth_getTransactionReceipt',
          [addressOrHash],
        );
        return jsonResponse(
          { ok: true, action, hash: addressOrHash, found: Boolean(receipt), receipt },
          200,
          request,
          env,
        );
      } catch (err) {
        return jsonResponse(
          { ok: false, error: err instanceof Error ? err.message : 'Base RPC error' },
          502,
          request,
          env,
        );
      }
    }

    if (url.pathname.startsWith('/api/')) {
      return jsonResponse({ ok: false, error: 'Route not found' }, 404, request, env);
    }

    const assetResponse = await env.ASSETS.fetch(request);
    const mutableHeaders = new Headers(assetResponse.headers);
    for (const [k, v] of Object.entries(SECURE_HEADERS)) {
      mutableHeaders.set(k, v);
    }
    return new Response(assetResponse.body, {
      status: assetResponse.status,
      statusText: assetResponse.statusText,
      headers: mutableHeaders,
    });
  },
};
