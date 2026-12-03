import { createHmac, timingSafeEqual } from 'node:crypto';
import { VarizetWebhookEventSchema, type VarizetWebhookEvent } from './schemas.js';

/** `Varizet-Signature: t=<unix>,v1=<hex hmac_sha256(secret, t + "." + raw_body)>` (docs/05 §6). */
export const SIGNATURE_HEADER = 'varizet-signature';
export const DEFAULT_TOLERANCE_SEC = 300;

export class WebhookSignatureError extends Error {
  constructor(readonly reason: 'malformed' | 'expired' | 'mismatch' | 'invalid_payload') {
    super(`Varizet webhook rejected: ${reason}`);
    this.name = 'WebhookSignatureError';
  }
}

export interface ConstructEventInput {
  /** The raw request body, byte for byte (never a re-serialised JSON object). */
  payload: string | Uint8Array;
  header: string | null | undefined;
  /** Current secret first; during rotation also the previous one. */
  secrets: readonly string[];
  now?: Date;
  toleranceSec?: number;
}

const HEX_SHA256 = /^[0-9a-f]{64}$/;

function parseHeader(header: string): { t: number; v1: string[] } | null {
  if (header.length > 1024) return null;
  let t: number | null = null;
  const v1: string[] = [];
  for (const part of header.split(',')) {
    const [key, value] = part.split('=', 2).map((s) => s.trim());
    if (key === 't' && value && /^\d{1,12}$/.test(value) && t === null) t = Number(value);
    else if (key === 'v1' && value && HEX_SHA256.test(value)) v1.push(value);
    else if (key === 't') return null;
  }
  return t === null || v1.length === 0 ? null : { t, v1 };
}

/** Verifies the signature and parses the event; throws `WebhookSignatureError` otherwise. */
export function constructEvent(input: ConstructEventInput): VarizetWebhookEvent {
  const parsed = input.header ? parseHeader(input.header) : null;
  if (!parsed) throw new WebhookSignatureError('malformed');
  const nowSec = Math.floor((input.now ?? new Date()).getTime() / 1000);
  if (Math.abs(nowSec - parsed.t) > (input.toleranceSec ?? DEFAULT_TOLERANCE_SEC))
    throw new WebhookSignatureError('expired');
  const body = typeof input.payload === 'string' ? Buffer.from(input.payload, 'utf8') : input.payload;
  let matched = false;
  for (const secret of input.secrets) {
    const expected = createHmac('sha256', secret).update(`${parsed.t}.`, 'utf8').update(body).digest();
    for (const candidate of parsed.v1) {
      const given = Buffer.from(candidate, 'hex');
      matched = (given.length === expected.length && timingSafeEqual(given, expected)) || matched;
    }
  }
  if (!matched) throw new WebhookSignatureError('mismatch');
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(body).toString('utf8'));
  } catch {
    throw new WebhookSignatureError('invalid_payload');
  }
  const event = VarizetWebhookEventSchema.safeParse(json);
  if (!event.success) throw new WebhookSignatureError('invalid_payload');
  return event.data;
}
