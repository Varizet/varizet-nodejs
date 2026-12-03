/** A `/v1/orders` response as core renders it (docs/05 §3). */
export const ORDER = {
  id: 'ord_01K8ZW3C2Q5N7RA1B4D6F8H0JK',
  code: 'VZ-8K2Q',
  status: 'awaiting_payment',
  amount: 8_500_000,
  unique_amount: 8_500_430,
  unique_mode: 'increase',
  currency: 'IRR',
  payment_url: 'https://pay.varizet.ir/p/2bG7kQ9xRm4TzW8nLp3Hs6Vd',
  destination: {
    card_id: 'card_01K8ZW3C2Q5N7RA1B4D6F8H0JK',
    bank: 'mellat',
    last4: '1234',
    owner_name: 'سارا محمدی',
  },
  expires_at: '2026-10-28T11:00:00.000Z',
  grace_until: '2026-10-28T12:00:00.000Z',
  paid_at: null,
  paid_amount: null,
  paid_late: false,
  payer: null,
  match: null,
  merchant_order_id: 'S-1001',
  customer: { name: 'علی رضایی', phone: '09121234567', email: null },
  metadata: { cart_id: 'cart_1' },
  livemode: false,
  created_at: '2026-10-28T10:30:00.000Z',
};

export const jsonResponse = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** `/v1/webhook_endpoints` objects as core renders them (docs/05 §6). */
export const ENDPOINT = {
  id: 'whe_01K8ZW3C2Q5N7RA1B4D6F8H0JK',
  url: 'https://example.ir/hooks/varizet',
  description: 'فروشگاه',
  events: ['order.paid', 'order.expired'],
  status: 'enabled',
  api_version: '2026-10-01',
  livemode: false,
  secret_rotation: null,
  created_at: '2026-10-28T10:30:00.000Z',
};
export const ENDPOINT_CREATED = { ...ENDPOINT, secret: 'whsec_9vB2nX4mQ7pL1zK8sD3fG6hJ0aW5eRtY' };
export const ROTATED = {
  id: ENDPOINT.id,
  secret: 'whsec_Q7pL1zK8sD3fG6hJ0aW5eRtY9vB2nX4m',
  old_expires_at: '2026-10-29T10:30:00.000Z',
};
export const PING = {
  id: ENDPOINT.id,
  event_id: 'evt_01K8ZW3C2Q5N7RA1B4D6F8H0JK',
  ok: true,
  status_code: 200,
  latency_ms: 41,
  error: null,
};
export const ME = {
  store: { id: 'sto_01K8ZW3C2Q5N7RA1B4D6F8H0JK', name: 'کتاب‌نما', slug: 'ketabnama' },
  livemode: false,
  scopes: ['orders:read', 'orders:write', 'webhooks:manage'],
  key: { prefix: 'vz_test_3kQ9', last4: 'd2bG' },
};
export const SELF_DELETED = {
  deleted: true,
  api_key_id: 'key_01K8ZW3C2Q5N7RA1B4D6F8H0JK',
  integration_id: null,
  webhook_endpoint_id: null,
};
