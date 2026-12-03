import { describe, expect, it, vi } from 'vitest';
import { VarizetApiError, VarizetClient, VarizetConnectionError } from '../src/client.js';
import { jsonResponse, ORDER } from './fixtures.js';

const client = (fetchImpl: typeof fetch, maxRetries = 1) =>
  new VarizetClient({
    apiKey: 'vz_test_abc',
    baseUrl: 'http://core.test/',
    appInfo: 'acme/1.4.0',
    fetch: fetchImpl,
    maxRetries,
  });

describe('VarizetClient', () => {
  it('creates an order with auth, version, plugin and idempotency headers', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(201, ORDER));
    const order = await client(fetchMock).orders.create(
      { amount: 8_500_000, merchant_order_id: 'S-1001' },
      { idempotencyKey: 'order-1001:1' },
    );
    expect(order.unique_amount).toBe(8_500_430);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('http://core.test/v1/orders');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({
      authorization: 'Bearer vz_test_abc',
      'idempotency-key': 'order-1001:1',
      'varizet-version': '2026-10-01',
      'varizet-plugin': 'acme/1.4.0',
    });
    expect(JSON.parse(String(init?.body))).toEqual({ amount: 8_500_000, merchant_order_id: 'S-1001' });
  });

  it('maps the documented error body to VarizetApiError without retrying 4xx', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(422, {
        error: {
          type: 'validation_error',
          code: 'no_active_card',
          message: 'کارت فعالی نیست.',
          param: null,
          request_id: 'req_1',
        },
      }),
    );
    await expect(
      client(fetchMock).orders.create({ amount: 10_000 }, { idempotencyKey: 'k' }),
    ).rejects.toMatchObject({
      name: 'VarizetApiError',
      status: 422,
      code: 'no_active_card',
      requestId: 'req_1',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries a network failure once with the same idempotency key', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(jsonResponse(201, ORDER));
    await client(fetchMock).orders.create({ amount: 10_000 }, { idempotencyKey: 'order-1001:1' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const keys = fetchMock.mock.calls.map(
      ([, init]) => (init?.headers as Record<string, string>)['idempotency-key'],
    );
    expect(keys).toEqual(['order-1001:1', 'order-1001:1']);
  });

  it('reports unexpected shapes and exhausted retries as connection errors', async () => {
    const odd = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(jsonResponse(200, { id: 1 })));
    await expect(client(odd).orders.retrieve('ord_x')).rejects.toBeInstanceOf(VarizetConnectionError);
    const down = vi
      .fn<typeof fetch>()
      .mockImplementation(() => Promise.resolve(new Response('bad gateway', { status: 502 })));
    await expect(client(down).orders.retrieve('ord_x')).rejects.toBeInstanceOf(VarizetConnectionError);
    expect(down).toHaveBeenCalledTimes(2);
  });

  it('passes unknown statuses and fields through (tolerant reader)', async () => {
    const future = { ...ORDER, status: 'on_hold', new_field: 1 };
    const order = await client(
      vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, future)),
    ).orders.retrieve(ORDER.id);
    expect(order.status).toBe('on_hold');
  });

  it('needs a Varizet key and knows its mode', () => {
    expect(() => new VarizetClient({ apiKey: 'sk_live_x' })).toThrow(TypeError);
    expect(() => new VarizetClient({} as unknown as { apiKey: string })).toThrow(TypeError);
    expect(new VarizetClient({ apiKey: 'vz_live_x' }).livemode).toBe(true);
    expect(new VarizetClient({ apiKey: 'vz_test_x' }).livemode).toBe(false);
    expect(VarizetApiError.name).toBe('VarizetApiError');
  });
});
