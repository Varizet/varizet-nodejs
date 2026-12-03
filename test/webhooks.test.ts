import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { constructEvent, WebhookSignatureError } from '../src/webhooks.js';
import { ORDER } from './fixtures.js';

const now = new Date('2026-10-28T10:34:12Z');
const t = Math.floor(now.getTime() / 1000);
const body = JSON.stringify({
  id: 'evt_01K8ZW3C2Q5N7RA1B4D6F8H0JK',
  type: 'order.paid',
  created_at: '2026-10-28T10:34:12.000Z',
  livemode: false,
  data: { object: ORDER },
});
const sign = (secret: string, payload = body, ts = t) =>
  `v1=${createHmac('sha256', secret).update(`${ts}.${payload}`).digest('hex')}`;

describe('constructEvent', () => {
  it('verifies the signature over the raw body and returns the event', () => {
    const event = constructEvent({
      payload: body,
      header: `t=${t},${sign('whsec_a')}`,
      secrets: ['whsec_a'],
      now,
    });
    expect([event.type, event.data.object.id]).toEqual(['order.paid', ORDER.id]);
  });

  it('accepts either secret during rotation', () => {
    const header = `t=${t},${sign('whsec_new')},${sign('whsec_old')}`;
    expect(constructEvent({ payload: body, header, secrets: ['whsec_old'], now }).id).toMatch(/^evt_/);
  });

  it('rejects tampering, replays, malformed headers and invalid payloads', () => {
    const reason = (fn: () => unknown) => {
      try {
        fn();
      } catch (e) {
        return e instanceof WebhookSignatureError ? e.reason : 'other';
      }
      return 'none';
    };
    expect(
      reason(() =>
        constructEvent({ payload: `${body} `, header: `t=${t},${sign('s')}`, secrets: ['s'], now }),
      ),
    ).toBe('mismatch');
    expect(
      reason(() =>
        constructEvent({
          payload: body,
          header: `t=${t},${sign('s')}`,
          secrets: ['s'],
          now: new Date(now.getTime() + 301_000),
        }),
      ),
    ).toBe('expired');
    expect(reason(() => constructEvent({ payload: body, header: 'garbage', secrets: ['s'], now }))).toBe(
      'malformed',
    );
    expect(
      reason(() =>
        constructEvent({ payload: '{}', header: `t=${t},${sign('s', '{}')}`, secrets: ['s'], now }),
      ),
    ).toBe('invalid_payload');
  });
});
