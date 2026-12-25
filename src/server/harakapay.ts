// Official HarakaPay API v1 integration:
// - POST /api/v1/collect
// - GET  /api/v1/status/{order_id}
// - GET  /api/v1/balance
import crypto from 'node:crypto';
import type { Request } from 'express';

const HARAKAPAY_BASE = 'https://harakapay.net';
export const HARAKAPAY_MIN_AMOUNT_TZS = 100;
export const HARAKAPAY_MAX_AMOUNT_TZS = 5_000_000;

export function getHarakaPayApiKey(): string {
  return (process.env.HARAKAPAY_API_KEY || '').trim();
}

export function getHarakaPayStatus(): { configured: boolean; webhookConfigured: boolean } {
  return {
    configured: Boolean(getHarakaPayApiKey()),
    webhookConfigured: Boolean((process.env.HARAKAPAY_WEBHOOK_URL || '').trim()),
  };
}

export function harakaHeaders(apiKey: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-API-Key': apiKey.trim(),
  };
}

export function buildHarakaWebhookUrl(req: Request): string {
  const configured = (process.env.HARAKAPAY_WEBHOOK_URL || '').trim();
  if (configured) return configured;

  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const host = forwardedHost || String(req.headers.host || '').trim() || 'localhost:3000';
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  const proto = forwardedProto || (isLocal ? req.protocol || 'http' : 'https');
  return `${proto}://${host}/api/harakapay-webhook`;
}

export function normalizeHarakaPhone(raw: string): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  const m = digits.match(/^(?:255|0)?([67]\d{8})$/);
  if (!m) return null;
  return '0' + m[1]; // HarakaPay expects local Tanzanian format 07XXXXXXXX / 06XXXXXXXX
}

export interface HarakaCollectResult {
  ok: boolean;
  orderId?: string;
  amount?: number;
  netAmount?: number;
  fee?: number;
  message?: string;
  status?: number;
  error?: string;
}

