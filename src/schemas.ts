import { z } from 'zod';

/**
 * Tolerant readers of the public `/v1` API (docs/05): only the fields an integrator relies on are
 * required, unknown fields and future enum values pass through, so a newer API never breaks an
 * older SDK. `test/contract.test.ts` checks them against `@varizet/contracts`.
 */

export const ORDER_STATUSES = [
  'awaiting_payment',
  'needs_review',
  'underpaid',
  'paid',
  'expired',
  'canceled',
  'refunded',
  'partially_refunded',
] as const;
export type KnownOrderStatus = (typeof ORDER_STATUSES)[number];

const rial = z.number().int().nonnegative();
const timestamp = z.string().datetime({ offset: true });

export const VarizetOrderSchema = z
  .object({
    id: z.string().startsWith('ord_'),
    code: z.string(),
    /** A string, not an enum: unknown statuses must not crash an integrator. */
    status: z.string(),
    amount: rial,
    unique_amount: rial,
    payment_url: z.string().url(),
    expires_at: timestamp,
    grace_until: timestamp,
    paid_at: timestamp.nullable().optional(),
    paid_amount: rial.nullable().optional(),
    paid_late: z.boolean().optional(),
    merchant_order_id: z.string().nullable().optional(),
    metadata: z.record(z.string()).optional(),
    livemode: z.boolean(),
    created_at: timestamp,
  })
  .passthrough();
export type VarizetOrder = z.infer<typeof VarizetOrderSchema>;

export const VarizetDepositSchema = z
  .object({ id: z.string().startsWith('dep_'), amount: rial, status: z.string() })
  .passthrough();
export type VarizetDeposit = z.infer<typeof VarizetDepositSchema>;

export const VarizetWebhookEventSchema = z
  .object({
    id: z.string().startsWith('evt_'),
    type: z.string(),
    created_at: timestamp,
    livemode: z.boolean(),
    data: z.object({ object: z.record(z.unknown()) }),
  })
  .passthrough();
export type VarizetWebhookEvent = z.infer<typeof VarizetWebhookEventSchema>;

/** `GET /v1/me`: the calling key's store, mode, scopes and display prefix. */
export const VarizetApiKeyIdentitySchema = z
  .object({
    store: z.object({ id: z.string().startsWith('sto_'), name: z.string(), slug: z.string() }).passthrough(),
    livemode: z.boolean(),
    scopes: z.array(z.string()),
    key: z.object({ prefix: z.string(), last4: z.string() }).passthrough(),
  })
  .passthrough();
export type VarizetApiKeyIdentity = z.infer<typeof VarizetApiKeyIdentitySchema>;

/** Event types core sends today (docs/05 §6). Endpoints accept them; readers must tolerate others. */
export const WEBHOOK_EVENT_TYPES = [
  'order.created',
  'order.paid',
  'order.needs_review',
  'order.underpaid',
  'order.expired',
  'order.canceled',
  'refund.created',
  'deposit.unmatched',
  'device.offline',
  'device.online',
  'card.cap_reached',
] as const;
export type KnownWebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

/** `/v1/webhook_endpoints` object. `events` and `status` stay strings so future values pass. */
export const VarizetWebhookEndpointSchema = z
  .object({
    id: z.string().startsWith('whe_'),
    url: z.string(),
    description: z.string().nullable().optional(),
    events: z.array(z.string()),
    /** `enabled` | `disabled` today. */
    status: z.string(),
    api_version: z.string().optional(),
    livemode: z.boolean(),
    /** Set while the previous secret still signs deliveries (24 h after `rotateSecret`). */
    secret_rotation: z.object({ old_expires_at: timestamp }).passthrough().nullable().optional(),
    created_at: timestamp,
  })
  .passthrough();
export type VarizetWebhookEndpoint = z.infer<typeof VarizetWebhookEndpointSchema>;

/** `POST /v1/webhook_endpoints`: the only answer that carries the signing secret. */
export const VarizetWebhookEndpointCreatedSchema = VarizetWebhookEndpointSchema.extend({
  secret: z.string().min(1),
});
export type VarizetWebhookEndpointCreated = z.infer<typeof VarizetWebhookEndpointCreatedSchema>;

/** One page of a cursor list (`?limit=&starting_after=`). */
export const VarizetWebhookEndpointListSchema = z
  .object({
    data: z.array(VarizetWebhookEndpointSchema),
    has_more: z.boolean(),
    next_cursor: z.string().nullable().optional(),
  })
  .passthrough();
export type VarizetWebhookEndpointList = z.infer<typeof VarizetWebhookEndpointListSchema>;

export const VarizetWebhookEndpointDeletedSchema = z
  .object({ id: z.string(), deleted: z.literal(true) })
  .passthrough();
export type VarizetWebhookEndpointDeleted = z.infer<typeof VarizetWebhookEndpointDeletedSchema>;

/** `POST /v1/webhook_endpoints/{id}/rotate_secret`: the new secret, shown once. */
export const VarizetRotatedWebhookSecretSchema = z
  .object({ id: z.string(), secret: z.string().min(1), old_expires_at: timestamp })
  .passthrough();
export type VarizetRotatedWebhookSecret = z.infer<typeof VarizetRotatedWebhookSecretSchema>;

/** `POST /v1/webhook_endpoints/{id}/ping`: how the endpoint answered one signed `webhook.ping`. */
export const VarizetWebhookPingSchema = z
  .object({
    id: z.string(),
    event_id: z.string().optional(),
    ok: z.boolean(),
    /** `null` when no HTTP answer arrived (timeout, DNS, TLS, refused address). */
    status_code: z.number().int().nullable().optional(),
    latency_ms: z.number().int().nonnegative().optional(),
    error: z.string().nullable().optional(),
  })
  .passthrough();
export type VarizetWebhookPing = z.infer<typeof VarizetWebhookPingSchema>;

/** `DELETE /v1/integrations/self`: the calling key is revoked (a connected plugin's endpoint too). */
export const VarizetIntegrationDisconnectedSchema = z.object({ deleted: z.literal(true) }).passthrough();
export type VarizetIntegrationDisconnected = z.infer<typeof VarizetIntegrationDisconnectedSchema>;

export const VarizetErrorBodySchema = z.object({
  error: z.object({
    type: z.string(),
    code: z.string(),
    message: z.string(),
    param: z.string().nullable().optional(),
    request_id: z.string().optional(),
  }),
});

export interface CreateOrderParams {
  /** Integer rial, at least 10,000 (ADR-0012). */
  amount: number;
  merchant_order_id?: string;
  description?: string;
  customer?: { name?: string | null; phone?: string | null; email?: string | null };
  /** Seconds, 300–86,400. */
  expires_in?: number;
  return_url?: string;
  /** String values only, at most 20 keys. */
  metadata?: Record<string, string>;
}

export interface SimulateDepositParams {
  amount: number;
  card_id?: string;
  payer_last4?: string;
}

/** Any event type: the known ones autocomplete, newer ones still type-check. */
export type WebhookEventTypeInput = KnownWebhookEventType | (string & {});

export interface CreateWebhookEndpointParams {
  /** `https://…` (core refuses private addresses in production). */
  url: string;
  events: readonly WebhookEventTypeInput[];
  description?: string;
}

export interface UpdateWebhookEndpointParams {
  url?: string;
  events?: readonly WebhookEventTypeInput[];
  description?: string | null;
  status?: 'enabled' | 'disabled';
}

export interface ListParams {
  /** 1–100, default 50. */
  limit?: number;
  /** The `id` of the last item of the previous page. */
  starting_after?: string;
}
