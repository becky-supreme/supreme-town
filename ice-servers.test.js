import test from 'node:test';
import assert from 'node:assert/strict';
import { createIceProvider, staticTurnServers } from './ice-servers.js';

test('with no relay configured, browsers still get STUN', async () => {
  const provider = createIceProvider({ env: {}, fetchImpl: async () => { throw new Error('should not fetch'); } });
  assert.equal(provider.mode(), 'stun-only');
  const servers = await provider.getIceServers();
  assert.ok(servers.some((s) => String(s.urls).startsWith('stun:')));
  assert.equal(servers.some((s) => String(s.urls).includes('turn:')), false);
});

test('static TURN urls are passed through with their username', () => {
  const servers = staticTurnServers({
    TURN_URLS: 'turn:turn.example.com:3478?transport=udp, turns:turn.example.com:443?transport=tcp',
    TURN_USERNAME: 'becky',
    TURN_CREDENTIAL: 'secret',
  });
  assert.equal(servers.length, 1);
  assert.deepEqual(servers[0].urls, [
    'turn:turn.example.com:3478?transport=udp',
    'turns:turn.example.com:443?transport=tcp',
  ]);
  assert.equal(servers[0].username, 'becky');
  assert.equal(servers[0].credential, 'secret');
});

test('Cloudflare and Metered credentials are fetched once and reused until they age out', async () => {
  let calls = 0;
  let now = 1_000_000;
  const fetchImpl = async (url, opts) => {
    calls += 1;
    if (String(url).includes('cloudflare.com')) {
      assert.equal(opts.method, 'POST');
      assert.equal(opts.headers.authorization, 'Bearer cf-token');
      return json(200, { iceServers: [{ urls: 'turn:turn.cloudflare.com:3478', username: 'cf', credential: 'short' }] });
    }
    assert.match(String(url), /^https:\/\/town\.metered\.live\/api\/v1\/turn\/credentials\?apiKey=metered-key$/);
    return json(200, [{ urls: 'turn:standard.relay.metered.ca:443', username: 'm', credential: 'c' }]);
  };
  const provider = createIceProvider({
    env: {
      CLOUDFLARE_TURN_KEY_ID: 'key_123',
      CLOUDFLARE_TURN_API_TOKEN: 'cf-token',
      CLOUDFLARE_TURN_TTL: '3600',
      METERED_TURN_DOMAIN: 'town.metered.live',
      METERED_TURN_API_KEY: 'metered-key',
    },
    fetchImpl,
    now: () => now,
  });
  assert.equal(provider.mode(), 'cloudflare+metered');
  const first = await provider.getIceServers();
  const second = await provider.getIceServers();
  assert.equal(calls, 2);
  assert.deepEqual(second, first);
  assert.ok(first.some((s) => s.username === 'cf' && s.credential === 'short'));
  assert.ok(first.some((s) => s.username === 'm'));
  now += 60 * 60 * 1000;
  await provider.getIceServers();
  assert.equal(calls, 4);
});

test('a relay that refuses the key leaves STUN in place', async () => {
  const provider = createIceProvider({
    env: { CLOUDFLARE_TURN_KEY_ID: 'key_123', CLOUDFLARE_TURN_API_TOKEN: 'nope' },
    fetchImpl: async () => json(401, { error: 'no' }),
    log: { warn() {} },
  });
  const servers = await provider.getIceServers();
  assert.ok(servers.some((s) => String(s.urls).startsWith('stun:')));
  assert.equal(servers.some((s) => String(s.urls).startsWith('turn:')), false);
});

function json(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}
