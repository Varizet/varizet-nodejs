import type { ZodType, ZodTypeDef } from 'zod';
import {
  VarizetApiKeyIdentitySchema,
  VarizetDepositSchema,
  VarizetErrorBodySchema,
  VarizetIntegrationDisconnectedSchema,
  VarizetOrderSchema,
  VarizetRotatedWebhookSecretSchema,
  VarizetWebhookEndpointCreatedSchema,
  VarizetWebhookEndpointDeletedSchema,
  VarizetWebhookEndpointListSchema,
  VarizetWebhookEndpointSchema,
  VarizetWebhookPingSchema,
  type CreateOrderParams,
  type CreateWebhookEndpointParams,
  type ListParams,
  type SimulateDepositParams,
  type UpdateWebhookEndpointParams,
  type VarizetApiKeyIdentity,
  type VarizetDeposit,
  type VarizetIntegrationDisconnected,
  type VarizetOrder,
  type VarizetRotatedWebhookSecret,
  type VarizetWebhookEndpoint,
  type VarizetWebhookEndpointCreated,
  type VarizetWebhookEndpointDeleted,
  type VarizetWebhookEndpointList,
  type VarizetWebhookPing,
} from './schemas.js';

export const API_VERSION = '2026-10-01';
export const DEFAULT_BASE_URL = 'https://api.varizet.ir';

/** The API answered with an error body (docs/05 §2). `status` 0 never happens here. */
export class VarizetApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly param: string | null,
    readonly requestId: string | null,
  ) {
    super(message);
    this.name = 'VarizetApiError';
  }
}

/** No usable answer: network failure, timeout, or a body that is not the documented shape. */
export class VarizetConnectionError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'VarizetConnectionError';
  }
}

export interface VarizetClientOptions {
  /** `vz_live_…` / `vz_test_…` (panel «کلیدهای API»). */
  apiKey: string;
  /** Default `https://api.varizet.ir`. */
  baseUrl?: string;
  /** Per attempt, default 5 s (a webhook ping always gets at least 20 s: core waits up to 10 s). */
  timeoutMs?: number;
  /** Extra attempts after a network error or 5xx, default 1; only for requests that are safe to repeat. */
  maxRetries?: number;
  /**
   * Sent as `Varizet-Plugin` (`<kind>/<version>`, e.g. `acme/1.4.0`) so core can attribute traffic
   * and show a connected plugin's version.
   */
  appInfo?: string;
  fetch?: typeof fetch;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

interface RequestOptions {
  method: Method;
  path: string;
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  idempotencyKey?: string;
  timeoutMs?: number;
}

/** Core answers a ping after at most 10 s; leave room for the round trip. */
const PING_TIMEOUT_MS = 20_000;

const RETRYABLE_STATUS = new Set([500, 502, 503, 504]);

const segment = (id: string): string => encodeURIComponent(id);

/**
 * Varizet public API client (`/v1`, docs/05). POSTs that create something take an
 * `Idempotency-Key`: required for orders and sandbox deposits, optional for webhook endpoints. Only
 * GETs and keyed POSTs are retried, always with the same key, so a retry never creates a duplicate.
 */
export class VarizetClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly fetchImpl: typeof fetch;

  readonly orders = {
    create: (params: CreateOrderParams, opts: { idempotencyKey: string }): Promise<VarizetOrder> =>
      this.request(VarizetOrderSchema, {
        method: 'POST',
        path: '/v1/orders',
        body: params,
        idempotencyKey: opts.idempotencyKey,
      }),
    retrieve: (id: string): Promise<VarizetOrder> =>
      this.request(VarizetOrderSchema, { method: 'GET', path: `/v1/orders/${segment(id)}` }),
  };

  /** `/v1/webhook_endpoints` (docs/05 §6): managing needs a `webhooks:manage` key; `ping` any key. */
  readonly webhookEndpoints = {
    /** The answer carries `secret`, shown only this once: store it before anything else. */
    create: (
      params: CreateWebhookEndpointParams,
      opts: { idempotencyKey?: string } = {},
    ): Promise<VarizetWebhookEndpointCreated> =>
      this.request(VarizetWebhookEndpointCreatedSchema, {
        method: 'POST',
        path: '/v1/webhook_endpoints',
        body: params,
        idempotencyKey: opts.idempotencyKey,
      }),
    retrieve: (id: string): Promise<VarizetWebhookEndpoint> =>
      this.request(VarizetWebhookEndpointSchema, {
        method: 'GET',
        path: `/v1/webhook_endpoints/${segment(id)}`,
      }),
    /** One page; pass the last `id` as `starting_after` while `has_more`. */
    list: (params: ListParams = {}): Promise<VarizetWebhookEndpointList> =>
      this.request(VarizetWebhookEndpointListSchema, {
        method: 'GET',
        path: '/v1/webhook_endpoints',
        query: { limit: params.limit, starting_after: params.starting_after },
      }),
    update: (id: string, params: UpdateWebhookEndpointParams): Promise<VarizetWebhookEndpoint> =>
      this.request(VarizetWebhookEndpointSchema, {
        method: 'PATCH',
        path: `/v1/webhook_endpoints/${segment(id)}`,
        body: params,
      }),
    delete: (id: string): Promise<VarizetWebhookEndpointDeleted> =>
      this.request(VarizetWebhookEndpointDeletedSchema, {
        method: 'DELETE',
        path: `/v1/webhook_endpoints/${segment(id)}`,
      }),
    /** A new secret now; the previous one keeps signing deliveries for 24 hours. */
    rotateSecret: (
      id: string,
      opts: { idempotencyKey?: string } = {},
    ): Promise<VarizetRotatedWebhookSecret> =>
      this.request(VarizetRotatedWebhookSecretSchema, {
        method: 'POST',
        path: `/v1/webhook_endpoints/${segment(id)}/rotate_secret`,
        idempotencyKey: opts.idempotencyKey,
      }),
    /** Core sends one signed `webhook.ping` to the endpoint now and reports its answer (≈10 s). */
    ping: (id: string): Promise<VarizetWebhookPing> =>
      this.request(VarizetWebhookPingSchema, {
        method: 'POST',
        path: `/v1/webhook_endpoints/${segment(id)}/ping`,
        timeoutMs: Math.max(this.timeoutMs, PING_TIMEOUT_MS),
      }),
  };

