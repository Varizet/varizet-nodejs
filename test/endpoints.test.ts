import { describe, expect, it, vi } from 'vitest';
import { VarizetClient, VarizetConnectionError } from '../src/client.js';
import { ENDPOINT, ENDPOINT_CREATED, jsonResponse, ME, PING, ROTATED, SELF_DELETED } from './fixtures.js';

const KEY = 'vz_test_3kQ9xRm4TzW8nLp3Hs6Vd2bG7k';

function setup(body: unknown, status = 200, options: { maxRetries?: number; timeoutMs?: number } = {}) {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockImplementation(() => Promise.resolve(jsonResponse(status, body)));
  const client = new VarizetClient({
    apiKey: KEY,
    baseUrl: 'http://core.test/',
    fetch: fetchMock,
    ...options,
  });
  const call = (n = 0) => {
    const [url, init] = fetchMock.mock.calls[n] ?? [];
    return {
      url,
      method: init?.method,
      headers: init?.headers as Record<string, string>,
      body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
    };
  };
  return { client, fetchMock, call };
}

describe('me', () => {
  it('reads the calling key with GET /v1/me', async () => {
    const { client, call } = setup(ME);
    expect(await client.me()).toMatchObject({ store: { slug: 'ketabnama' }, livemode: false });
    expect(call()).toMatchObject({
      url: 'http://core.test/v1/me',
      method: 'GET',
      headers: { authorization: `Bearer ${KEY}`, 'varizet-version': '2026-10-01' },
    });
  });
});

describe('webhookEndpoints', () => {
  it('creates an endpoint and returns its one-time secret', async () => {
    const { client, call } = setup(ENDPOINT_CREATED, 201);
    const created = await client.webhookEndpoints.create(
      { url: ENDPOINT.url, events: ['order.paid', 'order.expired'], description: 'فروشگاه' },
      { idempotencyKey: 'setup:1' },
    );
    expect(created.secret).toBe(ENDPOINT_CREATED.secret);
    expect(call()).toMatchObject({
      url: 'http://core.test/v1/webhook_endpoints',
      method: 'POST',
      headers: { 'idempotency-key': 'setup:1', 'content-type': 'application/json' },
      body: { url: ENDPOINT.url, events: ['order.paid', 'order.expired'], description: 'فروشگاه' },
    });
  });

  it('retries a keyed create once with the same key, but never a create without one', async () => {
    const keyed = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(jsonResponse(201, ENDPOINT_CREATED));
    const params = { url: ENDPOINT.url, events: ['order.paid'] };
    await new VarizetClient({ apiKey: KEY, fetch: keyed }).webhookEndpoints.create(params, {
      idempotencyKey: 'setup:1',
    });
    expect(keyed).toHaveBeenCalledTimes(2);

    const bare = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed'));
    await expect(
      new VarizetClient({ apiKey: KEY, fetch: bare, maxRetries: 3 }).webhookEndpoints.create(params),
    ).rejects.toBeInstanceOf(VarizetConnectionError);
    expect(bare).toHaveBeenCalledTimes(1);
  });

  it('retrieves, lists with a cursor, updates and deletes', async () => {
    const one = setup(ENDPOINT);
    expect((await one.client.webhookEndpoints.retrieve(ENDPOINT.id)).events).toEqual(ENDPOINT.events);
    expect(one.call()).toMatchObject({
      url: `http://core.test/v1/webhook_endpoints/${ENDPOINT.id}`,
      method: 'GET',
    });

    const page = setup({ data: [ENDPOINT], has_more: true, next_cursor: ENDPOINT.id });
    const listed = await page.client.webhookEndpoints.list({ limit: 1, starting_after: 'whe_prev' });
    expect(listed).toMatchObject({ has_more: true, data: [{ id: ENDPOINT.id }] });
    expect(page.call().url).toBe('http://core.test/v1/webhook_endpoints?limit=1&starting_after=whe_prev');
    await page.client.webhookEndpoints.list();
    expect(page.call(1).url).toBe('http://core.test/v1/webhook_endpoints');

    const patched = setup({ ...ENDPOINT, status: 'disabled' });
    expect((await patched.client.webhookEndpoints.update(ENDPOINT.id, { status: 'disabled' })).status).toBe(
      'disabled',
    );
    expect(patched.call()).toMatchObject({ method: 'PATCH', body: { status: 'disabled' } });

    const removed = setup({ id: ENDPOINT.id, deleted: true });
    expect(await removed.client.webhookEndpoints.delete(ENDPOINT.id)).toMatchObject({ deleted: true });
    expect(removed.call()).toMatchObject({
      url: `http://core.test/v1/webhook_endpoints/${ENDPOINT.id}`,
      method: 'DELETE',
    });
  });

  it('rotates the secret and pings with room for core’s 10-second wait', async () => {
    const rotated = setup(ROTATED);
    expect((await rotated.client.webhookEndpoints.rotateSecret(ENDPOINT.id)).secret).toBe(ROTATED.secret);
    expect(rotated.call()).toMatchObject({
      url: `http://core.test/v1/webhook_endpoints/${ENDPOINT.id}/rotate_secret`,
      method: 'POST',
    });

    const timeout = vi.spyOn(AbortSignal, 'timeout');
    try {
      const pinged = setup(PING, 200, { timeoutMs: 3_000 });
      expect(await pinged.client.webhookEndpoints.ping(ENDPOINT.id)).toMatchObject({
        ok: true,
        status_code: 200,
      });
      expect(pinged.call().url).toBe(`http://core.test/v1/webhook_endpoints/${ENDPOINT.id}/ping`);
      expect(timeout).toHaveBeenLastCalledWith(20_000);
    } finally {
      timeout.mockRestore();
    }
  });

  it('escapes ids in the path and refuses a created endpoint without its secret', async () => {
    const { client, call } = setup(ENDPOINT);
    await client.webhookEndpoints.retrieve('whe_a/../b');
    expect(call().url).toBe('http://core.test/v1/webhook_endpoints/whe_a%2F..%2Fb');
    const noSecret = setup(ENDPOINT, 201);
    await expect(
      noSecret.client.webhookEndpoints.create({ url: ENDPOINT.url, events: ['order.paid'] }),
    ).rejects.toBeInstanceOf(VarizetConnectionError);
  });

  it('surfaces a missing scope as an API error', async () => {
    const { client } = setup(
      { error: { type: 'permission_error', code: 'scope_missing', message: 'دسترسی ندارد.', param: null } },
      403,
    );
    await expect(client.webhookEndpoints.list()).rejects.toMatchObject({
      name: 'VarizetApiError',
      status: 403,
      code: 'scope_missing',
    });
  });
});

describe('integrations.disconnect', () => {
  it('revokes the calling key with DELETE /v1/integrations/self', async () => {
    const { client, call } = setup(SELF_DELETED);
    expect(await client.integrations.disconnect()).toMatchObject({ deleted: true });
    expect(call()).toMatchObject({ url: 'http://core.test/v1/integrations/self', method: 'DELETE' });
  });
});