export async function harakaCollect(params: {
  apiKey: string;
  phone: string;
  amount: number;
  description?: string;
  webhookUrl?: string;
}): Promise<HarakaCollectResult> {
  const amount = Math.round(params.amount);
  if (!Number.isFinite(amount) || amount < HARAKAPAY_MIN_AMOUNT_TZS) {
    return {
      ok: false,
      error: `Kiasi cha chini kwa HarakaPay ni TZS ${HARAKAPAY_MIN_AMOUNT_TZS}.`,
    };
  }

  const payload: Record<string, unknown> = {
    phone: params.phone,
    amount,
  };
  if (params.description) {
    payload.description = params.description.slice(0, 120);
  }
  if (params.webhookUrl && /^https?:\/\//i.test(params.webhookUrl)) {
    payload.webhook_url = params.webhookUrl;
  }

  try {
    const res = await fetch(`${HARAKAPAY_BASE}/api/v1/collect`, {
      method: 'POST',
      headers: harakaHeaders(params.apiKey),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30000),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const orderId = String(data.order_id || data.orderId || '').trim();
    const isSuccess = res.ok && data.success === true && Boolean(orderId);
    if (!isSuccess) {
      const errorMsg =
        typeof data.error === 'string' && data.error.trim()
          ? data.error.trim()
          : typeof data.message === 'string' && data.message.trim()
            ? data.message.trim()
            : `HarakaPay haikukubali ombi (HTTP ${res.status}).`;
      return { ok: false, status: res.status, error: errorMsg };
    }
    return {
      ok: true,
      orderId,
      amount: typeof data.amount === 'number' ? data.amount : amount,
      netAmount: typeof data.net_amount === 'number' ? data.net_amount : undefined,
      fee: typeof data.fee === 'number' ? data.fee : undefined,
      message:
        typeof data.message === 'string' && data.message.trim()
          ? data.message.trim()
          : 'USSD push imetumwa kwenye simu yako.',
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error && err.name === 'TimeoutError'
          ? 'HarakaPay imechelewa kujibu. Tafadhali jaribu tena.'
          : err instanceof Error
            ? err.message
            : 'Imeshindikana kuunganisha na HarakaPay.',
    };
  }
}

export interface HarakaStatusResult {
  ok: boolean;
  orderId?: string;
  status?: 'pending' | 'completed' | 'failed';
  rawStatus?: string;
  amount?: number;
  netAmount?: number;
  feeAmount?: number;
  completedAt?: string;
  error?: string;
}

export async function harakaCheckStatus(orderId: string, apiKeyOverride?: string): Promise<HarakaStatusResult> {
  const apiKey = (apiKeyOverride ?? getHarakaPayApiKey()).trim();
  const cleanOrderId = String(orderId || '').trim();
  if (!apiKey) {
    return { ok: false, error: 'HARAKAPAY_API_KEY haijawekwa.' };
  }
  if (!cleanOrderId || !/^[A-Za-z0-9_-]{3,80}$/.test(cleanOrderId)) {
    return { ok: false, error: 'Order ID si sahihi.' };
  }

  try {
    const res = await fetch(`${HARAKAPAY_BASE}/api/v1/status/${encodeURIComponent(cleanOrderId)}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-API-Key': apiKey,
      },
      signal: AbortSignal.timeout(15000),
    });

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || data.success === false) {
      const errorMsg =
        typeof data.error === 'string' && data.error.trim()
          ? data.error.trim()
          : `Imeshindikana kukagua hali ya malipo (HTTP ${res.status}).`;
      return { ok: false, error: errorMsg };
    }

    const payment =
      data.payment && typeof data.payment === 'object' && !Array.isArray(data.payment)
        ? (data.payment as Record<string, unknown>)
        : data;

    const rawStatus = String(payment.status || data.status || 'pending').trim().toLowerCase();
    let normalizedStatus: 'pending' | 'completed' | 'failed' = 'pending';
    if (['completed', 'successful', 'success', 'paid'].includes(rawStatus)) {
      normalizedStatus = 'completed';
    } else if (['failed', 'cancelled', 'canceled', 'expired', 'rejected'].includes(rawStatus)) {
      normalizedStatus = 'failed';
    }

    return {
      ok: true,
      orderId: String(payment.order_id || cleanOrderId).trim(),
      status: normalizedStatus,
      rawStatus,
      amount: typeof payment.amount === 'number' ? payment.amount : undefined,
      netAmount: typeof payment.net_amount === 'number' ? payment.net_amount : undefined,
      feeAmount: typeof payment.fee_amount === 'number' ? payment.fee_amount : undefined,
      completedAt: typeof payment.completed_at === 'string' ? payment.completed_at : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error && err.name === 'TimeoutError'
          ? 'HarakaPay status check imechelewa kujibu.'
          : err instanceof Error
            ? err.message
            : 'Imeshindikana kuwasiliana na HarakaPay.',
    };
  }
}

export interface HarakaBalanceResult {
  ok: boolean;
  walletBalance?: number;
  floatBalance?: number;
  error?: string;
}

export async function harakaGetBalance(apiKeyOverride?: string): Promise<HarakaBalanceResult> {
  const apiKey = (apiKeyOverride ?? getHarakaPayApiKey()).trim();
  if (!apiKey) {
    return { ok: false, error: 'HARAKAPAY_API_KEY haijawekwa.' };
  }

  try {
    const res = await fetch(`${HARAKAPAY_BASE}/api/v1/balance`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-API-Key': apiKey,
      },
      signal: AbortSignal.timeout(15000),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || data.success === false) {
      const errorMsg =
        typeof data.error === 'string' && data.error.trim()
          ? data.error.trim()
          : `Imeshindikana kupata salio la HarakaPay (HTTP ${res.status}).`;
      return { ok: false, error: errorMsg };
    }
    return {
      ok: true,
      walletBalance: Number(data.wallet_balance ?? 0),
      floatBalance: Number(data.float_balance ?? 0),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Imeshindikana kuwasiliana na HarakaPay.',
    };
  }
}

export function newHarakaReference(prefix = 'JML-HRK'): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}