  readonly integrations = {
    /**
     * Disconnects the calling key (`DELETE /v1/integrations/self`): the key is revoked at once and,
     * when it came from a plugin's one-click connect, its webhook endpoint is deleted too.
     */
    disconnect: (): Promise<VarizetIntegrationDisconnected> =>
      this.request(VarizetIntegrationDisconnectedSchema, { method: 'DELETE', path: '/v1/integrations/self' }),
  };

  /** Sandbox only (`vz_test_` keys): a synthetic deposit through the real matcher (docs/05 §7). */
  readonly test = {
    createDeposit: (
      params: SimulateDepositParams,
      opts: { idempotencyKey: string },
    ): Promise<VarizetDeposit> =>
      this.request(VarizetDepositSchema, {
        method: 'POST',
        path: '/v1/test/deposits',
        body: params,
        idempotencyKey: opts.idempotencyKey,
      }),
  };

  constructor(private readonly options: VarizetClientOptions) {
    if (typeof options?.apiKey !== 'string' || !/^vz_(live|test)_/.test(options.apiKey))
      throw new TypeError('apiKey must be a vz_live_/vz_test_ key');
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 5_000;
    this.maxRetries = options.maxRetries ?? 1;
    this.fetchImpl = options.fetch ?? fetch;
  }

  get livemode(): boolean {
    return this.options.apiKey.startsWith('vz_live_');
  }

  /** `GET /v1/me`: the calling key's store, mode, scopes and display prefix (any valid key). */
  me(): Promise<VarizetApiKeyIdentity> {
    return this.request(VarizetApiKeyIdentitySchema, { method: 'GET', path: '/v1/me' });
  }

  private async request<T>(schema: ZodType<T, ZodTypeDef, unknown>, req: RequestOptions): Promise<T> {
    const repeatable = req.method === 'GET' || req.idempotencyKey !== undefined;
    const attempts = 1 + (repeatable ? this.maxRetries : 0);
    let lastError: unknown;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        return await this.once(schema, req);
      } catch (error) {
        lastError = error;
        const retryable =
          error instanceof VarizetConnectionError ||
          (error instanceof VarizetApiError && RETRYABLE_STATUS.has(error.status));
        if (!retryable || attempt === attempts) throw error;
      }
    }
    throw lastError;
  }

  private async once<T>(schema: ZodType<T, ZodTypeDef, unknown>, req: RequestOptions): Promise<T> {
    const headers: Record<string, string> = {
      accept: 'application/json',
      authorization: `Bearer ${this.options.apiKey}`,
      'varizet-version': API_VERSION,
    };
    if (this.options.appInfo) headers['varizet-plugin'] = this.options.appInfo;
    if (req.idempotencyKey) headers['idempotency-key'] = req.idempotencyKey;
    if (req.body !== undefined) headers['content-type'] = 'application/json';

    let response: Response;
    try {
      response = await this.fetchImpl(this.url(req), {
        method: req.method,
        headers,
        body: req.body === undefined ? undefined : JSON.stringify(req.body),
        signal: AbortSignal.timeout(req.timeoutMs ?? this.timeoutMs),
      });
    } catch (error) {
      throw new VarizetConnectionError(`Varizet ${req.method} ${req.path} failed`, { cause: error });
    }

    let text: string;
    try {
      text = await response.text();
    } catch (error) {
      throw new VarizetConnectionError(`Varizet ${req.method} ${req.path}: body unreadable`, {
        cause: error,
      });
    }
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // handled below: neither a valid result nor a documented error
    }
    if (!response.ok) {
      const err = VarizetErrorBodySchema.safeParse(json);
      if (err.success) {
        const e = err.data.error;
        throw new VarizetApiError(response.status, e.code, e.message, e.param ?? null, e.request_id ?? null);
      }
      if (RETRYABLE_STATUS.has(response.status))
        throw new VarizetConnectionError(`Varizet answered ${response.status} without an error body`);
      throw new VarizetApiError(response.status, 'unknown_error', `HTTP ${response.status}`, null, null);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new VarizetConnectionError(`unexpected response shape for ${req.path}`);
    return parsed.data;
  }

  private url(req: RequestOptions): string {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(req.query ?? {}))
      if (value !== undefined) query.set(key, String(value));
    const qs = query.toString();
    return `${this.baseUrl}${req.path}${qs ? `?${qs}` : ''}`;
  }
}
